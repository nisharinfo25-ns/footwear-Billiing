-- ============================================================================
-- Footwear Wholesale GST Billing - V2 Migration (Non-Destructive & Idempotent)
-- Adds: Purchase Management, Purchase Returns, Suppliers, Supplier Ledger,
-- Supplier Payments, Customer Ledger, Sales Returns, & Variant Purchase Rates
-- ============================================================================

-- 1. Extend existing tables safely without deleting business data
alter table public.products add column if not exists purchase_rate numeric(12,2) not null default 0;
alter table public.product_variants add column if not exists purchase_rate numeric(12,2);
alter table public.stock_movements add column if not exists previous_stock numeric(12,3);
alter table public.stock_movements add column if not exists reference_number text;

-- Update stock_movements movement_type check constraint safely
do $$
begin
  alter table public.stock_movements drop constraint if exists stock_movements_movement_type_check;
  alter table public.stock_movements add constraint stock_movements_movement_type_check
    check (movement_type in (
      'opening','purchase','purchase_return','purchase_cancellation',
      'sale','sales_return','sales_cancellation','adjustment','cancellation','return','damaged'
    ));
exception when others then null;
end $$;

-- 2. Suppliers
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  supplier_code text,
  gstin text,
  pan text,
  contact_person text,
  phone text,
  email text,
  address text,
  state text,
  state_code text,
  opening_balance numeric(14,2) not null default 0,
  payment_terms text,
  bank_name text,
  bank_account_no text,
  ifsc_code text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists suppliers_company_name_key on public.suppliers(company_id, lower(name));
create index if not exists suppliers_company_idx on public.suppliers(company_id);

-- 3. Purchase Sequences
create table if not exists public.purchase_sequences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  financial_year text not null,
  prefix text not null default 'PUR',
  next_number integer not null default 1 check (next_number >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, financial_year, prefix)
);

-- 4. Purchases
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  purchase_number text,
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name text not null default '',
  supplier_gstin text,
  supplier_invoice_no text,
  supplier_invoice_date date,
  purchase_date date not null default current_date,
  status text not null default 'recorded' check (status in ('draft','recorded','cancelled')),
  supply_type text not null default 'intra' check (supply_type in ('none','intra','inter')),
  payment_mode text not null default 'credit',
  total_pairs numeric(12,3) not null default 0,
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  taxable_total numeric(14,2) not null default 0,
  cgst_total numeric(14,2) not null default 0,
  sgst_total numeric(14,2) not null default 0,
  igst_total numeric(14,2) not null default 0,
  gst_total numeric(14,2) not null default 0,
  round_off numeric(14,2) not null default 0,
  grand_total numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid')),
  remarks text,
  idempotency_key text,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancel_reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists purchases_number_key on public.purchases(company_id, purchase_number) where purchase_number is not null;
create unique index if not exists purchases_idempotency_key on public.purchases(company_id, idempotency_key) where idempotency_key is not null;
create index if not exists purchases_company_date_idx on public.purchases(company_id, purchase_date desc);
create index if not exists purchases_supplier_idx on public.purchases(company_id, supplier_id);

-- 5. Purchase Items
create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  line_no integer not null,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  article_number text,
  product_name text not null,
  colour text,
  size text,
  hsn_code text,
  quantity numeric(12,3) not null default 0,
  purchase_rate numeric(12,2) not null default 0,
  mrp numeric(12,2) not null default 0,
  sales_rate numeric(12,2) not null default 0,
  discount_percent numeric(6,2) not null default 0,
  discount_amount numeric(14,2) not null default 0,
  taxable_amount numeric(14,2) not null default 0,
  gst_rate numeric(6,2) not null default 0,
  cgst_amount numeric(14,2) not null default 0,
  sgst_amount numeric(14,2) not null default 0,
  igst_amount numeric(14,2) not null default 0,
  gst_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists purchase_items_purchase_idx on public.purchase_items(purchase_id);
create index if not exists purchase_items_variant_idx on public.purchase_items(variant_id);

-- 6. Purchase Returns & Items
create table if not exists public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  return_number text not null,
  purchase_id uuid references public.purchases(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name text not null,
  return_date date not null default current_date,
  debit_note_no text,
  total_pairs numeric(12,3) not null default 0,
  taxable_total numeric(14,2) not null default 0,
  gst_total numeric(14,2) not null default 0,
  grand_total numeric(14,2) not null default 0,
  reason text,
  idempotency_key text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists purchase_returns_number_key on public.purchase_returns(company_id, return_number);
create unique index if not exists purchase_returns_idem_key on public.purchase_returns(company_id, idempotency_key) where idempotency_key is not null;

create table if not exists public.purchase_return_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  return_id uuid not null references public.purchase_returns(id) on delete cascade,
  purchase_item_id uuid references public.purchase_items(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  article_number text,
  product_name text not null,
  colour text,
  size text,
  quantity numeric(12,3) not null,
  rate numeric(12,2) not null default 0,
  gst_rate numeric(6,2) not null default 0,
  taxable_amount numeric(14,2) not null default 0,
  gst_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0
);
create index if not exists purchase_return_items_ret_idx on public.purchase_return_items(return_id);

-- 7. Supplier Payments & Supplier Ledger
create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  purchase_id uuid references public.purchases(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','upi','bank','cheque','adjustment')),
  reference text,
  paid_at date not null default current_date,
  source text not null default 'manual',
  notes text,
  idempotency_key text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists supplier_payments_idem_key on public.supplier_payments(company_id, idempotency_key) where idempotency_key is not null;
create index if not exists supplier_payments_supplier_idx on public.supplier_payments(company_id, supplier_id, paid_at desc);

create table if not exists public.supplier_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  entry_date date not null default current_date,
  entry_type text not null check (entry_type in ('opening','purchase','payment','purchase_return','purchase_cancellation','adjustment')),
  reference_id uuid,
  reference_no text,
  description text,
  payable_increase numeric(14,2) not null default 0,
  payable_reduction numeric(14,2) not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists supplier_ledger_idx on public.supplier_ledger_entries(company_id, supplier_id, entry_date asc, created_at asc);

-- 8. Sales Returns & Customer Ledger
create table if not exists public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  return_number text not null,
  invoice_id uuid references public.invoices(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  return_date date not null default current_date,
  credit_note_no text,
  total_pairs numeric(12,3) not null default 0,
  taxable_total numeric(14,2) not null default 0,
  gst_total numeric(14,2) not null default 0,
  grand_total numeric(14,2) not null default 0,
  reason text,
  idempotency_key text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists sales_returns_number_key on public.sales_returns(company_id, return_number);
create unique index if not exists sales_returns_idem_key on public.sales_returns(company_id, idempotency_key) where idempotency_key is not null;

create table if not exists public.sales_return_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  return_id uuid not null references public.sales_returns(id) on delete cascade,
  invoice_item_id uuid references public.invoice_items(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  article_number text,
  product_name text not null,
  colour text,
  size text,
  quantity numeric(12,3) not null,
  is_damaged boolean not null default false,
  rate numeric(12,2) not null default 0,
  gst_rate numeric(6,2) not null default 0,
  taxable_amount numeric(14,2) not null default 0,
  gst_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0
);
create index if not exists sales_return_items_ret_idx on public.sales_return_items(return_id);

create table if not exists public.customer_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  entry_date date not null default current_date,
  entry_type text not null check (entry_type in ('opening','sale','payment','sales_return','sales_cancellation','adjustment')),
  reference_id uuid,
  reference_no text,
  description text,
  debit numeric(14,2) not null default 0,
  credit numeric(14,2) not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists customer_ledger_idx on public.customer_ledger_entries(company_id, customer_id, entry_date asc, created_at asc);

-- 9. Updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['suppliers','purchase_sequences','purchases']
  loop
    execute format('drop trigger if exists set_%1$s_updated_at on public.%1$I', t);
    execute format('create trigger set_%1$s_updated_at before update on public.%1$I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- 10. Enable RLS & Company Isolation Policies
do $$
declare t text;
begin
  foreach t in array array[
    'suppliers','purchase_sequences','purchases','purchase_items',
    'purchase_returns','purchase_return_items','supplier_payments','supplier_ledger_entries',
    'sales_returns','sales_return_items','customer_ledger_entries'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_company_select on public.%I', t, t);
    execute format('create policy %I_company_select on public.%I for select using (company_id = public.app_company_id())', t, t);
    execute format('drop policy if exists %I_company_insert on public.%I', t, t);
    execute format('create policy %I_company_insert on public.%I for insert with check (company_id = public.app_company_id())', t, t);
    execute format('drop policy if exists %I_company_update on public.%I', t, t);
    execute format('create policy %I_company_update on public.%I for update using (company_id = public.app_company_id()) with check (company_id = public.app_company_id())', t, t);
    execute format('drop policy if exists %I_company_delete on public.%I', t, t);
    execute format('create policy %I_company_delete on public.%I for delete using (company_id = public.app_company_id() and public.app_role() = ''admin'')', t, t);
  end loop;
end $$;

grant select, insert, update, delete on all tables in schema public to authenticated;

-- 11. Atomic RPC: rpc_save_purchase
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
  v_var_id uuid;
  v_qty numeric(12,3);
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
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

  if v_paid_amount < 0 then v_paid_amount := 0; end if;
  if v_paid_amount > v_grand_total then v_paid_amount := v_grand_total; end if;
  v_balance := round(greatest(v_grand_total - v_paid_amount, 0), 2);
  v_pstatus := case when v_balance <= 0.005 then 'paid' when v_paid_amount > 0 then 'partial' else 'unpaid' end;

  if v_existing.id is not null and v_existing.status = 'recorded' then
    v_purchase_no := v_existing.purchase_number;
    -- Reverse previous stock additions safely before applying edited quantities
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
    v_var_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);

    insert into public.purchase_items (
      company_id, purchase_id, line_no, product_id, variant_id, article_number, product_name,
      colour, size, hsn_code, quantity, purchase_rate, mrp, sales_rate,
      discount_percent, discount_amount, taxable_amount, gst_rate,
      cgst_amount, sgst_amount, igst_amount, gst_amount, line_total
    ) values (
      v_profile.company_id, v_purchase_id, v_idx,
      nullif(trim(v_item->>'productId'), '')::uuid, v_var_id,
      coalesce(v_item->>'articleNumber', ''), coalesce(v_item->>'productName', ''),
      coalesce(v_item->>'colour', ''), coalesce(v_item->>'size', ''),
      coalesce(v_item->>'hsnCode', ''), v_qty,
      coalesce((v_item->>'purchaseRate')::numeric, 0), coalesce((v_item->>'mrp')::numeric, 0),
      coalesce((v_item->>'salesRate')::numeric, 0), coalesce((v_item->>'discountPercent')::numeric, 0),
      coalesce((v_item->>'discountAmount')::numeric, 0), coalesce((v_item->>'taxableAmount')::numeric, 0),
      coalesce((v_item->>'gstRate')::numeric, 0), coalesce((v_item->>'cgstAmount')::numeric, 0),
      coalesce((v_item->>'sgstAmount')::numeric, 0), coalesce((v_item->>'igstAmount')::numeric, 0),
      coalesce((v_item->>'gstAmount')::numeric, 0), coalesce((v_item->>'lineTotal')::numeric, 0)
    );

    if v_status = 'recorded' and v_var_id is not null and v_qty > 0 then
      select stock_quantity into v_prev_stock from public.product_variants where id = v_var_id and company_id = v_profile.company_id for update;
      if not found then raise exception 'Product variant not found'; end if;
      v_new_stock := v_prev_stock + v_qty;
      update public.product_variants
      set stock_quantity = v_new_stock,
          purchase_rate = coalesce((v_item->>'purchaseRate')::numeric, purchase_rate),
          updated_at = now()
      where id = v_var_id and company_id = v_profile.company_id;

      insert into public.stock_movements (
        company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
        reference_type, reference_id, reference_number, notes, created_by
      ) values (
        v_profile.company_id, v_var_id, 'purchase', v_qty, v_prev_stock, v_new_stock,
        'purchase', v_purchase_id, v_purchase_no, 'Purchase ' || coalesce(v_purchase_no, ''), v_profile.id
      );
    end if;
  end loop;

  if v_status = 'recorded' and v_supplier_id is not null then
    insert into public.supplier_ledger_entries (
      company_id, supplier_id, entry_date, entry_type, reference_id, reference_no,
      description, payable_increase, payable_reduction, created_by
    ) values (
      v_profile.company_id, v_supplier_id,
      coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
      'purchase', v_purchase_id, v_purchase_no,
      'Purchase Invoice ' || coalesce(nullif(p_payload->>'supplierInvoiceNo', ''), v_purchase_no),
      v_grand_total, 0, v_profile.id
    );

    if v_paid_amount > 0 and v_existing.id is null then
      insert into public.supplier_payments (
        company_id, supplier_id, purchase_id, amount, method, reference, paid_at, source, notes, created_by
      ) values (
        v_profile.company_id, v_supplier_id, v_purchase_id, v_paid_amount,
        case when (p_payload->>'paymentMode') in ('cash','upi','bank','cheque','adjustment') then p_payload->>'paymentMode' else 'cash' end,
        v_purchase_no, coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
        'purchase', 'Paid with purchase', v_profile.id
      );
      insert into public.supplier_ledger_entries (
        company_id, supplier_id, entry_date, entry_type, reference_id, reference_no,
        description, payable_increase, payable_reduction, created_by
      ) values (
        v_profile.company_id, v_supplier_id,
        coalesce(nullif(p_payload->>'purchaseDate', '')::date, current_date),
        'payment', v_purchase_id, v_purchase_no,
        'Payment made with purchase ' || v_purchase_no, 0, v_paid_amount, v_profile.id
      );
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (v_profile.company_id, v_profile.id, v_profile.full_name,
    case when v_status = 'recorded' then 'purchase.recorded' else 'purchase.draft_saved' end,
    'purchase', v_purchase_id,
    jsonb_build_object('purchaseNumber', v_purchase_no, 'supplier', v_supplier_name, 'grandTotal', v_grand_total));

  return jsonb_build_object('id', v_purchase_id, 'purchaseNumber', v_purchase_no, 'status', v_status, 'duplicate', false);
end $$;

-- 12. Atomic RPC: rpc_record_supplier_payment
create or replace function public.rpc_record_supplier_payment(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_supplier_id uuid := (p_payload->>'supplierId')::uuid;
  v_purchase_id uuid := nullif(trim(p_payload->>'purchaseId'), '')::uuid;
  v_amount numeric(14,2) := coalesce((p_payload->>'amount')::numeric, 0);
  v_method text := coalesce(nullif(p_payload->>'method', ''), 'cash');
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
    update public.purchases set paid_amount = v_paid, balance_due = v_bal, payment_status = v_pstatus, updated_at = now() where id = v_purchase.id;
  end if;

  insert into public.supplier_ledger_entries (company_id, supplier_id, entry_date, entry_type, reference_id, reference_no, description, payable_increase, payable_reduction, created_by)
  values (v_profile.company_id, v_supplier_id, v_paid_at, 'payment', v_payment_id, coalesce(nullif(p_payload->>'reference', ''), v_purchase_no, 'PAY'),
    coalesce(nullif(p_payload->>'notes', ''), 'Supplier payment (' || v_method || ')'), 0, v_amount, v_profile.id);

  return jsonb_build_object('id', v_payment_id, 'duplicate', false);
end $$;

-- 13. Atomic RPC: rpc_create_purchase_return
create or replace function public.rpc_create_purchase_return(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_purchase record;
  v_return_id uuid;
  v_return_no text;
  v_idem text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_item jsonb;
  v_var_id uuid;
  v_qty numeric(12,3);
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
  v_total_pairs numeric(12,3) := 0;
  v_taxable numeric(14,2) := 0;
  v_gst numeric(14,2) := 0;
  v_grand numeric(14,2) := 0;
  v_new_bal numeric(14,2);
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  if v_idem is not null then
    select id, return_number into v_return_id, v_return_no from public.purchase_returns where company_id = v_profile.company_id and idempotency_key = v_idem limit 1;
    if found then return jsonb_build_object('id', v_return_id, 'returnNumber', v_return_no, 'duplicate', true); end if;
  end if;

  select * into v_purchase from public.purchases where id = (p_payload->>'purchaseId')::uuid and company_id = v_profile.company_id limit 1 for update;
  if not found then raise exception 'Purchase not found'; end if;
  if v_purchase.status <> 'recorded' then raise exception 'Returns only apply to recorded purchases'; end if;

  v_return_no := 'PR/' || to_char(current_date, 'YYYYMMDD') || '/' || lpad((floor(random() * 9000 + 1000))::int::text, 4, '0');

  insert into public.purchase_returns (company_id, return_number, purchase_id, supplier_id, supplier_name, return_date, debit_note_no, reason, idempotency_key, created_by)
  values (v_profile.company_id, v_return_no, v_purchase.id, v_purchase.supplier_id, v_purchase.supplier_name,
    coalesce(nullif(p_payload->>'returnDate', '')::date, current_date), nullif(p_payload->>'debitNoteNo', ''), nullif(p_payload->>'reason', ''), v_idem, v_profile.id)
  returning id into v_return_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_var_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    if v_qty <= 0 then continue; end if;

    select stock_quantity into v_prev_stock from public.product_variants where id = v_var_id and company_id = v_profile.company_id for update;
    if not found then raise exception 'Product variant not found'; end if;
    v_new_stock := v_prev_stock - v_qty;
    if v_new_stock < 0 then raise exception 'Insufficient stock to process purchase return for %', coalesce(v_item->>'articleNumber', 'item'); end if;

    update public.product_variants set stock_quantity = v_new_stock, updated_at = now() where id = v_var_id;
    insert into public.stock_movements (company_id, variant_id, movement_type, quantity, previous_stock, balance_after, reference_type, reference_id, reference_number, notes, created_by)
    values (v_profile.company_id, v_var_id, 'purchase_return', -v_qty, v_prev_stock, v_new_stock, 'purchase_return', v_return_id, v_return_no, coalesce(nullif(p_payload->>'reason', ''), 'Purchase return ' || v_return_no), v_profile.id);

    insert into public.purchase_return_items (company_id, return_id, purchase_item_id, variant_id, article_number, product_name, colour, size, quantity, rate, gst_rate, taxable_amount, gst_amount, line_total)
    values (v_profile.company_id, v_return_id, nullif(trim(v_item->>'purchaseItemId'), '')::uuid, v_var_id,
      v_item->>'articleNumber', coalesce(v_item->>'productName', ''), v_item->>'colour', v_item->>'size', v_qty,
      coalesce((v_item->>'rate')::numeric, 0), coalesce((v_item->>'gstRate')::numeric, 0),
      coalesce((v_item->>'taxableAmount')::numeric, 0), coalesce((v_item->>'gstAmount')::numeric, 0), coalesce((v_item->>'lineTotal')::numeric, 0));

    v_total_pairs := v_total_pairs + v_qty;
    v_taxable := v_taxable + coalesce((v_item->>'taxableAmount')::numeric, 0);
    v_gst := v_gst + coalesce((v_item->>'gstAmount')::numeric, 0);
    v_grand := v_grand + coalesce((v_item->>'lineTotal')::numeric, 0);
  end loop;

  if v_total_pairs <= 0 then raise exception 'Enter at least one return quantity'; end if;

  update public.purchase_returns set total_pairs = v_total_pairs, taxable_total = v_taxable, gst_total = v_gst, grand_total = v_grand where id = v_return_id;

  v_new_bal := greatest(v_purchase.balance_due - v_grand, 0);
  update public.purchases set balance_due = v_new_bal,
    payment_status = case when v_new_bal <= 0.005 then 'paid' when paid_amount > 0 then 'partial' else 'unpaid' end,
    updated_at = now()
  where id = v_purchase.id;

  if v_purchase.supplier_id is not null then
    insert into public.supplier_ledger_entries (company_id, supplier_id, entry_date, entry_type, reference_id, reference_no, description, payable_increase, payable_reduction, created_by)
    values (v_profile.company_id, v_purchase.supplier_id, coalesce(nullif(p_payload->>'returnDate', '')::date, current_date),
      'purchase_return', v_return_id, v_return_no, 'Purchase Return against ' || coalesce(v_purchase.purchase_number, ''), 0, v_grand, v_profile.id);
  end if;

  return jsonb_build_object('id', v_return_id, 'returnNumber', v_return_no, 'duplicate', false);
end $$;

-- 14. Atomic RPC: rpc_create_sales_return
create or replace function public.rpc_create_sales_return(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_invoice record;
  v_return_id uuid;
  v_return_no text;
  v_idem text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_item jsonb;
  v_var_id uuid;
  v_qty numeric(12,3);
  v_damaged boolean;
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
  v_total_pairs numeric(12,3) := 0;
  v_taxable numeric(14,2) := 0;
  v_gst numeric(14,2) := 0;
  v_grand numeric(14,2) := 0;
  v_new_bal numeric(14,2);
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  if v_idem is not null then
    select id, return_number into v_return_id, v_return_no from public.sales_returns where company_id = v_profile.company_id and idempotency_key = v_idem limit 1;
    if found then return jsonb_build_object('id', v_return_id, 'returnNumber', v_return_no, 'duplicate', true); end if;
  end if;

  select * into v_invoice from public.invoices where id = (p_payload->>'invoiceId')::uuid and company_id = v_profile.company_id limit 1 for update;
  if not found then raise exception 'Invoice not found'; end if;
  if v_invoice.status <> 'issued' then raise exception 'Returns only apply to issued invoices'; end if;

  v_return_no := 'SR/' || to_char(current_date, 'YYYYMMDD') || '/' || lpad((floor(random() * 9000 + 1000))::int::text, 4, '0');

  insert into public.sales_returns (company_id, return_number, invoice_id, customer_id, customer_name, return_date, credit_note_no, reason, idempotency_key, created_by)
  values (v_profile.company_id, v_return_no, v_invoice.id, v_invoice.customer_id, v_invoice.customer_name,
    coalesce(nullif(p_payload->>'returnDate', '')::date, current_date), nullif(p_payload->>'creditNoteNo', ''), nullif(p_payload->>'reason', ''), v_idem, v_profile.id)
  returning id into v_return_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_var_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    v_damaged := coalesce((v_item->>'isDamaged')::boolean, false);
    if v_qty <= 0 then continue; end if;

    if v_var_id is not null then
      select stock_quantity into v_prev_stock from public.product_variants where id = v_var_id and company_id = v_profile.company_id for update;
      if found then
        if not v_damaged then
          v_new_stock := v_prev_stock + v_qty;
          update public.product_variants set stock_quantity = v_new_stock, updated_at = now() where id = v_var_id;
          insert into public.stock_movements (company_id, variant_id, movement_type, quantity, previous_stock, balance_after, reference_type, reference_id, reference_number, notes, created_by)
          values (v_profile.company_id, v_var_id, 'sales_return', v_qty, v_prev_stock, v_new_stock, 'sales_return', v_return_id, v_return_no, 'Sellable return ' || v_return_no, v_profile.id);
        else
          insert into public.stock_movements (company_id, variant_id, movement_type, quantity, previous_stock, balance_after, reference_type, reference_id, reference_number, notes, created_by)
          values (v_profile.company_id, v_var_id, 'damaged', 0, v_prev_stock, v_prev_stock, 'sales_return', v_return_id, v_return_no, 'Damaged return (not restocked) ' || v_return_no, v_profile.id);
        end if;
      end if;
    end if;

    insert into public.sales_return_items (company_id, return_id, invoice_item_id, variant_id, article_number, product_name, colour, size, quantity, is_damaged, rate, gst_rate, taxable_amount, gst_amount, line_total)
    values (v_profile.company_id, v_return_id, nullif(trim(v_item->>'invoiceItemId'), '')::uuid, v_var_id,
      v_item->>'articleNumber', coalesce(v_item->>'productName', ''), v_item->>'colour', v_item->>'size', v_qty, v_damaged,
      coalesce((v_item->>'rate')::numeric, 0), coalesce((v_item->>'gstRate')::numeric, 0),
      coalesce((v_item->>'taxableAmount')::numeric, 0), coalesce((v_item->>'gstAmount')::numeric, 0), coalesce((v_item->>'lineTotal')::numeric, 0));

    v_total_pairs := v_total_pairs + v_qty;
    v_taxable := v_taxable + coalesce((v_item->>'taxableAmount')::numeric, 0);
    v_gst := v_gst + coalesce((v_item->>'gstAmount')::numeric, 0);
    v_grand := v_grand + coalesce((v_item->>'lineTotal')::numeric, 0);
  end loop;

  if v_total_pairs <= 0 then raise exception 'Enter at least one return quantity'; end if;

  update public.sales_returns set total_pairs = v_total_pairs, taxable_total = v_taxable, gst_total = v_gst, grand_total = v_grand where id = v_return_id;

  v_new_bal := greatest(v_invoice.balance_due - v_grand, 0);
  update public.invoices set balance_due = v_new_bal,
    payment_status = case when v_new_bal <= 0.005 then 'paid' when amount_received > 0 then 'partial' else payment_status end,
    updated_at = now()
  where id = v_invoice.id;

  if v_invoice.customer_id is not null then
    insert into public.customer_ledger_entries (company_id, customer_id, entry_date, entry_type, reference_id, reference_no, description, debit, credit, created_by)
    values (v_profile.company_id, v_invoice.customer_id, coalesce(nullif(p_payload->>'returnDate', '')::date, current_date),
      'sales_return', v_return_id, v_return_no, 'Sales Return / Credit Note against ' || coalesce(v_invoice.invoice_number, ''), 0, v_grand, v_profile.id);
  end if;

  return jsonb_build_object('id', v_return_id, 'returnNumber', v_return_no, 'duplicate', false);
end $$;
