-- ============================================================================
-- Footwear Wholesale Billing - V9 Independent Size-Series Inventory Migration
-- Safe, non-destructive & idempotent.
-- Makes each Catalogue (Article + Colour + Size Series) an independent
-- inventory record with its own size-wise stock, rates, and movements.
-- ============================================================================

-- 1. Add series_id and size_series to product_variants, purchase_items, stock_entry_items
alter table public.product_variants
  add column if not exists series_id uuid references public.product_size_series(id) on delete set null;
alter table public.product_variants
  add column if not exists size_series text not null default '';

alter table public.purchase_items
  add column if not exists size_series text;
alter table public.stock_entry_items
  add column if not exists size_series text;

-- 2. Safely backfill series_id / size_series ONLY when unambiguous (single series for product+colour)
do $$
declare
  v_rec record;
begin
  for v_rec in
    select pss.id as series_id, pss.company_id, pss.product_id, lower(coalesce(pss.colour, '')) as col_norm, pss.size_series
    from public.product_size_series pss
    where (
      select count(*)
      from public.product_size_series p2
      where p2.company_id = pss.company_id
        and p2.product_id = pss.product_id
        and lower(coalesce(p2.colour, '')) = lower(coalesce(pss.colour, ''))
    ) = 1
  loop
    update public.product_variants
    set series_id = v_rec.series_id,
        size_series = v_rec.size_series
    where company_id = v_rec.company_id
      and product_id = v_rec.product_id
      and lower(coalesce(colour, '')) = v_rec.col_norm
      and (series_id is null or coalesce(size_series, '') = '');
  end loop;
end $$;

-- 3. Replace variant uniqueness key to include size_series (Catalogue-wise stock!)
drop index if exists public.product_variants_unique_key;
create unique index if not exists product_variants_series_unique_key
  on public.product_variants(product_id, lower(size), lower(colour), lower(coalesce(size_series, '')));
create index if not exists product_variants_series_idx
  on public.product_variants(company_id, series_id) where series_id is not null;

-- 4. Update rpc_save_purchase for independent Catalogue (Article + Colour + Size Series) stock
create or replace function public.rpc_save_purchase(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_idempotency text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_status text := coalesce(nullif(trim(p_payload->>'status'), ''), 'recorded');
  v_existing record;
  v_supplier_id uuid := nullif(trim(p_payload->>'supplierId'), '')::uuid;
  v_supplier_name text := trim(coalesce(p_payload->>'supplierName', ''));
  v_fy text;
  v_next_num int;
  v_purchase_no text := null;
  v_purchase_id uuid;
  v_item jsonb;
  v_idx int := 0;
  v_prod_id uuid;
  v_series_id uuid;
  v_var_id uuid;
  v_article text;
  v_prod_name text;
  v_colour text;
  v_size text;
  v_size_series text;
  v_hsn text;
  v_qty numeric;
  v_pur_rate numeric;
  v_sales_rate numeric;
  v_mrp numeric;
  v_gst_rate numeric;
  v_prev_stock numeric;
  v_new_stock numeric;
  v_grand_total numeric := coalesce((p_payload->>'grandTotal')::numeric, 0);
  v_paid_amount numeric := greatest(coalesce((p_payload->>'paidAmount')::numeric, 0), 0);
  v_balance numeric;
  v_pstatus text;
  v_sku_candidate text;
begin
  if v_user_id is null then raise exception 'Unauthorised'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id;
  if not found or not v_profile.active then raise exception 'Profile not active'; end if;
  if v_supplier_name = '' and v_supplier_id is null then raise exception 'Supplier name is required'; end if;

  if v_idempotency is not null then
    select id, purchase_number, status into v_existing from public.purchases
    where company_id = v_profile.company_id and idempotency_key = v_idempotency limit 1;
    if found and v_existing.status = 'recorded' then
      return jsonb_build_object('id', v_existing.id, 'purchaseNumber', v_existing.purchase_number, 'status', v_existing.status, 'duplicate', true);
    end if;
  end if;

  if v_supplier_id is null and v_supplier_name <> '' then
    select id into v_supplier_id from public.suppliers
    where company_id = v_profile.company_id and lower(name) = lower(v_supplier_name) limit 1;
    if not found then
      insert into public.suppliers (company_id, name, gstin, state_code, active)
      values (v_profile.company_id, v_supplier_name, nullif(trim(p_payload->>'supplierGstin'), ''), '33', true)
      returning id into v_supplier_id;
    end if;
  end if;

  if v_supplier_id is not null and v_supplier_name = '' then
    select name into v_supplier_name from public.suppliers where id = v_supplier_id;
  end if;

  if v_paid_amount > v_grand_total then v_paid_amount := v_grand_total; end if;
  v_balance := round((v_grand_total - v_paid_amount)::numeric, 2);
  v_pstatus := case when v_balance <= 0 then 'paid' when v_paid_amount > 0 then 'partial' else 'unpaid' end;

  if v_status = 'recorded' then
    if extract(month from coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date)) >= 4 then
      v_fy := extract(year from coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date))::int::text || '-' || right((extract(year from coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date))::int + 1)::text, 2);
    else
      v_fy := (extract(year from coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date))::int - 1)::text || '-' || right(extract(year from coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date))::int::text, 2);
    end if;
    insert into public.purchase_sequences (company_id, financial_year, prefix, next_number)
    values (v_profile.company_id, v_fy, 'PUR', 1) on conflict (company_id, financial_year, prefix) do nothing;
    select next_number into v_next_num from public.purchase_sequences
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = 'PUR' for update;
    update public.purchase_sequences set next_number = v_next_num + 1, updated_at = now()
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = 'PUR';
    v_purchase_no := 'PUR/' || v_fy || '/' || lpad(v_next_num::text, 4, '0');
  end if;

  if nullif(trim(p_payload->>'id'), '') is not null then
    v_purchase_id := (p_payload->>'id')::uuid;
    select id, status, purchase_number into v_existing from public.purchases
    where id = v_purchase_id and company_id = v_profile.company_id for update;
    if not found then raise exception 'Purchase not found'; end if;
    if v_existing.status = 'recorded' then
      return jsonb_build_object('id', v_existing.id, 'purchaseNumber', v_existing.purchase_number, 'status', v_existing.status, 'duplicate', true);
    end if;
    update public.purchases set
      purchase_number = v_purchase_no, supplier_id = v_supplier_id, supplier_name = v_supplier_name,
      supplier_gstin = nullif(p_payload->>'supplierGstin', ''),
      supplier_invoice_no = nullif(p_payload->>'supplierInvoiceNo', ''),
      supplier_invoice_date = nullif(p_payload->>'supplierInvoiceDate', '')::date,
      purchase_date = coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
      status = v_status, supply_type = coalesce(nullif(p_payload->>'supplyType', ''), 'none'),
      payment_mode = coalesce(nullif(p_payload->>'paymentMode', ''), 'credit'),
      total_pairs = coalesce((p_payload->>'totalPairs')::numeric, 0),
      subtotal = coalesce((p_payload->>'subtotal')::numeric, 0),
      discount_total = coalesce((p_payload->>'discountTotal')::numeric, 0),
      taxable_total = coalesce((p_payload->>'taxableTotal')::numeric, 0),
      cgst_total = coalesce((p_payload->>'cgstTotal')::numeric, 0),
      sgst_total = coalesce((p_payload->>'sgstTotal')::numeric, 0),
      igst_total = coalesce((p_payload->>'igstTotal')::numeric, 0),
      gst_total = coalesce((p_payload->>'gstTotal')::numeric, 0),
      round_off = coalesce((p_payload->>'roundOff')::numeric, 0),
      grand_total = v_grand_total, paid_amount = v_paid_amount, balance_due = v_balance,
      payment_status = v_pstatus, remarks = nullif(p_payload->>'remarks', ''), updated_at = now()
    where id = v_purchase_id;
    delete from public.purchase_items where purchase_id = v_purchase_id;
  else
    insert into public.purchases (
      company_id, purchase_number, supplier_id, supplier_name, supplier_gstin,
      supplier_invoice_no, supplier_invoice_date, purchase_date, status, supply_type,
      payment_mode, total_pairs, subtotal, discount_total, taxable_total,
      cgst_total, sgst_total, igst_total, gst_total, round_off, grand_total,
      paid_amount, balance_due, payment_status, remarks, idempotency_key, created_by
    ) values (
      v_profile.company_id, v_purchase_no, v_supplier_id, v_supplier_name, nullif(p_payload->>'supplierGstin', ''),
      nullif(p_payload->>'supplierInvoiceNo', ''), nullif(p_payload->>'supplierInvoiceDate', '')::date,
      coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date), v_status,
      coalesce(nullif(p_payload->>'supplyType', ''), 'none'), coalesce(nullif(p_payload->>'paymentMode', ''), 'credit'),
      coalesce((p_payload->>'totalPairs')::numeric, 0), coalesce((p_payload->>'subtotal')::numeric, 0),
      coalesce((p_payload->>'discountTotal')::numeric, 0), coalesce((p_payload->>'taxableTotal')::numeric, 0),
      coalesce((p_payload->>'cgstTotal')::numeric, 0), coalesce((p_payload->>'sgstTotal')::numeric, 0),
      coalesce((p_payload->>'igstTotal')::numeric, 0), coalesce((p_payload->>'gstTotal')::numeric, 0),
      coalesce((p_payload->>'roundOff')::numeric, 0), v_grand_total,
      v_paid_amount, v_balance, v_pstatus, nullif(p_payload->>'remarks', ''), v_idempotency, v_profile.id
    ) returning id into v_purchase_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_idx := v_idx + 1;
    v_prod_id := nullif(trim(v_item->>'productId'), '')::uuid;
    v_var_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_article := trim(coalesce(v_item->>'articleNumber', ''));
    v_prod_name := trim(coalesce(v_item->>'productName', 'Footwear Item'));
    v_colour := trim(coalesce(v_item->>'colour', ''));
    v_size := trim(coalesce(v_item->>'size', ''));
    v_size_series := trim(coalesce(v_item->>'sizeSeries', v_size));
    v_hsn := coalesce(nullif(trim(v_item->>'hsnCode'), ''), '6402');
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    v_pur_rate := coalesce((v_item->>'purchaseRate')::numeric, 0);
    v_sales_rate := coalesce((v_item->>'salesRate')::numeric, 0);
    v_mrp := coalesce((v_item->>'mrp')::numeric, 0);
    v_gst_rate := coalesce((v_item->>'gstRate')::numeric, 0);
    v_series_id := null;

    if v_status = 'recorded' then
      if v_prod_id is null and v_article <> '' then
        select id into v_prod_id from public.products
        where company_id = v_profile.company_id and lower(article_number) = lower(v_article) limit 1;
        if not found then
          insert into public.products (
            company_id, name, article_number, colour, size_range, hsn_code, mrp, purchase_rate, wholesale_rate, gst_rate, active
          ) values (
            v_profile.company_id, v_prod_name, upper(v_article), v_colour, v_size_series, v_hsn, v_mrp, v_pur_rate, v_sales_rate, v_gst_rate, true
          ) returning id into v_prod_id;
        end if;
      end if;

      if v_prod_id is not null and v_size_series <> '' then
        insert into public.product_size_series (
          company_id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp
        ) values (
          v_profile.company_id, v_prod_id, upper(coalesce(nullif(v_article, ''), 'ART')), v_prod_name,
          v_colour, v_size_series, coalesce(v_item->'seriesSizes', jsonb_build_array(v_size)),
          v_pur_rate, v_sales_rate, v_mrp
        )
        on conflict (company_id, product_id, lower(colour), lower(size_series))
        do update set
          purchase_rate = case when excluded.purchase_rate > 0 then excluded.purchase_rate else product_size_series.purchase_rate end,
          selling_price = case when excluded.selling_price > 0 then excluded.selling_price else product_size_series.selling_price end,
          mrp = case when excluded.mrp > 0 then excluded.mrp else product_size_series.mrp end,
          updated_at = now()
        returning id into v_series_id;
      end if;

      -- Resolve variant STRICTLY within the same Catalogue (product_id + colour + size_series + size)
      if v_var_id is not null then
        perform 1 from public.product_variants
        where id = v_var_id and company_id = v_profile.company_id
          and lower(coalesce(size_series, '')) = lower(coalesce(v_size_series, ''));
        if not found then v_var_id := null; end if;
      end if;

      if v_var_id is null and v_prod_id is not null then
        select id into v_var_id from public.product_variants
        where product_id = v_prod_id
          and lower(size) = lower(v_size)
          and lower(colour) = lower(v_colour)
          and lower(coalesce(size_series, '')) = lower(coalesce(v_size_series, ''))
        limit 1;
        if not found then
          v_sku_candidate := upper(coalesce(nullif(v_article, ''), 'ART')) || '-' ||
            upper(coalesce(nullif(left(v_colour, 3), ''), 'STD')) || '-' ||
            upper(coalesce(nullif(v_size_series, ''), 'STD')) || '-' || v_size;
          insert into public.product_variants (
            company_id, product_id, series_id, size_series, size, colour, sku, mrp, purchase_rate, wholesale_rate, gst_rate, stock_quantity, active
          ) values (
            v_profile.company_id, v_prod_id, v_series_id, coalesce(v_size_series, ''), v_size, v_colour,
            v_sku_candidate,
            nullif(v_mrp, 0), nullif(v_pur_rate, 0), nullif(v_sales_rate, 0), nullif(v_gst_rate, 0), 0, true
          ) returning id into v_var_id;
        end if;
      end if;
    end if;

    insert into public.purchase_items (
      company_id, purchase_id, line_no, product_id, variant_id, article_number, product_name,
      colour, size, size_series, hsn_code, quantity, purchase_rate, mrp, sales_rate,
      discount_percent, discount_amount, taxable_amount, gst_rate,
      cgst_amount, sgst_amount, igst_amount, gst_amount, line_total
    ) values (
      v_profile.company_id, v_purchase_id, v_idx, v_prod_id, v_var_id,
      v_article, v_prod_name, v_colour, v_size, nullif(v_size_series, ''), v_hsn, v_qty,
      v_pur_rate, v_mrp, v_sales_rate,
      coalesce((v_item->>'discountPercent')::numeric, 0),
      coalesce((v_item->>'discountAmount')::numeric, 0),
      coalesce((v_item->>'taxableAmount')::numeric, 0),
      v_gst_rate,
      coalesce((v_item->>'cgstAmount')::numeric, 0),
      coalesce((v_item->>'sgstAmount')::numeric, 0),
      coalesce((v_item->>'igstAmount')::numeric, 0),
      coalesce((v_item->>'gstAmount')::numeric, 0),
      coalesce((v_item->>'lineTotal')::numeric, 0)
    );

    if v_status = 'recorded' and v_qty > 0 then
      if v_var_id is null then
        raise exception 'Could not resolve product variant for "%"', v_prod_name;
      end if;
      select stock_quantity into v_prev_stock from public.product_variants where id = v_var_id and company_id = v_profile.company_id for update;
      if not found then raise exception 'Product variant not found'; end if;
      v_new_stock := v_prev_stock + v_qty;
      update public.product_variants
      set stock_quantity = v_new_stock,
          series_id = coalesce(series_id, v_series_id),
          purchase_rate = coalesce(nullif(v_pur_rate, 0), purchase_rate),
          wholesale_rate = coalesce(nullif(v_sales_rate, 0), wholesale_rate),
          mrp = coalesce(nullif(v_mrp, 0), mrp),
          updated_at = now()
      where id = v_var_id;

      insert into public.stock_movements (
        company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
        reference_type, reference_id, reference_number, notes, created_by
      ) values (
        v_profile.company_id, v_var_id, 'purchase', v_qty, v_prev_stock, v_new_stock,
        'purchase', v_purchase_id, v_purchase_no,
        'Purchase ' || v_purchase_no || case when v_size_series <> '' then ' (' || v_size_series || ')' else '' end,
        v_profile.id
      );
    end if;
  end loop;

  if v_status = 'recorded' and v_supplier_id is not null then
    insert into public.supplier_ledger_entries (
      company_id, supplier_id, entry_date, entry_type, reference_id, reference_no,
      description, payable_increase, payable_reduction, created_by
    ) values (
      v_profile.company_id, v_supplier_id, coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
      'purchase', v_purchase_id, v_purchase_no, 'Purchase ' || v_purchase_no || coalesce(' (' || nullif(p_payload->>'supplierInvoiceNo', '') || ')', ''),
      v_grand_total, 0, v_profile.id
    );

    if v_paid_amount > 0 and v_existing.id is null then
      insert into public.supplier_payments (
        company_id, supplier_id, purchase_id, amount, method, reference, paid_at, source, notes, created_by
      ) values (
        v_profile.company_id, v_supplier_id, v_purchase_id, v_paid_amount,
        coalesce(nullif(p_payload->>'paymentMode', ''), 'cash'), v_purchase_no,
        coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date), 'purchase', 'Paid during purchase entry', v_profile.id
      );
      insert into public.supplier_ledger_entries (
        company_id, supplier_id, entry_date, entry_type, reference_id, reference_no,
        description, payable_increase, payable_reduction, created_by
      ) values (
        v_profile.company_id, v_supplier_id, coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
        'payment', v_purchase_id, v_purchase_no, 'Payment with Purchase ' || v_purchase_no,
        0, v_paid_amount, v_profile.id
      );
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (v_profile.company_id, v_profile.id, v_profile.full_name, 'purchase.saved', 'purchase', v_purchase_id,
          jsonb_build_object('purchaseNumber', v_purchase_no, 'supplier', v_supplier_name, 'grandTotal', v_grand_total));

  return jsonb_build_object('id', v_purchase_id, 'purchaseNumber', v_purchase_no, 'supplierId', v_supplier_id, 'status', v_status, 'duplicate', false);
end $$;

-- 5. Update rpc_save_manual_stock_entry for independent Catalogue (Article + Colour + Size Series) stock
create or replace function public.rpc_save_manual_stock_entry(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_idempotency text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_entry_date date := coalesce(nullif(p_payload->>'entryDate', '')::date, current_date);
  v_reason text := coalesce(nullif(trim(p_payload->>'reason'), ''), 'existing_physical');
  v_remarks text := nullif(trim(p_payload->>'remarks'), '');
  v_update_prices boolean := coalesce((p_payload->>'updateMasterPrices')::boolean, false);
  v_fy text;
  v_next_num int;
  v_entry_no text;
  v_entry_id uuid;
  v_existing record;
  v_item jsonb;
  v_idx int := 0;
  v_prod_id uuid;
  v_series_id uuid;
  v_var_id uuid;
  v_article text;
  v_prod_name text;
  v_colour text;
  v_size text;
  v_size_series text;
  v_qty numeric;
  v_pur_rate numeric;
  v_sales_rate numeric;
  v_mrp numeric;
  v_prev_stock numeric;
  v_new_stock numeric;
  v_total_qty numeric := 0;
  v_mov_type text;
  v_sku_candidate text;
begin
  if v_user_id is null then raise exception 'Unauthorised'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id;
  if not found or not v_profile.active then raise exception 'Profile not active'; end if;

  if v_idempotency is not null then
    select id, entry_number into v_existing from public.stock_entries
    where company_id = v_profile.company_id and idempotency_key = v_idempotency limit 1;
    if found then
      return jsonb_build_object('id', v_existing.id, 'entryNumber', v_existing.entry_number, 'duplicate', true);
    end if;
  end if;

  if extract(month from v_entry_date) >= 4 then
    v_fy := extract(year from v_entry_date)::int::text || '-' || right((extract(year from v_entry_date)::int + 1)::text, 2);
  else
    v_fy := (extract(year from v_entry_date)::int - 1)::text || '-' || right(extract(year from v_entry_date)::int::text, 2);
  end if;

  insert into public.stock_entry_sequences (company_id, financial_year, prefix, next_number)
  values (v_profile.company_id, v_fy, 'STK', 1) on conflict (company_id, financial_year, prefix) do nothing;
  select next_number into v_next_num from public.stock_entry_sequences
  where company_id = v_profile.company_id and financial_year = v_fy and prefix = 'STK' for update;
  update public.stock_entry_sequences set next_number = v_next_num + 1, updated_at = now()
  where company_id = v_profile.company_id and financial_year = v_fy and prefix = 'STK';
  v_entry_no := 'STK/' || v_fy || '/' || lpad(v_next_num::text, 4, '0');

  v_mov_type := case
    when v_reason = 'opening' then 'opening'
    when v_reason = 'adjustment' then 'adjustment'
    else 'manual_stock_entry'
  end;

  insert into public.stock_entries (
    company_id, entry_number, entry_date, reason, remarks, idempotency_key, created_by, created_by_name
  ) values (
    v_profile.company_id, v_entry_no, v_entry_date, v_reason, v_remarks, v_idempotency, v_profile.id, v_profile.full_name
  ) returning id into v_entry_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_idx := v_idx + 1;
    v_prod_id := nullif(trim(v_item->>'productId'), '')::uuid;
    v_var_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_article := trim(coalesce(v_item->>'articleNumber', ''));
    v_prod_name := trim(coalesce(v_item->>'productName', ''));
    v_colour := trim(coalesce(v_item->>'colour', ''));
    v_size := trim(coalesce(v_item->>'size', ''));
    v_size_series := trim(coalesce(v_item->>'sizeSeries', v_size));
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    v_pur_rate := coalesce((v_item->>'purchaseRate')::numeric, 0);
    v_sales_rate := coalesce((v_item->>'salesRate')::numeric, 0);
    v_mrp := coalesce((v_item->>'mrp')::numeric, 0);
    v_series_id := null;

    if v_qty <= 0 then
      raise exception 'Quantity must be greater than zero for "%"', coalesce(nullif(v_prod_name, ''), v_article, 'item');
    end if;

    if v_prod_id is null and v_article <> '' then
      select id into v_prod_id from public.products
      where company_id = v_profile.company_id and lower(article_number) = lower(v_article) limit 1;
    end if;

    if v_prod_id is not null and v_size_series <> '' then
      insert into public.product_size_series (
        company_id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp
      ) values (
        v_profile.company_id, v_prod_id, upper(coalesce(nullif(v_article, ''), 'ART')), coalesce(nullif(v_prod_name, ''), 'Footwear Item'),
        v_colour, v_size_series, coalesce(v_item->'seriesSizes', jsonb_build_array(v_size)),
        v_pur_rate, v_sales_rate, v_mrp
      )
      on conflict (company_id, product_id, lower(colour), lower(size_series))
      do update set
        purchase_rate = case when v_update_prices and excluded.purchase_rate > 0 then excluded.purchase_rate else product_size_series.purchase_rate end,
        selling_price = case when v_update_prices and excluded.selling_price > 0 then excluded.selling_price else product_size_series.selling_price end,
        mrp = case when v_update_prices and excluded.mrp > 0 then excluded.mrp else product_size_series.mrp end,
        updated_at = now()
      returning id into v_series_id;
    end if;

    if v_var_id is not null then
      perform 1 from public.product_variants
      where id = v_var_id and company_id = v_profile.company_id
        and lower(coalesce(size_series, '')) = lower(coalesce(v_size_series, ''));
      if not found then v_var_id := null; end if;
    end if;

    if v_var_id is null and v_prod_id is not null then
      select id into v_var_id from public.product_variants
      where product_id = v_prod_id
        and lower(size) = lower(v_size)
        and lower(colour) = lower(v_colour)
        and lower(coalesce(size_series, '')) = lower(coalesce(v_size_series, ''))
      limit 1;
      if not found then
        v_sku_candidate := upper(coalesce(nullif(v_article, ''), 'ART')) || '-' ||
          upper(coalesce(nullif(left(v_colour, 3), ''), 'STD')) || '-' ||
          upper(coalesce(nullif(v_size_series, ''), 'STD')) || '-' || v_size;
        insert into public.product_variants (
          company_id, product_id, series_id, size_series, size, colour, sku, mrp, purchase_rate, wholesale_rate, stock_quantity, active
        ) values (
          v_profile.company_id, v_prod_id, v_series_id, coalesce(v_size_series, ''), v_size, v_colour,
          v_sku_candidate,
          nullif(v_mrp, 0), nullif(v_pur_rate, 0), nullif(v_sales_rate, 0), 0, true
        ) returning id into v_var_id;
      end if;
    end if;

    if v_var_id is null then
      raise exception 'Product variant could not be resolved for "%"', coalesce(nullif(v_prod_name, ''), v_article, 'item');
    end if;

    select stock_quantity into v_prev_stock from public.product_variants
    where id = v_var_id and company_id = v_profile.company_id for update;
    if not found then raise exception 'Product variant not found'; end if;

    v_new_stock := v_prev_stock + v_qty;
    update public.product_variants
    set stock_quantity = v_new_stock,
        series_id = coalesce(series_id, v_series_id),
        purchase_rate = case when v_update_prices and v_pur_rate > 0 then v_pur_rate else purchase_rate end,
        wholesale_rate = case when v_update_prices and v_sales_rate > 0 then v_sales_rate else wholesale_rate end,
        mrp = case when v_update_prices and v_mrp > 0 then v_mrp else mrp end,
        updated_at = now()
    where id = v_var_id;

    insert into public.stock_entry_items (
      company_id, stock_entry_id, line_no, product_id, variant_id, article_number, product_name,
      brand, category, colour, size, size_series, quantity, purchase_rate, sales_rate, mrp
    ) values (
      v_profile.company_id, v_entry_id, v_idx, v_prod_id, v_var_id, v_article, v_prod_name,
      nullif(trim(v_item->>'brand'), ''), nullif(trim(v_item->>'category'), ''), v_colour, v_size, nullif(v_size_series, ''), v_qty, v_pur_rate, v_sales_rate, v_mrp
    );

    insert into public.stock_movements (
      company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
      reference_type, reference_id, reference_number, notes, created_by
    ) values (
      v_profile.company_id, v_var_id, v_mov_type, v_qty, v_prev_stock, v_new_stock,
      'stock_entry', v_entry_id, v_entry_no, coalesce(v_remarks, 'Manual Stock Entry ' || v_entry_no), v_profile.id
    );

    v_total_qty := v_total_qty + v_qty;
  end loop;

  update public.stock_entries set total_pairs = v_total_qty where id = v_entry_id;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'stock_entry.created', 'stock_entry', v_entry_id,
    jsonb_build_object('entryNumber', v_entry_no, 'reason', v_reason, 'totalPairs', v_total_qty)
  );

  return jsonb_build_object('id', v_entry_id, 'entryNumber', v_entry_no, 'totalPairs', v_total_qty, 'duplicate', false);
end;
$$;

-- 6. Ensure supplier_payments method constraint & rpc_record_supplier_payment are safe
do $$
begin
  alter table public.supplier_payments drop constraint if exists supplier_payments_method_check;
  alter table public.supplier_payments add constraint supplier_payments_method_check
    check (method in ('cash','upi','bank','bank_transfer','card','cheque','adjustment'));
exception when others then null;
end $$;

create or replace function public.rpc_record_supplier_payment(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_supplier_id uuid := (p_payload->>'supplierId')::uuid;
  v_purchase_id uuid := nullif(trim(p_payload->>'purchaseId'), '')::uuid;
  v_amount numeric(14,2) := coalesce((p_payload->>'amount')::numeric, 0);
  v_raw_method text := lower(trim(coalesce(nullif(p_payload->>'method', ''), 'cash')));
  v_method text;
  v_paid_at date := coalesce(nullif(p_payload->>'paidAt', '')::date, current_date);
  v_idem text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_purchase record;
  v_purchase_no text := null;
  v_payment_id uuid;
  v_paid numeric(14,2);
  v_bal numeric(14,2);
  v_pstatus text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_amount <= 0 then raise exception 'Payment amount must be greater than zero'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  v_method := case
    when v_raw_method in ('bank transfer', 'bank_transfer', 'neft', 'rtgs', 'imps') then 'bank'
    when v_raw_method in ('cash', 'upi', 'bank', 'card', 'cheque', 'adjustment') then v_raw_method
    else 'cash'
  end;

  if v_idem is not null then
    select id into v_payment_id from public.supplier_payments where company_id = v_profile.company_id and idempotency_key = v_idem limit 1;
    if found then return jsonb_build_object('id', v_payment_id, 'duplicate', true); end if;
  end if;

  if v_purchase_id is not null then
    select id, purchase_number, grand_total, paid_amount, balance_due, status into v_purchase
    from public.purchases where id = v_purchase_id and company_id = v_profile.company_id limit 1 for update;
    if not found then raise exception 'Purchase not found'; end if;
    if v_purchase.status <> 'recorded' then raise exception 'Payments only apply to recorded purchases'; end if;
    if v_amount > (v_purchase.balance_due + 0.01) then
      raise exception 'Outstanding balance on this purchase is %', v_purchase.balance_due;
    end if;
    v_purchase_no := v_purchase.purchase_number;
  end if;

  insert into public.supplier_payments (company_id, supplier_id, purchase_id, amount, method, reference, paid_at, source, notes, idempotency_key, created_by)
  values (v_profile.company_id, v_supplier_id, v_purchase_id, v_amount, v_method, nullif(p_payload->>'reference', ''), v_paid_at, 'manual', nullif(p_payload->>'notes', ''), v_idem, v_profile.id)
  returning id into v_payment_id;

  if v_purchase_id is not null then
    v_paid := round(v_purchase.paid_amount + v_amount, 2);
    v_bal := round(greatest(v_purchase.grand_total - v_paid, 0), 2);
    v_pstatus := case when v_bal <= 0.005 then 'paid' when v_paid > 0 then 'partial' else 'unpaid' end;
    update public.purchases set paid_amount = v_paid, balance_due = v_bal, payment_status = v_pstatus, updated_at = now() where id = v_purchase_id;
  end if;

  insert into public.supplier_ledger_entries (company_id, supplier_id, entry_date, entry_type, reference_id, reference_no, description, payable_increase, payable_reduction, created_by)
  values (v_profile.company_id, v_supplier_id, v_paid_at, 'payment', v_payment_id, coalesce(nullif(p_payload->>'reference', ''), v_purchase_no, 'PAY'),
    coalesce(nullif(p_payload->>'notes', ''), 'Supplier payment (' || v_method || ')'), 0, v_amount, v_profile.id);

  return jsonb_build_object('id', v_payment_id, 'duplicate', false);
end $$;
