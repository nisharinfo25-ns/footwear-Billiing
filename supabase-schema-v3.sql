-- ============================================================================
-- Footwear Wholesale GST Billing - V3 Migration (Non-Destructive & Idempotent)
-- Fixes:
-- 1. record "v_purchase" is not assigned yet in rpc_record_supplier_payment
-- 2. Tax Supply Type 'none' on purchases + Manual Supplier Auto-Creation
-- 3. Product-wise GST Invoice (bill_type, linked_sales_id, pending_stock_allocations)
-- 4. Cash & Bank Transfers + Daily Closing History
-- 5. High-scale performance indexes
-- ============================================================================

-- 1. Allow supply_type = 'none' on purchases
do $$
begin
  alter table public.purchases drop constraint if exists purchases_supply_type_check;
  alter table public.purchases add constraint purchases_supply_type_check
    check (supply_type in ('none','intra','inter'));
exception when others then null;
end $$;

-- 2. Extend invoices for Sales Bill vs GST Invoice + linked bill support
alter table public.invoices add column if not exists bill_type text not null default 'sales_bill';
do $$
begin
  alter table public.invoices drop constraint if exists invoices_bill_type_check;
  alter table public.invoices add constraint invoices_bill_type_check
    check (bill_type in ('sales_bill','gst_invoice'));
exception when others then null;
end $$;
alter table public.invoices add column if not exists linked_sales_id uuid references public.invoices(id) on delete set null;

-- 3. Product-level reserved quantity & pending stock allocations (for product-wise GST Invoices)
alter table public.products add column if not exists reserved_quantity numeric(12,3) not null default 0;

create table if not exists public.pending_stock_allocations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  invoice_item_id uuid references public.invoice_items(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity numeric(12,3) not null default 0,
  allocated_quantity numeric(12,3) not null default 0,
  status text not null default 'pending' check (status in ('pending','allocated','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pending_alloc_company_idx on public.pending_stock_allocations(company_id, status);
create index if not exists pending_alloc_product_idx on public.pending_stock_allocations(product_id, status);

-- 4. Cash & Bank Transfers (Cash Deposits, Withdrawals, Bank Transfers)
create table if not exists public.cash_bank_transfers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  transfer_date date not null default current_date,
  transfer_type text not null check (transfer_type in ('cash_deposit','cash_withdrawal','bank_transfer')),
  from_account text not null default 'Cash in Hand',
  to_account text not null default 'Bank Account',
  amount numeric(14,2) not null check (amount > 0),
  reference text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists cash_bank_transfers_company_date_idx on public.cash_bank_transfers(company_id, transfer_date desc);

-- 5. Daily Closing History
create table if not exists public.daily_closings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  closing_date date not null,
  opening_cash numeric(14,2) not null default 0,
  cash_received numeric(14,2) not null default 0,
  cash_paid numeric(14,2) not null default 0,
  cash_expenses numeric(14,2) not null default 0,
  cash_refunds numeric(14,2) not null default 0,
  cash_transfers numeric(14,2) not null default 0,
  expected_closing_cash numeric(14,2) not null default 0,
  actual_cash_in_hand numeric(14,2) not null default 0,
  difference numeric(14,2) not null default 0,
  status text not null check (status in ('matched','shortage','excess')),
  bank_closing_balance numeric(14,2) not null default 0,
  remarks text,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_by_name text,
  created_at timestamptz not null default now()
);
create unique index if not exists daily_closings_company_date_key on public.daily_closings(company_id, closing_date);

-- RLS for new tables
alter table public.pending_stock_allocations enable row level security;
alter table public.cash_bank_transfers enable row level security;
alter table public.daily_closings enable row level security;

drop policy if exists pending_alloc_select on public.pending_stock_allocations;
create policy pending_alloc_select on public.pending_stock_allocations for select using (company_id = public.app_company_id());
drop policy if exists pending_alloc_write on public.pending_stock_allocations;
create policy pending_alloc_write on public.pending_stock_allocations for all using (company_id = public.app_company_id()) with check (company_id = public.app_company_id());

drop policy if exists cash_bank_transfers_select on public.cash_bank_transfers;
create policy cash_bank_transfers_select on public.cash_bank_transfers for select using (company_id = public.app_company_id());
drop policy if exists cash_bank_transfers_write on public.cash_bank_transfers;
create policy cash_bank_transfers_write on public.cash_bank_transfers for all using (company_id = public.app_company_id()) with check (company_id = public.app_company_id());

drop policy if exists daily_closings_select on public.daily_closings;
create policy daily_closings_select on public.daily_closings for select using (company_id = public.app_company_id());
drop policy if exists daily_closings_write on public.daily_closings;
create policy daily_closings_write on public.daily_closings for all using (company_id = public.app_company_id()) with check (company_id = public.app_company_id());

-- 6. Fix rpc_record_supplier_payment (never access v_purchase when v_purchase_id is null)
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
    update public.purchases set paid_amount = v_paid, balance_due = v_bal, payment_status = v_pstatus, updated_at = now() where id = v_purchase_id;
  end if;

  insert into public.supplier_ledger_entries (company_id, supplier_id, entry_date, entry_type, reference_id, reference_no, description, payable_increase, payable_reduction, created_by)
  values (v_profile.company_id, v_supplier_id, v_paid_at, 'payment', v_payment_id, coalesce(nullif(p_payload->>'reference', ''), v_purchase_no, 'PAY'),
    coalesce(nullif(p_payload->>'notes', ''), 'Supplier payment (' || v_method || ')'), 0, v_amount, v_profile.id);

  return jsonb_build_object('id', v_payment_id, 'duplicate', false);
end $$;

-- 7. Update rpc_save_purchase with Manual Supplier Auto-Creation & supplyType 'none'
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
          purchase_rate = coalesce(nullif((v_item->>'purchaseRate')::numeric, 0), purchase_rate),
          wholesale_rate = coalesce(nullif((v_item->>'salesRate')::numeric, 0), wholesale_rate),
          mrp = coalesce(nullif((v_item->>'mrp')::numeric, 0), mrp),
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

-- 8. Update rpc_save_invoice for billType ('sales_bill' | 'gst_invoice'), linkedSalesId, and product-wise GST invoice allocation
create or replace function public.rpc_save_invoice(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_settings record;
  v_company record;
  v_idempotency text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_req_id uuid := nullif(trim(p_payload->>'id'), '')::uuid;
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'issued');
  v_bill_type text := case when p_payload->>'billType' = 'gst_invoice' then 'gst_invoice' else 'sales_bill' end;
  v_linked_sales_id uuid := nullif(trim(p_payload->>'linkedSalesId'), '')::uuid;
  v_existing record;
  v_invoice_id uuid;
  v_invoice_number text := null;
  v_issued_at timestamptz := null;
  v_next_num integer;
  v_fy text;
  v_prefix text;
  v_item jsonb;
  v_item_id uuid;
  v_idx integer := 0;
  v_product_id uuid;
  v_variant_id uuid;
  v_base_qty numeric(12,3);
  v_new_stock numeric(12,3);
  v_avail_stock numeric(12,3);
  v_reserved_stock numeric(12,3);
  v_grand_total numeric(14,2) := coalesce((p_payload->>'grandTotal')::numeric, 0);
  v_received numeric(14,2) := coalesce((p_payload->>'amountReceived')::numeric, 0);
  v_balance numeric(14,2) := coalesce((p_payload->>'balanceDue')::numeric, 0);
  v_payment_type text := coalesce(nullif(p_payload->>'paymentType', ''), 'cash');
  v_payment_status text := coalesce(nullif(p_payload->>'paymentStatus', ''), 'unpaid');
  v_customer jsonb := coalesce(p_payload->'customer', '{}'::jsonb);
  v_customer_id uuid := nullif(trim(v_customer->>'id'), '')::uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, role, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active billing profile not found'; end if;
  select * into v_company from public.companies where id = v_profile.company_id and active = true limit 1;
  if not found then raise exception 'Company is inactive'; end if;
  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  if v_status not in ('draft', 'issued') then raise exception 'Invalid invoice status'; end if;

  if v_idempotency is not null then
    select id, status, invoice_number into v_existing
    from public.invoices where company_id = v_profile.company_id and idempotency_key = v_idempotency limit 1 for update;
    if found and v_existing.status = 'issued' then
      return jsonb_build_object('id', v_existing.id, 'invoiceNumber', v_existing.invoice_number, 'status', 'issued', 'duplicate', true);
    end if;
  end if;

  if v_existing.id is null and v_req_id is not null then
    select id, status, invoice_number into v_existing
    from public.invoices where id = v_req_id and company_id = v_profile.company_id limit 1 for update;
    if not found then raise exception 'Invoice not found'; end if;
    if v_existing.status = 'issued' then
      return jsonb_build_object('id', v_existing.id, 'invoiceNumber', v_existing.invoice_number, 'status', 'issued', 'duplicate', true);
    end if;
    if v_existing.status = 'cancelled' then raise exception 'Cancelled invoices cannot be edited'; end if;
  end if;

  if v_status = 'issued' then
    v_fy := coalesce(v_settings.financial_year, '2026-27');
    v_prefix := case when v_bill_type = 'gst_invoice' then coalesce(v_settings.invoice_prefix, 'INV') else 'SB' end;

    insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
    values (v_profile.company_id, v_fy, v_prefix, coalesce(v_settings.invoice_start_number, 1))
    on conflict (company_id, financial_year, prefix) do nothing;

    select next_number into v_next_num from public.invoice_sequences
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix for update;

    update public.invoice_sequences set next_number = v_next_num + 1, updated_at = now()
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix;

    v_invoice_number := regexp_replace(v_prefix, '[/\\]+$', '') || '/' || v_fy || '/' || lpad(v_next_num::text, 4, '0');
    v_issued_at := now();
  end if;

  if v_existing.id is not null then
    v_invoice_id := v_existing.id;
    update public.invoices set
      invoice_number = v_invoice_number,
      invoice_date = coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      status = v_status,
      bill_type = v_bill_type,
      linked_sales_id = v_linked_sales_id,
      customer_id = v_customer_id,
      customer_name = coalesce(v_customer->>'name', ''),
      customer_gstin = nullif(v_customer->>'gstin', ''),
      customer_phone = nullif(v_customer->>'phone', ''),
      customer_email = nullif(v_customer->>'email', ''),
      billing_address = nullif(v_customer->>'billingAddress', ''),
      shipping_address = coalesce(nullif(v_customer->>'shippingAddress', ''), nullif(v_customer->>'billingAddress', '')),
      billing_state = coalesce(nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      billing_state_code = coalesce(nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      billing_pin_code = nullif(v_customer->>'billingPin', ''),
      shipping_state = coalesce(nullif(v_customer->>'shippingState', ''), nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      shipping_state_code = coalesce(nullif(v_customer->>'shippingStateCode', ''), nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      shipping_pin_code = coalesce(nullif(v_customer->>'shippingPin', ''), nullif(v_customer->>'billingPin', '')),
      place_of_supply = coalesce(nullif(p_payload->>'placeOfSupply', ''), nullif(v_customer->>'billingState', '')),
      place_of_supply_code = coalesce(nullif(p_payload->>'placeOfSupplyCode', ''), nullif(v_customer->>'billingStateCode', '')),
      supply_type = coalesce(nullif(p_payload->>'supplyType', ''), 'intra'),
      payment_type = v_payment_type,
      subtotal = coalesce((p_payload->>'subtotal')::numeric, 0),
      discount_total = coalesce((p_payload->>'discountTotal')::numeric, 0),
      taxable_total = coalesce((p_payload->>'taxableTotal')::numeric, 0),
      cgst_total = coalesce((p_payload->>'cgstTotal')::numeric, 0),
      sgst_total = coalesce((p_payload->>'sgstTotal')::numeric, 0),
      igst_total = coalesce((p_payload->>'igstTotal')::numeric, 0),
      gst_total = coalesce((p_payload->>'gstTotal')::numeric, 0),
      additional_charges = coalesce((p_payload->>'additionalCharges')::numeric, 0),
      additional_charges_label = coalesce(nullif(p_payload->>'additionalChargesLabel', ''), 'Freight / Other Charges'),
      round_off = coalesce((p_payload->>'roundOff')::numeric, 0),
      grand_total = v_grand_total,
      amount_received = v_received,
      balance_due = v_balance,
      amount_in_words = nullif(p_payload->>'amountInWords', ''),
      payment_status = v_payment_status,
      transport = p_payload->'transport',
      notes = nullif(p_payload->>'notes', ''),
      terms = v_settings.terms,
      company_snapshot = case when v_status = 'issued' then p_payload->'companySnapshot' else null end,
      eway_status = 'not_required',
      idempotency_key = v_idempotency,
      issued_at = v_issued_at,
      updated_at = now()
    where id = v_invoice_id and company_id = v_profile.company_id and status = 'draft';
    delete from public.invoice_items where invoice_id = v_invoice_id and company_id = v_profile.company_id;
  else
    insert into public.invoices (
      company_id, invoice_number, invoice_date, status, bill_type, linked_sales_id, customer_id, customer_name,
      customer_gstin, customer_phone, customer_email, billing_address, shipping_address,
      billing_state, billing_state_code, billing_pin_code, shipping_state, shipping_state_code,
      shipping_pin_code, place_of_supply, place_of_supply_code, supply_type, payment_type,
      subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total,
      additional_charges, additional_charges_label, round_off, grand_total, amount_received,
      balance_due, amount_in_words, payment_status, transport, notes, terms, company_snapshot,
      eway_status, idempotency_key, issued_at, created_by
    ) values (
      v_profile.company_id, v_invoice_number, coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      v_status, v_bill_type, v_linked_sales_id, v_customer_id, coalesce(v_customer->>'name', ''),
      nullif(v_customer->>'gstin', ''), nullif(v_customer->>'phone', ''), nullif(v_customer->>'email', ''),
      nullif(v_customer->>'billingAddress', ''), coalesce(nullif(v_customer->>'shippingAddress', ''), nullif(v_customer->>'billingAddress', '')),
      coalesce(nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      coalesce(nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      nullif(v_customer->>'billingPin', ''),
      coalesce(nullif(v_customer->>'shippingState', ''), nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      coalesce(nullif(v_customer->>'shippingStateCode', ''), nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      coalesce(nullif(v_customer->>'shippingPin', ''), nullif(v_customer->>'billingPin', '')),
      coalesce(nullif(p_payload->>'placeOfSupply', ''), nullif(v_customer->>'billingState', '')),
      coalesce(nullif(p_payload->>'placeOfSupplyCode', ''), nullif(v_customer->>'billingStateCode', '')),
      coalesce(nullif(p_payload->>'supplyType', ''), 'intra'), v_payment_type,
      coalesce((p_payload->>'subtotal')::numeric, 0), coalesce((p_payload->>'discountTotal')::numeric, 0),
      coalesce((p_payload->>'taxableTotal')::numeric, 0), coalesce((p_payload->>'cgstTotal')::numeric, 0),
      coalesce((p_payload->>'sgstTotal')::numeric, 0), coalesce((p_payload->>'igstTotal')::numeric, 0),
      coalesce((p_payload->>'gstTotal')::numeric, 0), coalesce((p_payload->>'additionalCharges')::numeric, 0),
      coalesce(nullif(p_payload->>'additionalChargesLabel', ''), 'Freight / Other Charges'),
      coalesce((p_payload->>'roundOff')::numeric, 0), v_grand_total, v_received, v_balance,
      nullif(p_payload->>'amountInWords', ''), v_payment_status, p_payload->'transport',
      nullif(p_payload->>'notes', ''), v_settings.terms,
      case when v_status = 'issued' then p_payload->'companySnapshot' else null end,
      'not_required', v_idempotency, v_issued_at, v_profile.id
    ) returning id into v_invoice_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_idx := v_idx + 1;
    v_product_id := nullif(trim(v_item->>'productId'), '')::uuid;
    v_variant_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_base_qty := coalesce((v_item->>'baseQuantity')::numeric, 0);

    insert into public.invoice_items (
      company_id, invoice_id, line_no, product_id, variant_id, description, hsn_code,
      article_number, size, colour, mrp, quantity, unit, unit_factor, base_quantity, rate,
      discount_percent, discount_amount, taxable_amount, gst_rate, cgst_amount, sgst_amount,
      igst_amount, gst_amount, line_total
    ) values (
      v_profile.company_id, v_invoice_id, v_idx, v_product_id, v_variant_id,
      coalesce(v_item->>'description', ''), coalesce(v_item->>'hsnCode', ''),
      coalesce(v_item->>'articleNumber', ''), coalesce(v_item->>'size', ''),
      coalesce(v_item->>'colour', ''), coalesce((v_item->>'mrp')::numeric, 0),
      coalesce((v_item->>'quantity')::numeric, 0), coalesce(nullif(v_item->>'unit', ''), 'pairs'),
      coalesce((v_item->>'unitFactor')::numeric, 1), v_base_qty, coalesce((v_item->>'rate')::numeric, 0),
      coalesce((v_item->>'discountPercent')::numeric, 0), coalesce((v_item->>'discountAmount')::numeric, 0),
      coalesce((v_item->>'taxableAmount')::numeric, 0), coalesce((v_item->>'gstRate')::numeric, 0),
      coalesce((v_item->>'cgstAmount')::numeric, 0), coalesce((v_item->>'sgstAmount')::numeric, 0),
      coalesce((v_item->>'igstAmount')::numeric, 0), coalesce((v_item->>'gstAmount')::numeric, 0),
      coalesce((v_item->>'lineTotal')::numeric, 0)
    ) returning id into v_item_id;

    -- Skip stock deduction if linked to an already-recorded Sales Bill
    if v_status = 'issued' and v_linked_sales_id is null and coalesce(v_settings.track_stock, true) then
      if v_variant_id is not null then
        if coalesce(v_settings.allow_negative_stock, true) then
          update public.product_variants set stock_quantity = stock_quantity - v_base_qty, updated_at = now()
          where id = v_variant_id and company_id = v_profile.company_id returning stock_quantity into v_new_stock;
        else
          update public.product_variants set stock_quantity = stock_quantity - v_base_qty, updated_at = now()
          where id = v_variant_id and company_id = v_profile.company_id and stock_quantity >= v_base_qty returning stock_quantity into v_new_stock;
        end if;
        if not found then
          raise exception 'Insufficient stock for "%". Enable negative stock in Settings or adjust inventory.', coalesce(v_item->>'description', 'item');
        end if;
        insert into public.stock_movements (
          company_id, variant_id, movement_type, quantity, balance_after,
          reference_type, reference_id, invoice_item_id, reference_number, notes, created_by
        ) values (
          v_profile.company_id, v_variant_id, 'sale', -v_base_qty, v_new_stock,
          'invoice', v_invoice_id, v_item_id, v_invoice_number, 'Invoice ' || v_invoice_number, v_profile.id
        );
      elsif v_product_id is not null and v_base_qty > 0 then
        -- Product-wise GST Invoice: validate total available product stock & reserve pending variant allocation without randomly deducting sizes
        select coalesce(sum(stock_quantity), 0) into v_avail_stock
        from public.product_variants where product_id = v_product_id and company_id = v_profile.company_id and active = true;
        select reserved_quantity into v_reserved_stock from public.products where id = v_product_id and company_id = v_profile.company_id for update;
        if not coalesce(v_settings.allow_negative_stock, true) and (v_avail_stock - coalesce(v_reserved_stock, 0)) < v_base_qty then
          raise exception 'Insufficient available product stock for "%". Available: %, Requested: %.',
            coalesce(v_item->>'description', 'item'), greatest(v_avail_stock - coalesce(v_reserved_stock, 0), 0), v_base_qty;
        end if;
        update public.products set reserved_quantity = coalesce(reserved_quantity, 0) + v_base_qty, updated_at = now() where id = v_product_id;
        insert into public.pending_stock_allocations (company_id, invoice_id, invoice_item_id, product_id, quantity)
        values (v_profile.company_id, v_invoice_id, v_item_id, v_product_id, v_base_qty);
      end if;
    end if;
  end loop;

  -- Skip duplicate payment & ledger if linked to an already-recorded Sales Bill
  if v_status = 'issued' and v_linked_sales_id is null then
    if v_received > 0 then
      insert into public.payments (
        company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by
      ) values (
        v_profile.company_id, v_invoice_id, v_customer_id, v_received,
        case when v_payment_type = 'credit' then 'adjustment' else v_payment_type end,
        v_invoice_number, coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
        'invoice', 'Amount received with invoice', v_profile.id
      );
    end if;

    if v_customer_id is not null then
      insert into public.customer_ledger_entries (
        company_id, customer_id, entry_date, entry_type, reference_id, reference_no, description, debit, credit, created_by
      ) values (
        v_profile.company_id, v_customer_id, coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
        'sale', v_invoice_id, v_invoice_number, 'Bill ' || v_invoice_number, v_grand_total, v_received, v_profile.id
      );
    end if;
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    case when v_status = 'issued' then 'invoice.issued' else 'invoice.draft_saved' end,
    'invoice', v_invoice_id,
    jsonb_build_object('invoiceNumber', v_invoice_number, 'billType', v_bill_type, 'linkedSalesId', v_linked_sales_id, 'customer', coalesce(v_customer->>'name', ''), 'grandTotal', v_grand_total, 'itemCount', v_idx)
  );

  return jsonb_build_object('id', v_invoice_id, 'invoiceNumber', v_invoice_number, 'status', v_status, 'duplicate', false);
end $$;

-- 9. Performance indexes for 5,000+ products & 10,000+ bills
create index if not exists invoices_company_bill_type_idx on public.invoices(company_id, bill_type, invoice_date desc);
create index if not exists invoices_linked_sales_idx on public.invoices(linked_sales_id) where linked_sales_id is not null;
create index if not exists stock_movements_company_created_idx on public.stock_movements(company_id, created_at desc);
create index if not exists supplier_ledger_company_sup_idx on public.supplier_ledger_entries(company_id, supplier_id, entry_date);
create index if not exists customer_ledger_company_cust_idx on public.customer_ledger_entries(company_id, customer_id, entry_date);
