-- ============================================================================
-- Footwear Wholesale Billing - V8 Performance Indexes & Dashboard RPC
-- Safe, non-destructive & idempotent
-- ============================================================================

-- 1. High-impact composite indexes for Dashboard, Billing, Ledger & Reports
create index if not exists invoices_company_status_date_idx
  on public.invoices(company_id, status, invoice_date desc);

create index if not exists invoices_company_status_created_idx
  on public.invoices(company_id, status, created_at desc);

create index if not exists invoices_company_customer_status_idx
  on public.invoices(company_id, customer_id, status)
  where customer_id is not null;

create index if not exists invoice_items_company_invoice_idx
  on public.invoice_items(company_id, invoice_id);

create index if not exists payments_company_paid_at_idx
  on public.payments(company_id, paid_at desc);

create index if not exists payments_company_customer_idx
  on public.payments(company_id, customer_id, paid_at)
  where customer_id is not null;

create index if not exists purchases_company_status_date_idx
  on public.purchases(company_id, status, purchase_date desc);

create index if not exists product_variants_company_active_prod_idx
  on public.product_variants(company_id, active, product_id);

create index if not exists products_company_active_name_idx
  on public.products(company_id, active, name, article_number);

create index if not exists stock_movements_company_created_idx
  on public.stock_movements(company_id, created_at desc);

create index if not exists stock_entries_company_date_idx
  on public.stock_entries(company_id, entry_date desc, created_at desc);

create index if not exists sales_returns_company_date_idx
  on public.sales_returns(company_id, return_date);

create index if not exists supplier_ledger_company_sup_date_idx
  on public.supplier_ledger_entries(company_id, supplier_id, entry_date, created_at);

create index if not exists expenses_company_date_idx
  on public.expenses(company_id, expense_date desc);

-- 2. Single-roundtrip Dashboard Summary RPC
create or replace function public.rpc_dashboard_summary(
  p_today date default current_date,
  p_chart_start date default (current_date - 13),
  p_threshold numeric default 6
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid := public.app_company_id();
  v_today_sales numeric := 0;
  v_today_invoices int := 0;
  v_customer_outstanding numeric := 0;
  v_today_collection numeric := 0;
  v_today_purchase numeric := 0;
  v_supplier_payable numeric := 0;
  v_total_pairs numeric := 0;
  v_stock_value numeric := 0;
  v_low_stock_count int := 0;
  v_chart jsonb := '[]'::jsonb;
  v_pending_customers jsonb := '[]'::jsonb;
  v_low_stock jsonb := '[]'::jsonb;
  v_top_products jsonb := '[]'::jsonb;
begin
  if v_company_id is null then
    raise exception 'Unauthorised';
  end if;

  select
    coalesce(sum(grand_total) filter (where invoice_date = p_today), 0),
    count(*) filter (where invoice_date = p_today),
    coalesce(sum(greatest(balance_due, 0)), 0)
  into v_today_sales, v_today_invoices, v_customer_outstanding
  from public.invoices
  where company_id = v_company_id and status = 'issued';

  select coalesce(sum(amount), 0)
  into v_today_collection
  from public.payments
  where company_id = v_company_id and paid_at = p_today;

  select
    coalesce(sum(grand_total) filter (where purchase_date = p_today), 0),
    coalesce(sum(greatest(balance_due, 0)), 0)
  into v_today_purchase, v_supplier_payable
  from public.purchases
  where company_id = v_company_id and status = 'recorded';

  select
    coalesce(sum(greatest(v.stock_quantity, 0)), 0),
    coalesce(sum(greatest(v.stock_quantity, 0) * coalesce(v.wholesale_rate, p.wholesale_rate, 0)), 0),
    count(*) filter (where v.stock_quantity <= coalesce(v.low_stock_level, p.low_stock_level, p_threshold))
  into v_total_pairs, v_stock_value, v_low_stock_count
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where v.company_id = v_company_id and v.active = true and p.active = true;

  select coalesce(jsonb_agg(row_to_json(c) order by c.dt), '[]'::jsonb)
  into v_chart
  from (
    select invoice_date::text as dt, coalesce(sum(grand_total), 0) as total
    from public.invoices
    where company_id = v_company_id and status = 'issued' and invoice_date >= p_chart_start
    group by invoice_date
  ) c;

  select coalesce(jsonb_agg(row_to_json(pc)), '[]'::jsonb)
  into v_pending_customers
  from (
    select coalesce(max(customer_name), 'Customer') as name, sum(balance_due) as due
    from public.invoices
    where company_id = v_company_id and status = 'issued' and balance_due > 0
    group by coalesce(customer_id::text, customer_name)
    order by due desc
    limit 6
  ) pc;

  select coalesce(jsonb_agg(row_to_json(ls)), '[]'::jsonb)
  into v_low_stock
  from (
    select v.id, p.name, p.article_number as article, v.size, v.colour,
           v.stock_quantity as qty, coalesce(v.low_stock_level, p.low_stock_level, p_threshold) as level
    from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.company_id = v_company_id and v.active = true and p.active = true
      and v.stock_quantity <= coalesce(v.low_stock_level, p.low_stock_level, p_threshold)
    order by v.stock_quantity asc
    limit 8
  ) ls;

  select coalesce(jsonb_agg(row_to_json(tp)), '[]'::jsonb)
  into v_top_products
  from (
    select coalesce(nullif(it.article_number, ''), it.description) as label,
           max(it.description) as name,
           sum(it.quantity) as qty,
           sum(it.line_total) as total
    from public.invoice_items it
    join public.invoices i on i.id = it.invoice_id
    where it.company_id = v_company_id and i.status = 'issued'
    group by coalesce(nullif(it.article_number, ''), it.description)
    order by qty desc
    limit 6
  ) tp;

  return jsonb_build_object(
    'todaySales', v_today_sales,
    'todayInvoicesCount', v_today_invoices,
    'totalCustomerOutstanding', v_customer_outstanding,
    'todayCollection', v_today_collection,
    'todayPurchase', v_today_purchase,
    'totalSupplierPayable', v_supplier_payable,
    'totalStockPairs', v_total_pairs,
    'stockValue', v_stock_value,
    'lowStockCount', v_low_stock_count,
    'chart', v_chart,
    'pendingCustomers', v_pending_customers,
    'lowStock', v_low_stock,
    'topProducts', v_top_products
  );
end;
$$;

-- 3. Ensure rpc_save_manual_stock_entry also registers product_size_series without overwriting existing series
create or replace function public.rpc_save_manual_stock_entry(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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

    if v_qty <= 0 then
      raise exception 'Quantity must be greater than zero for "%"', coalesce(nullif(v_prod_name, ''), v_article, 'item');
    end if;

    if v_prod_id is null and v_article <> '' then
      select id into v_prod_id from public.products
      where company_id = v_profile.company_id and lower(article_number) = lower(v_article) limit 1;
    end if;

    if v_var_id is null and v_prod_id is not null then
      select id into v_var_id from public.product_variants
      where product_id = v_prod_id and lower(size) = lower(v_size) and lower(colour) = lower(v_colour)
      limit 1;
      if not found then
        insert into public.product_variants (
          company_id, product_id, size, colour, sku, mrp, purchase_rate, wholesale_rate, stock_quantity, active
        ) values (
          v_profile.company_id, v_prod_id, v_size, v_colour,
          upper(v_article) || '-' || upper(coalesce(nullif(left(v_colour, 3), ''), 'STD')) || '-' || v_size,
          nullif(v_mrp, 0), nullif(v_pur_rate, 0), nullif(v_sales_rate, 0), 0, true
        ) returning id into v_var_id;
      end if;
    end if;

    if v_var_id is null then
      raise exception 'Product variant could not be resolved for "%"', coalesce(nullif(v_prod_name, ''), v_article, 'item');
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
        updated_at = now();
    end if;

    select stock_quantity into v_prev_stock from public.product_variants
    where id = v_var_id and company_id = v_profile.company_id for update;
    if not found then raise exception 'Product variant not found'; end if;

    v_new_stock := v_prev_stock + v_qty;
    update public.product_variants
    set stock_quantity = v_new_stock,
        purchase_rate = case when v_update_prices and v_pur_rate > 0 then v_pur_rate else purchase_rate end,
        wholesale_rate = case when v_update_prices and v_sales_rate > 0 then v_sales_rate else wholesale_rate end,
        mrp = case when v_update_prices and v_mrp > 0 then v_mrp else mrp end,
        updated_at = now()
    where id = v_var_id;

    insert into public.stock_entry_items (
      company_id, stock_entry_id, line_no, product_id, variant_id, article_number, product_name,
      brand, category, colour, size, quantity, purchase_rate, sales_rate, mrp
    ) values (
      v_profile.company_id, v_entry_id, v_idx, v_prod_id, v_var_id, v_article, v_prod_name,
      nullif(trim(v_item->>'brand'), ''), nullif(trim(v_item->>'category'), ''), v_colour, v_size, v_qty, v_pur_rate, v_sales_rate, v_mrp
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
