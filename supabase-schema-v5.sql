-- ============================================================================
-- Footwear Wholesale GST Billing - V5 Migration (Non-Destructive & Idempotent)
-- Fixes:
-- 1. rpc_save_purchase auto-resolves/creates missing products & variants
--    when variantId is null (new colour, manual size range 8*10, new article)
--    so Purchase Stock ALWAYS updates Inventory atomically.
-- 2. Historical purchase stock reconciliation (adds only verified missing
--    stock movements without double-counting).
-- ============================================================================

create or replace function public.rpc_save_purchase(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_settings record;
  v_idempotency text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_req_id uuid := nullif(trim(p_payload->>'id'), '')::uuid;
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'recorded');
  v_existing record;
  v_purchase_id uuid;
  v_purchase_no text := null;
  v_next_num integer;
  v_fy text;
  v_supplier_id uuid := nullif(trim(p_payload->>'supplierId'), '')::uuid;
  v_supplier_name text := coalesce(nullif(trim(p_payload->>'supplierName'), ''), 'Supplier');
  v_grand_total numeric(14,2) := coalesce((p_payload->>'grandTotal')::numeric, 0);
  v_paid_amount numeric(14,2) := coalesce((p_payload->>'paidAmount')::numeric, 0);
  v_balance numeric(14,2);
  v_pstatus text;
  v_old_item record;
  v_item jsonb;
  v_idx integer := 0;
  v_prod_id uuid;
  v_var_id uuid;
  v_article text;
  v_prod_name text;
  v_colour text;
  v_size text;
  v_hsn text;
  v_qty numeric(12,3);
  v_pur_rate numeric(12,2);
  v_sales_rate numeric(12,2);
  v_mrp numeric(12,2);
  v_gst_rate numeric(6,2);
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
  v_sup_code text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active billing profile not found'; end if;
  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  if v_status not in ('draft','recorded') then raise exception 'Invalid purchase status'; end if;

  if v_idempotency is not null then
    select id, status, purchase_number into v_existing
    from public.purchases where company_id = v_profile.company_id and idempotency_key = v_idempotency limit 1 for update;
    if found and v_existing.status = 'recorded' then
      return jsonb_build_object('id', v_existing.id, 'purchaseNumber', v_existing.purchase_number, 'status', 'recorded', 'duplicate', true);
    end if;
  end if;

  if v_existing.id is null and v_req_id is not null then
    select id, status, purchase_number, supplier_id, grand_total into v_existing
    from public.purchases where id = v_req_id and company_id = v_profile.company_id limit 1 for update;
    if not found then raise exception 'Purchase not found'; end if;
    if v_existing.status = 'cancelled' then raise exception 'Cancelled purchases cannot be edited'; end if;
  end if;

  -- Auto-create manual supplier ONLY on final save (never on draft) and prevent duplicates
  if v_status = 'recorded' and v_supplier_id is null and length(trim(v_supplier_name)) > 0 then
    select id into v_supplier_id
    from public.suppliers
    where company_id = v_profile.company_id and lower(trim(name)) = lower(trim(v_supplier_name))
    limit 1;
    if not found then
      v_sup_code := 'SUP-' || lpad((floor(random() * 9000 + 1000))::int::text, 4, '0');
      insert into public.suppliers (company_id, name, supplier_code, gstin, active)
      values (v_profile.company_id, trim(v_supplier_name), v_sup_code, nullif(p_payload->>'supplierGstin', ''), true)
      returning id into v_supplier_id;
    end if;
  end if;

  if v_paid_amount < 0 then v_paid_amount := 0; end if;
  if v_paid_amount > v_grand_total then v_paid_amount := v_grand_total; end if;
  v_balance := round(greatest(v_grand_total - v_paid_amount, 0), 2);
  v_pstatus := case when v_balance <= 0.005 then 'paid' when v_paid_amount > 0 then 'partial' else 'unpaid' end;

  if v_existing.id is not null and v_existing.status = 'recorded' then
    v_purchase_no := v_existing.purchase_number;
    for v_old_item in
      select variant_id, quantity, product_name from public.purchase_items where purchase_id = v_existing.id and variant_id is not null
    loop
      select stock_quantity into v_prev_stock from public.product_variants where id = v_old_item.variant_id and company_id = v_profile.company_id for update;
      if found then
        v_new_stock := v_prev_stock - v_old_item.quantity;
        if v_new_stock < 0 then
          raise exception 'Cannot reduce purchase below current stock for "%"', v_old_item.product_name;
        end if;
        update public.product_variants set stock_quantity = v_new_stock, updated_at = now() where id = v_old_item.variant_id;
        insert into public.stock_movements (company_id, variant_id, movement_type, quantity, previous_stock, balance_after, reference_type, reference_id, reference_number, notes, created_by)
        values (v_profile.company_id, v_old_item.variant_id, 'adjustment', -v_old_item.quantity, v_prev_stock, v_new_stock, 'purchase_edit', v_existing.id, v_purchase_no, 'Purchase edit reversal', v_profile.id);
      end if;
    end loop;
    delete from public.supplier_ledger_entries where company_id = v_profile.company_id and reference_id = v_existing.id and entry_type = 'purchase';
  elsif v_status = 'recorded' then
    v_fy := coalesce(v_settings.financial_year, '2026-27');
    insert into public.purchase_sequences (company_id, financial_year, prefix, next_number)
    values (v_profile.company_id, v_fy, 'PUR', 1) on conflict (company_id, financial_year, prefix) do nothing;
    select next_number into v_next_num from public.purchase_sequences where company_id = v_profile.company_id and financial_year = v_fy and prefix = 'PUR' for update;
    update public.purchase_sequences set next_number = v_next_num + 1, updated_at = now() where company_id = v_profile.company_id and financial_year = v_fy and prefix = 'PUR';
    v_purchase_no := 'PUR/' || v_fy || '/' || lpad(v_next_num::text, 4, '0');
  end if;

  if v_existing.id is not null then
    v_purchase_id := v_existing.id;
    update public.purchases set
      purchase_number = coalesce(v_purchase_no, purchase_number),
      supplier_id = v_supplier_id,
      supplier_name = v_supplier_name,
      supplier_gstin = nullif(p_payload->>'supplierGstin', ''),
      supplier_invoice_no = nullif(p_payload->>'supplierInvoiceNo', ''),
      supplier_invoice_date = nullif(p_payload->>'supplierInvoiceDate', '')::date,
      purchase_date = coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
      status = v_status,
      supply_type = coalesce(nullif(p_payload->>'supplyType', ''), 'intra'),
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
      grand_total = v_grand_total,
      paid_amount = v_paid_amount,
      balance_due = v_balance,
      payment_status = v_pstatus,
      remarks = nullif(p_payload->>'remarks', ''),
      idempotency_key = v_idempotency,
      updated_at = now()
    where id = v_purchase_id and company_id = v_profile.company_id;
    delete from public.purchase_items where purchase_id = v_purchase_id and company_id = v_profile.company_id;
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
      coalesce(nullif(p_payload->>'supplyType', ''), 'intra'), coalesce(nullif(p_payload->>'paymentMode', ''), 'credit'),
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
    v_hsn := coalesce(nullif(trim(v_item->>'hsnCode'), ''), '6402');
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    v_pur_rate := coalesce((v_item->>'purchaseRate')::numeric, 0);
    v_sales_rate := coalesce((v_item->>'salesRate')::numeric, 0);
    v_mrp := coalesce((v_item->>'mrp')::numeric, 0);
    v_gst_rate := coalesce((v_item->>'gstRate')::numeric, 0);

    -- Auto-resolve or create product & variant when recording a purchase so inventory ALWAYS updates
    if v_status = 'recorded' and v_qty > 0 then
      if v_prod_id is null and v_article <> '' then
        select id into v_prod_id from public.products
        where company_id = v_profile.company_id and lower(article_number) = lower(v_article) limit 1;
        if not found then
          insert into public.products (
            company_id, name, article_number, colour, hsn_code, mrp, purchase_rate, wholesale_rate, gst_rate, active
          ) values (
            v_profile.company_id, v_prod_name, upper(v_article), v_colour, v_hsn, v_mrp, v_pur_rate, v_sales_rate, v_gst_rate, true
          ) returning id into v_prod_id;
        end if;
      end if;

      if v_var_id is null and v_prod_id is not null then
        select id into v_var_id from public.product_variants
        where product_id = v_prod_id and lower(size) = lower(v_size) and lower(colour) = lower(v_colour) limit 1;
        if not found then
          insert into public.product_variants (
            company_id, product_id, size, colour, sku, mrp, purchase_rate, wholesale_rate, gst_rate, stock_quantity, active
          ) values (
            v_profile.company_id, v_prod_id, v_size, v_colour,
            upper(coalesce(nullif(v_article, ''), 'ART')) || '-' || upper(coalesce(nullif(left(v_colour, 3), ''), 'STD')) || '-' || v_size,
            nullif(v_mrp, 0), nullif(v_pur_rate, 0), nullif(v_sales_rate, 0), nullif(v_gst_rate, 0), 0, true
          ) returning id into v_var_id;
        end if;
      end if;
    end if;

    insert into public.purchase_items (
      company_id, purchase_id, line_no, product_id, variant_id, article_number, product_name,
      colour, size, hsn_code, quantity, purchase_rate, mrp, sales_rate,
      discount_percent, discount_amount, taxable_amount, gst_rate,
      cgst_amount, sgst_amount, igst_amount, gst_amount, line_total
    ) values (
      v_profile.company_id, v_purchase_id, v_idx, v_prod_id, v_var_id,
      v_article, v_prod_name, v_colour, v_size, v_hsn, v_qty,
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
        'purchase', v_purchase_id, v_purchase_no, 'Purchase ' || v_purchase_no, v_profile.id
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
        coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date), 'purchase', 'Paid with purchase', v_profile.id
      );
      insert into public.supplier_ledger_entries (
        company_id, supplier_id, entry_date, entry_type, reference_id, reference_no,
        description, payable_increase, payable_reduction, created_by
      ) values (
        v_profile.company_id, v_supplier_id, coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
        'payment', v_purchase_id, v_purchase_no, 'Payment with purchase ' || v_purchase_no, 0, v_paid_amount, v_profile.id
      );
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (v_profile.company_id, v_profile.id, v_profile.full_name,
    case when v_status = 'recorded' then 'purchase.recorded' else 'purchase.draft_saved' end,
    'purchase', v_purchase_id,
    jsonb_build_object('purchaseNumber', v_purchase_no, 'supplier', v_supplier_name, 'grandTotal', v_grand_total));

  return jsonb_build_object('id', v_purchase_id, 'purchaseNumber', v_purchase_no, 'supplierId', v_supplier_id, 'status', v_status, 'duplicate', false);
end $$;

-- Idempotent historical purchase reconciliation:
-- Finds recorded purchase_items without a matching 'purchase' stock_movement,
-- resolves/creates the variant, and increments only the missing stock once.
do $$
declare
  v_row record;
  v_var_id uuid;
  v_prod_id uuid;
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
begin
  for v_row in
    select pi.id as item_id, pi.company_id, pi.purchase_id, p.purchase_number,
           pi.product_id, pi.variant_id, pi.article_number, pi.product_name,
           coalesce(pi.colour, '') as colour, coalesce(pi.size, '') as size,
           pi.quantity, pi.purchase_rate, pi.sales_rate, pi.mrp
    from public.purchase_items pi
    join public.purchases p on p.id = pi.purchase_id
    where p.status = 'recorded'
      and pi.quantity > 0
      and not exists (
        select 1 from public.stock_movements sm
        where sm.reference_id = pi.purchase_id
          and sm.reference_type = 'purchase'
          and (sm.variant_id = pi.variant_id or pi.variant_id is null)
      )
  loop
    v_var_id := v_row.variant_id;
    v_prod_id := v_row.product_id;

    if v_prod_id is null and coalesce(v_row.article_number, '') <> '' then
      select id into v_prod_id from public.products
      where company_id = v_row.company_id and lower(article_number) = lower(v_row.article_number) limit 1;
    end if;

    if v_var_id is null and v_prod_id is not null then
      select id into v_var_id from public.product_variants
      where product_id = v_prod_id and lower(size) = lower(v_row.size) and lower(colour) = lower(v_row.colour) limit 1;
      if not found then
        insert into public.product_variants (
          company_id, product_id, size, colour, sku, mrp, purchase_rate, wholesale_rate, stock_quantity, active
        ) values (
          v_row.company_id, v_prod_id, v_row.size, v_row.colour,
          upper(coalesce(nullif(v_row.article_number, ''), 'ART')) || '-' || upper(coalesce(nullif(left(v_row.colour, 3), ''), 'STD')) || '-' || v_row.size,
          nullif(v_row.mrp, 0), nullif(v_row.purchase_rate, 0), nullif(v_row.sales_rate, 0), 0, true
        ) returning id into v_var_id;
      end if;
      update public.purchase_items set variant_id = v_var_id where id = v_row.item_id;
    end if;

    if v_var_id is not null then
      select stock_quantity into v_prev_stock from public.product_variants where id = v_var_id for update;
      v_new_stock := coalesce(v_prev_stock, 0) + v_row.quantity;
      update public.product_variants set stock_quantity = v_new_stock, updated_at = now() where id = v_var_id;
      insert into public.stock_movements (
        company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
        reference_type, reference_id, reference_number, notes
      ) values (
        v_row.company_id, v_var_id, 'purchase', v_row.quantity, v_prev_stock, v_new_stock,
        'purchase', v_row.purchase_id, v_row.purchase_number, 'Reconciled purchase ' || coalesce(v_row.purchase_number, '')
      );
    end if;
  end loop;
end $$;
