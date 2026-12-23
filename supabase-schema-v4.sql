-- ============================================================================
-- Footwear Wholesale GST Billing - V4 Migration (Non-Destructive & Idempotent)
-- Adds: Manual Stock Entry (without supplier/invoice/payment/tax),
-- Stock Entry Sequences & Items, Unified Stock Movement Types,
-- and Atomic RPCs: rpc_save_manual_stock_entry, rpc_reverse_manual_stock_entry
-- ============================================================================

-- 1. Extend stock_movements movement_type check constraint safely
do $$
begin
  alter table public.stock_movements drop constraint if exists stock_movements_movement_type_check;
  alter table public.stock_movements add constraint stock_movements_movement_type_check
    check (movement_type in (
      'opening','manual_stock_entry','purchase','purchase_return','purchase_cancellation',
      'sale','sales_return','sales_cancellation','adjustment','cancellation','return','damaged','reversal'
    ));
exception when others then null;
end $$;

-- 2. Stock Entry Sequences
create table if not exists public.stock_entry_sequences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  financial_year text not null,
  prefix text not null default 'STK',
  next_number integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (company_id, financial_year, prefix)
);

-- 3. Manual Stock Entries
create table if not exists public.stock_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  entry_number text not null,
  entry_date date not null default current_date,
  reason text not null default 'existing_physical' check (reason in ('opening','existing_physical','adjustment','other')),
  remarks text,
  total_pairs numeric(12,3) not null default 0,
  total_value numeric(14,2) not null default 0,
  status text not null default 'recorded' check (status in ('recorded','reversed')),
  idempotency_key text,
  reversed_at timestamptz,
  reversed_by uuid references public.profiles(id) on delete set null,
  reverse_reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists stock_entries_number_key on public.stock_entries(company_id, entry_number);
create unique index if not exists stock_entries_idem_key on public.stock_entries(company_id, idempotency_key) where idempotency_key is not null;
create index if not exists stock_entries_company_date_idx on public.stock_entries(company_id, entry_date desc);

-- 4. Manual Stock Entry Items
create table if not exists public.stock_entry_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  stock_entry_id uuid not null references public.stock_entries(id) on delete cascade,
  line_no integer not null,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  article_number text not null,
  product_name text not null,
  brand text,
  category text,
  colour text not null default '',
  size text not null default '',
  quantity numeric(12,3) not null default 0,
  purchase_rate numeric(12,2) not null default 0,
  sales_rate numeric(12,2) not null default 0,
  mrp numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists stock_entry_items_entry_idx on public.stock_entry_items(stock_entry_id);
create index if not exists stock_entry_items_variant_idx on public.stock_entry_items(variant_id);

-- 5. Row Level Security
alter table public.stock_entry_sequences enable row level security;
alter table public.stock_entries enable row level security;
alter table public.stock_entry_items enable row level security;

drop policy if exists stock_entry_seq_all on public.stock_entry_sequences;
create policy stock_entry_seq_all on public.stock_entry_sequences for all using (company_id = public.app_company_id()) with check (company_id = public.app_company_id());

drop policy if exists stock_entries_all on public.stock_entries;
create policy stock_entries_all on public.stock_entries for all using (company_id = public.app_company_id()) with check (company_id = public.app_company_id());

drop policy if exists stock_entry_items_all on public.stock_entry_items;
create policy stock_entry_items_all on public.stock_entry_items for all using (company_id = public.app_company_id()) with check (company_id = public.app_company_id());

-- 6. Atomic RPC: rpc_save_manual_stock_entry
-- Increments exact variant stock (never replaces), creates missing variants if needed,
-- does NOT touch suppliers, purchases, supplier_ledger, or Cash & Bank.
create or replace function public.rpc_save_manual_stock_entry(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_settings record;
  v_idempotency text := nullif(trim(p_payload->>'idempotencyKey'), '');
  v_existing record;
  v_entry_id uuid;
  v_entry_no text;
  v_fy text;
  v_next_num integer;
  v_entry_date date := coalesce(nullif(p_payload->>'entryDate', '')::date, current_date);
  v_reason text := coalesce(nullif(p_payload->>'reason', ''), 'existing_physical');
  v_remarks text := nullif(trim(p_payload->>'remarks'), '');
  v_update_prices boolean := coalesce((p_payload->>'updateMasterPrices')::boolean, false);
  v_item jsonb;
  v_idx integer := 0;
  v_prod_id uuid;
  v_var_id uuid;
  v_article text;
  v_prod_name text;
  v_colour text;
  v_size text;
  v_qty numeric(12,3);
  v_pur_rate numeric(12,2);
  v_sales_rate numeric(12,2);
  v_mrp numeric(12,2);
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
  v_total_pairs numeric(12,3) := 0;
  v_total_value numeric(14,2) := 0;
  v_mov_type text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active billing profile not found'; end if;
  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  if v_reason not in ('opening','existing_physical','adjustment','other') then
    raise exception 'Invalid stock entry reason';
  end if;
  if v_reason in ('adjustment','other') and (v_remarks is null or length(v_remarks) < 3) then
    raise exception 'Remarks are required for Stock Adjustment or Other reasons';
  end if;

  if v_idempotency is not null then
    select id, entry_number into v_existing
    from public.stock_entries where company_id = v_profile.company_id and idempotency_key = v_idempotency limit 1 for update;
    if found then
      return jsonb_build_object('id', v_existing.id, 'entryNumber', v_existing.entry_number, 'duplicate', true);
    end if;
  end if;

  if jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
    raise exception 'Add at least one product variant to the stock entry';
  end if;

  v_fy := coalesce(v_settings.financial_year, '2026-27');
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
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    v_pur_rate := coalesce((v_item->>'purchaseRate')::numeric, 0);
    v_sales_rate := coalesce((v_item->>'salesRate')::numeric, 0);
    v_mrp := coalesce((v_item->>'mrp')::numeric, 0);

    if v_qty <= 0 then
      raise exception 'Quantity must be greater than zero for "%"', coalesce(nullif(v_prod_name, ''), v_article, 'item');
    end if;

    -- Resolve product if productId is missing
    if v_prod_id is null and v_article <> '' then
      select id into v_prod_id from public.products
      where company_id = v_profile.company_id and lower(article_number) = lower(v_article) limit 1;
    end if;

    -- Resolve or create variant under product without duplicating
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
      nullif(v_item->>'brand', ''), nullif(v_item->>'category', ''), v_colour, v_size,
      v_qty, v_pur_rate, v_sales_rate, v_mrp
    );

    insert into public.stock_movements (
      company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
      reference_type, reference_id, reference_number, notes, created_by
    ) values (
      v_profile.company_id, v_var_id, v_mov_type, v_qty, v_prev_stock, v_new_stock,
      'stock_entry', v_entry_id, v_entry_no,
      'Manual Stock Entry (' || v_reason || ')' || coalesce(': ' || v_remarks, ''),
      v_profile.id
    );

    v_total_pairs := v_total_pairs + v_qty;
    v_total_value := v_total_value + round(v_qty * v_pur_rate, 2);
  end loop;

  update public.stock_entries
  set total_pairs = v_total_pairs, total_value = v_total_value, updated_at = now()
  where id = v_entry_id;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'inventory.manual_stock_entry', 'stock_entry', v_entry_id,
    jsonb_build_object('entryNumber', v_entry_no, 'reason', v_reason, 'totalPairs', v_total_pairs, 'totalValue', v_total_value)
  );

  return jsonb_build_object('id', v_entry_id, 'entryNumber', v_entry_no, 'totalPairs', v_total_pairs, 'duplicate', false);
end $$;

-- 7. Atomic RPC: rpc_reverse_manual_stock_entry
-- Reverses a manual stock entry cleanly without deleting history and prevents negative stock.
create or replace function public.rpc_reverse_manual_stock_entry(p_entry_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_entry record;
  v_item record;
  v_prev_stock numeric(12,3);
  v_new_stock numeric(12,3);
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, role, active into v_profile from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Reversal reason is required'; end if;

  select * into v_entry from public.stock_entries
  where id = p_entry_id and company_id = v_profile.company_id limit 1 for update;
  if not found then raise exception 'Stock entry not found'; end if;
  if v_entry.status = 'reversed' then
    return jsonb_build_object('id', v_entry.id, 'alreadyReversed', true);
  end if;

  for v_item in
    select variant_id, quantity, product_name, size, colour
    from public.stock_entry_items where stock_entry_id = v_entry.id and variant_id is not null
  loop
    select stock_quantity into v_prev_stock from public.product_variants
    where id = v_item.variant_id and company_id = v_profile.company_id for update;
    if found then
      v_new_stock := v_prev_stock - v_item.quantity;
      if v_new_stock < 0 then
        raise exception 'Cannot reverse "%": insufficient stock (available %, needed %)',
          v_item.product_name || ' ' || v_item.colour || ' ' || v_item.size, v_prev_stock, v_item.quantity;
      end if;
      update public.product_variants set stock_quantity = v_new_stock, updated_at = now() where id = v_item.variant_id;
      insert into public.stock_movements (
        company_id, variant_id, movement_type, quantity, previous_stock, balance_after,
        reference_type, reference_id, reference_number, notes, created_by
      ) values (
        v_profile.company_id, v_item.variant_id, 'reversal', -v_item.quantity, v_prev_stock, v_new_stock,
        'stock_entry_reversal', v_entry.id, v_entry.entry_number, 'Reversed ' || v_entry.entry_number || ': ' || trim(p_reason), v_profile.id
      );
    end if;
  end loop;

  update public.stock_entries
  set status = 'reversed', reversed_at = now(), reversed_by = v_profile.id, reverse_reason = trim(p_reason), updated_at = now()
  where id = v_entry.id;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (v_profile.company_id, v_profile.id, v_profile.full_name, 'inventory.manual_stock_reversed', 'stock_entry', v_entry.id,
    jsonb_build_object('entryNumber', v_entry.entry_number, 'reason', trim(p_reason)));

  return jsonb_build_object('id', v_entry.id, 'alreadyReversed', false);
end $$;
