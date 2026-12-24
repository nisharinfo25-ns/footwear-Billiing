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
