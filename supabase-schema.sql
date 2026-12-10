-- ============================================================================
-- Footwear Wholesale GST Billing Software - Complete Supabase SQL Schema
-- Safe & Idempotent: Can be executed in Supabase SQL Editor without deleting
-- existing business data.
-- ============================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ----------------------------------------------------------------------------
-- Shared trigger function for updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ----------------------------------------------------------------------------
-- 1. companies
-- ----------------------------------------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_demo boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. company_settings
-- ----------------------------------------------------------------------------
create table if not exists public.company_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  logo_url text,
  signature_url text,
  address_line1 text,
  address_line2 text,
  city text,
  state text not null default 'Tamil Nadu',
  state_code text not null default '33',
  pin_code text,
  gstin text,
  pan text,
  phone text,
  email text,
  bank_name text,
  bank_account_no text,
  ifsc_code text,
  branch_name text,
  invoice_prefix text not null default 'INV',
  invoice_start_number integer not null default 1 check (invoice_start_number >= 1),
  financial_year text not null default '2026-27',
  terms text default 'Goods once sold will not be taken back. Subject to local jurisdiction.',
  print_preferences jsonb not null default '{"paper_size":"A4","show_logo":true,"show_bank":true,"show_signature":true,"show_terms":true,"show_transport":true,"copies":1,"eway_mode_demo":true}'::jsonb,
  units jsonb not null default '{"pairs":"pairs","box":"box","carton":"carton","box_factor":12,"carton_factor":120}'::jsonb,
  track_stock boolean not null default true,
  allow_negative_stock boolean not null default true,
  low_stock_threshold numeric(12,3) not null default 6,
  eway_mode text not null default 'demo',
  invoice_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. profiles (linked to auth.users, role + company isolation)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null,
  full_name text not null,
  role text not null default 'staff' check (role in ('admin','staff')),
  active boolean not null default true,
  password_hash text,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists profiles_email_key on public.profiles (lower(email));
create index if not exists profiles_company_idx on public.profiles(company_id);

-- ----------------------------------------------------------------------------
-- 4. customers & 5. customer_addresses
-- ----------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  gstin text,
  phone text,
  email text,
  billing_address text,
  shipping_address text,
  state text,
  state_code text,
  pin_code text,
  opening_balance numeric(14,2) not null default 0,
  credit_limit numeric(14,2),
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customers_company_idx on public.customers(company_id);
create index if not exists customers_name_idx on public.customers(company_id, lower(name));
create index if not exists customers_name_trgm_idx on public.customers using gin (name gin_trgm_ops);
create index if not exists customers_phone_trgm_idx on public.customers using gin (coalesce(phone, '') gin_trgm_ops);
create index if not exists customers_gstin_trgm_idx on public.customers using gin (coalesce(gstin, '') gin_trgm_ops);
create unique index if not exists customers_company_gstin_key on public.customers(company_id, upper(gstin)) where gstin is not null and gstin <> '';

create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  label text,
  address text,
  state text,
  state_code text,
  pin_code text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_addresses_customer_idx on public.customer_addresses(customer_id);
create index if not exists customer_addresses_company_idx on public.customer_addresses(company_id);

-- ----------------------------------------------------------------------------
-- 6. products & 7. product_variants
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  article_number text not null,
  brand text,
  category text,
  size_range text,
  colour text,
  hsn_code text not null default '6403',
  mrp numeric(12,2) not null default 0,
  wholesale_rate numeric(12,2) not null default 0,
  gst_rate numeric(6,2) not null default 5,
  unit text not null default 'pairs',
  opening_stock numeric(12,3) not null default 0,
  opening_rate numeric(12,2),
  low_stock_level numeric(12,3),
  notes text,
  is_demo boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists products_company_article_key on public.products(company_id, lower(article_number));
create index if not exists products_company_idx on public.products(company_id);
create index if not exists products_name_idx on public.products(company_id, lower(name));
create index if not exists products_name_trgm_idx on public.products using gin (name gin_trgm_ops);
create index if not exists products_article_trgm_idx on public.products using gin (article_number gin_trgm_ops);
create index if not exists products_brand_trgm_idx on public.products using gin (coalesce(brand, '') gin_trgm_ops);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null default '',
  colour text not null default '',
  sku text,
  mrp numeric(12,2),
  wholesale_rate numeric(12,2),
  gst_rate numeric(6,2),
  opening_stock numeric(12,3) not null default 0,
  stock_quantity numeric(12,3) not null default 0,
  low_stock_level numeric(12,3),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists product_variants_unique_key on public.product_variants(product_id, lower(size), lower(colour));
create unique index if not exists product_variants_sku_key on public.product_variants(company_id, lower(sku)) where sku is not null and sku <> '';
create index if not exists product_variants_product_idx on public.product_variants(product_id);
create index if not exists product_variants_company_idx on public.product_variants(company_id);

-- ----------------------------------------------------------------------------
-- 8. hsn_tax_rates
-- ----------------------------------------------------------------------------
create table if not exists public.hsn_tax_rates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  hsn_code text not null,
  chapter text,
  description text,
  gst_rate numeric(6,2) not null,
  effective_from date not null default current_date,
  effective_to date,
  value_from numeric(14,2),
  value_to numeric(14,2),
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hsn_unique_key on public.hsn_tax_rates(company_id, hsn_code, effective_from, coalesce(value_from, 0));
create index if not exists hsn_company_idx on public.hsn_tax_rates(company_id);

-- ----------------------------------------------------------------------------
-- 9. transporters & 10. vehicles
-- ----------------------------------------------------------------------------
create table if not exists public.transporters (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  transporter_id text,
  gstin text,
  phone text,
  address text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists transporters_company_idx on public.transporters(company_id, lower(name));

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  transporter_id uuid references public.transporters(id) on delete cascade,
  vehicle_number text not null,
  vehicle_type text default 'Regular',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists vehicles_unique_key on public.vehicles(company_id, lower(vehicle_number));
create index if not exists vehicles_transporter_idx on public.vehicles(transporter_id);

-- ----------------------------------------------------------------------------
-- 11. invoice_sequences
-- ----------------------------------------------------------------------------
create table if not exists public.invoice_sequences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  financial_year text not null,
  prefix text not null,
  next_number integer not null default 1 check (next_number >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, financial_year, prefix)
);

-- ----------------------------------------------------------------------------
-- 12. invoices & 13. invoice_items & 14. invoice_drafts
-- ----------------------------------------------------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_number text,
  invoice_date date not null default current_date,
  status text not null default 'draft' check (status in ('draft','issued','cancelled')),
  document_type text not null default 'tax_invoice',
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null default '',
  customer_gstin text,
  customer_phone text,
  customer_email text,
  billing_address text,
  shipping_address text,
  billing_state text,
  billing_state_code text,
  billing_pin_code text,
  shipping_state text,
  shipping_state_code text,
  shipping_pin_code text,
  place_of_supply text,
  place_of_supply_code text,
  supply_type text not null default 'intra' check (supply_type in ('intra','inter')),
  payment_type text not null default 'cash',
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  taxable_total numeric(14,2) not null default 0,
  cgst_total numeric(14,2) not null default 0,
  sgst_total numeric(14,2) not null default 0,
  igst_total numeric(14,2) not null default 0,
  gst_total numeric(14,2) not null default 0,
  additional_charges numeric(14,2) not null default 0,
  additional_charges_label text default 'Freight / Other Charges',
  round_off numeric(14,2) not null default 0,
  grand_total numeric(14,2) not null default 0,
  amount_received numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0,
  amount_in_words text,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid','credit')),
  transport jsonb,
  notes text,
  terms text,
  company_snapshot jsonb,
  eway_status text not null default 'not_required' check (eway_status in ('not_required','transport_pending','ready_to_generate','generating','demo_generated','failed','demo_cancelled')),
  idempotency_key text,
  issued_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancel_reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists invoices_number_key on public.invoices(company_id, invoice_number) where invoice_number is not null;
create unique index if not exists invoices_idempotency_key on public.invoices(company_id, idempotency_key) where idempotency_key is not null;
create index if not exists invoices_company_date_idx on public.invoices(company_id, invoice_date desc);
create index if not exists invoices_customer_idx on public.invoices(company_id, customer_id);
create index if not exists invoices_status_idx on public.invoices(company_id, status);
create index if not exists invoices_eway_idx on public.invoices(company_id, eway_status);
create index if not exists invoices_number_trgm_idx on public.invoices using gin (coalesce(invoice_number, '') gin_trgm_ops);
create index if not exists invoices_customer_name_trgm_idx on public.invoices using gin (customer_name gin_trgm_ops);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  line_no integer not null,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  description text not null,
  hsn_code text,
  article_number text,
  size text,
  colour text,
  mrp numeric(12,2) not null default 0,
  quantity numeric(12,3) not null default 0,
  unit text not null default 'pairs',
  unit_factor numeric(12,3) not null default 1,
  base_quantity numeric(12,3) not null default 0,
  rate numeric(12,2) not null default 0,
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
create index if not exists invoice_items_invoice_idx on public.invoice_items(invoice_id);
create index if not exists invoice_items_company_idx on public.invoice_items(company_id);
create index if not exists invoice_items_variant_idx on public.invoice_items(variant_id);

create table if not exists public.invoice_drafts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text,
  customer_id uuid references public.customers(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists invoice_drafts_company_idx on public.invoice_drafts(company_id, updated_at desc);

-- ----------------------------------------------------------------------------
-- 15. eway_bills (Demo Mode)
-- ----------------------------------------------------------------------------
create table if not exists public.eway_bills (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid not null unique references public.invoices(id) on delete cascade,
  demo_reference text not null unique,
  status text not null default 'demo_generated' check (status in ('pending','generating','demo_generated','failed','demo_cancelled')),
  provider text not null default 'demo',
  transport_mode text,
  transporter_name text,
  transporter_id text,
  transporter_gstin text,
  vehicle_number text,
  vehicle_type text,
  distance_km numeric(10,2),
  lr_number text,
  transport_document_no text,
  transport_document_date date,
  dispatch_location text,
  delivery_location text,
  origin_pin_code text,
  destination_pin_code text,
  transport jsonb,
  part_a jsonb,
  part_b jsonb,
  qr_payload text,
  provider_response jsonb,
  generated_at timestamptz,
  generated_by uuid references public.profiles(id) on delete set null,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists eway_company_idx on public.eway_bills(company_id);
create index if not exists eway_status_idx on public.eway_bills(company_id, status);

-- ----------------------------------------------------------------------------
-- 16. stock_movements
-- ----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  movement_type text not null check (movement_type in ('opening','purchase','sale','adjustment','cancellation','return')),
  quantity numeric(12,3) not null,
  balance_after numeric(12,3),
  reference_type text,
  reference_id uuid,
  invoice_item_id uuid references public.invoice_items(id) on delete set null,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_variant_idx on public.stock_movements(company_id, variant_id, created_at desc);
create unique index if not exists stock_movements_invoice_item_once on public.stock_movements(invoice_item_id, movement_type) where invoice_item_id is not null and movement_type in ('sale','cancellation');

-- ----------------------------------------------------------------------------
-- 17. payments
-- ----------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','upi','bank','card','cheque','adjustment')),
  reference text,
  paid_at date not null default current_date,
  source text not null default 'manual',
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists payments_company_date_idx on public.payments(company_id, paid_at desc);
create index if not exists payments_invoice_idx on public.payments(invoice_id);
create index if not exists payments_customer_idx on public.payments(customer_id);

-- ----------------------------------------------------------------------------
-- 18. expenses
-- ----------------------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  expense_date date not null default current_date,
  category text not null default 'General',
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'cash',
  reference text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists expenses_company_date_idx on public.expenses(company_id, expense_date desc);

-- ----------------------------------------------------------------------------
-- 19. audit_logs
-- ----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text,
  action text not null,
  entity_type text,
  entity_id uuid,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_company_date_idx on public.audit_logs(company_id, created_at desc);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'companies','company_settings','profiles','customers','customer_addresses',
    'products','product_variants','hsn_tax_rates','transporters','vehicles',
    'invoice_sequences','invoices','invoice_drafts','eway_bills'
  ]
  loop
    execute format('drop trigger if exists set_%1$s_updated_at on public.%1$I', t);
    execute format('create trigger set_%1$s_updated_at before update on public.%1$I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- RLS Helper Functions
-- ----------------------------------------------------------------------------
create or replace function public.app_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where id = auth.uid() and active = true limit 1
$$;

create or replace function public.app_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active = true limit 1
$$;

-- Safe public login branding (no sensitive fields, no direct anon table access)
create or replace function public.get_login_branding()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select jsonb_build_object(
        'companyName', case when nullif(trim(c.name), '') is null or c.name = 'Not configured' then 'Footwear Billing Software' else c.name end,
        'logoUrl', cs.logo_url,
        'city', cs.city,
        'state', cs.state,
        'hasAccounts', exists(select 1 from public.profiles p)
      )
      from public.companies c
      left join public.company_settings cs on cs.company_id = c.id
      where c.active = true
      order by c.created_at asc
      limit 1
    ),
    jsonb_build_object(
      'companyName', 'Footwear Billing Software',
      'logoUrl', null,
      'city', null,
      'state', null,
      'hasAccounts', exists(select 1 from public.profiles p)
    )
  )
$$;

-- Safe first-admin / default-company provisioning for authenticated Supabase users
-- who do not yet have a profile row (only when no other company profiles exist).
create or replace function public.rpc_ensure_user_profile()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_full_name text;
  v_company_id uuid;
  v_profile_count integer;
begin
  if v_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if exists (select 1 from public.profiles where id = v_user_id) then
    return jsonb_build_object('ok', true, 'created', false);
  end if;

  select count(*)::int into v_profile_count from public.profiles;
  if v_profile_count > 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_profile');
  end if;

  select email, coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), split_part(email, '@', 1), 'Administrator')
  into v_email, v_full_name
  from auth.users
  where id = v_user_id;

  if v_email is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_user_missing');
  end if;

  select id into v_company_id from public.companies where active = true order by created_at asc limit 1;

  if v_company_id is null then
    v_company_id := gen_random_uuid();
    insert into public.companies (id, name, is_demo)
    values (v_company_id, 'Not configured', false);

    insert into public.company_settings (
      company_id, state, state_code, invoice_prefix, invoice_start_number, financial_year
    ) values (
      v_company_id, 'Tamil Nadu', '33', 'INV', 1, '2026-27'
    ) on conflict (company_id) do nothing;

    insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
    values (v_company_id, '2026-27', 'INV', 1)
    on conflict (company_id, financial_year, prefix) do nothing;

    perform public.seed_company_defaults(v_company_id);
  end if;

  insert into public.profiles (id, company_id, email, full_name, role, active)
  values (v_user_id, v_company_id, lower(v_email), v_full_name, 'admin', true)
  on conflict (id) do nothing;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (v_company_id, v_user_id, v_full_name, 'company.auto_initialized', 'company', v_company_id, jsonb_build_object('email', lower(v_email)));

  return jsonb_build_object('ok', true, 'created', true, 'companyId', v_company_id);
end $$;

-- ----------------------------------------------------------------------------
-- Enable Row Level Security on ALL 19 business tables
-- ----------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.company_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.hsn_tax_rates enable row level security;
alter table public.transporters enable row level security;
alter table public.vehicles enable row level security;
alter table public.invoice_sequences enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.invoice_drafts enable row level security;
alter table public.eway_bills enable row level security;
alter table public.stock_movements enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.audit_logs enable row level security;

-- companies
drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select
  using (id = public.app_company_id());

drop policy if exists companies_update_admin on public.companies;
create policy companies_update_admin on public.companies for update
  using (id = public.app_company_id() and public.app_role() = 'admin')
  with check (id = public.app_company_id() and public.app_role() = 'admin');

-- company_settings
drop policy if exists settings_select on public.company_settings;
create policy settings_select on public.company_settings for select
  using (company_id = public.app_company_id());

drop policy if exists settings_update_admin on public.company_settings;
create policy settings_update_admin on public.company_settings for update
  using (company_id = public.app_company_id() and public.app_role() = 'admin')
  with check (company_id = public.app_company_id() and public.app_role() = 'admin');

-- profiles
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or (company_id = public.app_company_id() and public.app_role() = 'admin'));

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles for update
  using (company_id = public.app_company_id() and public.app_role() = 'admin')
  with check (company_id = public.app_company_id() and public.app_role() = 'admin');

drop policy if exists profiles_update_self_login on public.profiles;
create policy profiles_update_self_login on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists profiles_insert_admin on public.profiles;
create policy profiles_insert_admin on public.profiles for insert
  with check (company_id = public.app_company_id() and public.app_role() = 'admin');

-- Generic company isolation for all operational tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'customers','customer_addresses','products','product_variants','hsn_tax_rates',
    'transporters','vehicles','invoice_sequences','invoices','invoice_items',
    'invoice_drafts','eway_bills','stock_movements','payments','expenses'
  ]
  loop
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

-- audit_logs
drop policy if exists audit_admin_select on public.audit_logs;
create policy audit_admin_select on public.audit_logs for select
  using (company_id = public.app_company_id() and public.app_role() = 'admin');

drop policy if exists audit_company_insert on public.audit_logs;
create policy audit_company_insert on public.audit_logs for insert
  with check (company_id = public.app_company_id());

-- Strict Schema Grants (no anon table access!)
revoke all on all tables in schema public from anon;
grant usage on schema public to anon, authenticated;
grant execute on function public.get_login_branding() to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- ----------------------------------------------------------------------------
-- Supabase Storage: company-assets bucket & RLS policies
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
    values ('company-assets', 'company-assets', true)
    on conflict (id) do update set public = true;
  end if;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists company_assets_read on storage.objects;
    create policy company_assets_read on storage.objects for select
      using (bucket_id = 'company-assets');

    drop policy if exists company_assets_admin_insert on storage.objects;
    create policy company_assets_admin_insert on storage.objects for insert to authenticated
      with check (
        bucket_id = 'company-assets'
        and public.app_role() = 'admin'
        and (storage.foldername(name))[1] = public.app_company_id()::text
      );

    drop policy if exists company_assets_admin_update on storage.objects;
    create policy company_assets_admin_update on storage.objects for update to authenticated
      using (
        bucket_id = 'company-assets'
        and public.app_role() = 'admin'
        and (storage.foldername(name))[1] = public.app_company_id()::text
      );

    drop policy if exists company_assets_admin_delete on storage.objects;
    create policy company_assets_admin_delete on storage.objects for delete to authenticated
      using (
        bucket_id = 'company-assets'
        and public.app_role() = 'admin'
        and (storage.foldername(name))[1] = public.app_company_id()::text
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- Seed helpers (idempotent)
-- ----------------------------------------------------------------------------
create or replace function public.seed_company_defaults(p_company_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.hsn_tax_rates where company_id = p_company_id) then
    return;
  end if;

  insert into public.hsn_tax_rates
    (company_id, hsn_code, chapter, description, gst_rate, effective_from, value_from, value_to, notes)
  values
    (p_company_id,'6401','64','Waterproof footwear with outer soles and uppers of rubber or plastics',5,current_date,0,1000,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6401','64','Waterproof footwear with outer soles and uppers of rubber or plastics',18,current_date,1000.01,null,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6402','64','Other footwear with outer soles and uppers of rubber or plastics',5,current_date,0,1000,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6402','64','Other footwear with outer soles and uppers of rubber or plastics',18,current_date,1000.01,null,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6403','64','Footwear with outer soles of rubber/plastics and uppers of leather',5,current_date,0,1000,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6403','64','Footwear with outer soles of rubber/plastics and uppers of leather',18,current_date,1000.01,null,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6404','64','Footwear with outer soles of rubber/plastics and uppers of textile materials',5,current_date,0,1000,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6404','64','Footwear with outer soles of rubber/plastics and uppers of textile materials',18,current_date,1000.01,null,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6405','64','Other footwear',5,current_date,0,1000,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6405','64','Other footwear',18,current_date,1000.01,null,'Illustrative rate. Verify current GST notification.'),
    (p_company_id,'6406','64','Parts of footwear (including uppers, insoles, etc.)',18,current_date,null,null,'Illustrative rate. Verify current GST notification.')
  on conflict do nothing;
end $$;

create or replace function public.seed_company_demo(p_company_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_product uuid;
  v_variant uuid;
  v_qty numeric := 24;
  r record;
begin
  if exists (select 1 from public.products where company_id = p_company_id and is_demo = true) then
    return;
  end if;

  for r in
    select * from (values
      ('NJ 552','Ladies Chappal','NJ','Ladies Footwear','6-10','Black','6402',499.00,420.00,5.00,'pairs'),
      ('KFL92','General Footwear','KFL','General Footwear','6-10','Brown','6402',459.00,395.00,5.00,'pairs'),
      ('KFLS1','Ladies Chappal','KFL','Ladies Footwear','5-9','Maroon','6402',445.00,380.00,5.00,'pairs'),
      ('PP02','Ladies Sandal','PP','Ladies Footwear','5-9','Tan','6402',439.00,375.00,5.00,'pairs')
    ) as t(article, name, brand, category, size_range, colour, hsn, mrp, rate, gst, unit)
  loop
    insert into public.products
      (company_id, name, article_number, brand, category, size_range, colour, hsn_code, mrp, wholesale_rate, gst_rate, unit, opening_stock, is_demo)
    values
      (p_company_id, r.name, r.article, r.brand, r.category, r.size_range, r.colour, r.hsn, r.mrp, r.rate, r.gst, r.unit, 0, true)
    on conflict (company_id, lower(article_number)) do nothing
    returning id into v_product;

    if v_product is null then
      continue;
    end if;

    for v_qty in select unnest(array[6,7,8,9,10]::numeric[]) loop
      insert into public.product_variants
        (company_id, product_id, size, colour, sku, opening_stock, stock_quantity, low_stock_level, active)
      values
        (p_company_id, v_product, v_qty::text, r.colour, r.article || '-' || v_qty::text, 24, 24, 6, true)
      on conflict (product_id, lower(size), lower(colour)) do nothing
      returning id into v_variant;

      if v_variant is not null then
        insert into public.stock_movements
          (company_id, variant_id, movement_type, quantity, balance_after, reference_type, notes)
        values
          (p_company_id, v_variant, 'opening', 24, 24, 'opening', 'Demo opening stock');
      end if;
    end loop;
  end loop;

  insert into public.customers
    (company_id, name, gstin, phone, billing_address, shipping_address, state, state_code, pin_code)
  select p_company_id, x.name, x.gstin, x.phone, x.addr, x.addr, 'Tamil Nadu', '33', x.pin
  from (values
    ('Sri Balaji Footwear','33AAACS1234F1Z5','9876543210','12, Big Bazaar Street, Tiruchirappalli, Tamil Nadu','620008'),
    ('New Shoe Mart','33AABCN5678K1Z2','9840012345','45, Gandhi Road, Madurai, Tamil Nadu','625001'),
    ('Anitha Traders',null,'9789012345','8, Bazaar Street, Salem, Tamil Nadu','636001')
  ) as x(name, gstin, phone, addr, pin)
  where not exists (select 1 from public.customers c where c.company_id = p_company_id and c.name = x.name);

  insert into public.transporters (company_id, name, transporter_id, gstin, phone, address)
  select p_company_id, x.name, x.tid, x.gstin, x.phone, x.addr
  from (values
    ('Sri Vari Logistics','TRN-DEMO-001','33AAATS9012L1Z8','9443311223','Trichy Bypass Road, Tiruchirappalli'),
    ('KPN Transport','TRN-DEMO-002',null,'9445566778','Madurai Main Road, Madurai')
  ) as x(name, tid, gstin, phone, addr)
  where not exists (select 1 from public.transporters t where t.company_id = p_company_id and t.name = x.name);

  insert into public.vehicles (company_id, transporter_id, vehicle_number, vehicle_type)
  select p_company_id, t.id, v.vehicle, v.vtype
  from public.transporters t
  cross join (values ('TN45AB1234','Truck'),('TN59CD5678','Mini Truck')) as v(vehicle, vtype)
  where t.company_id = p_company_id and t.name = 'Sri Vari Logistics'
  on conflict do nothing;
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 1: rpc_save_invoice
-- Atomically saves draft or issues invoice, generates sequence number,
-- deducts stock (once per invoice item), records initial payment, & audits.
-- ----------------------------------------------------------------------------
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
  v_existing record;
  v_invoice_id uuid;
  v_invoice_number text := null;
  v_issued_at timestamptz := null;
  v_next_num integer;
  v_fy text;
  v_prefix text;
  v_eway_status text := 'not_required';
  v_eway_plan text := coalesce(p_payload->>'ewayPlan', 'none');
  v_item jsonb;
  v_item_id uuid;
  v_idx integer := 0;
  v_variant_id uuid;
  v_base_qty numeric(12,3);
  v_new_stock numeric(12,3);
  v_grand_total numeric(14,2) := coalesce((p_payload->>'grandTotal')::numeric, 0);
  v_received numeric(14,2) := coalesce((p_payload->>'amountReceived')::numeric, 0);
  v_balance numeric(14,2) := coalesce((p_payload->>'balanceDue')::numeric, 0);
  v_payment_type text := coalesce(nullif(p_payload->>'paymentType', ''), 'cash');
  v_payment_status text := coalesce(nullif(p_payload->>'paymentStatus', ''), 'unpaid');
  v_customer jsonb := coalesce(p_payload->'customer', '{}'::jsonb);
  v_customer_id uuid := nullif(trim(v_customer->>'id'), '')::uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select id, company_id, full_name, role, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then
    raise exception 'Active billing profile not found';
  end if;

  select * into v_company from public.companies where id = v_profile.company_id and active = true limit 1;
  if not found then
    raise exception 'Company is inactive';
  end if;

  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  if v_status not in ('draft', 'issued') then
    raise exception 'Invalid invoice status';
  end if;

  if v_idempotency is not null then
    select id, status, invoice_number into v_existing
    from public.invoices
    where company_id = v_profile.company_id and idempotency_key = v_idempotency
    limit 1 for update;
    if found and v_existing.status = 'issued' then
      return jsonb_build_object(
        'id', v_existing.id,
        'invoiceNumber', v_existing.invoice_number,
        'status', 'issued',
        'duplicate', true
      );
    end if;
  end if;

  if v_existing.id is null and v_req_id is not null then
    select id, status, invoice_number into v_existing
    from public.invoices
    where id = v_req_id and company_id = v_profile.company_id
    limit 1 for update;
    if not found then
      raise exception 'Invoice not found';
    end if;
    if v_existing.status = 'issued' then
      return jsonb_build_object(
        'id', v_existing.id,
        'invoiceNumber', v_existing.invoice_number,
        'status', 'issued',
        'duplicate', true
      );
    end if;
    if v_existing.status = 'cancelled' then
      raise exception 'Cancelled invoices cannot be edited';
    end if;
  end if;

  if v_status = 'issued' then
    v_fy := coalesce(v_settings.financial_year, '2026-27');
    v_prefix := coalesce(v_settings.invoice_prefix, 'INV');

    insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
    values (v_profile.company_id, v_fy, v_prefix, coalesce(v_settings.invoice_start_number, 1))
    on conflict (company_id, financial_year, prefix) do nothing;

    select next_number into v_next_num
    from public.invoice_sequences
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix
    for update;

    update public.invoice_sequences
    set next_number = v_next_num + 1, updated_at = now()
    where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix;

    v_invoice_number := regexp_replace(v_prefix, '[/\\]+$', '') || '/' || v_fy || '/' || lpad(v_next_num::text, 4, '0');
    v_issued_at := now();

    if v_eway_plan = 'later' then
      v_eway_status := 'transport_pending';
    elsif v_eway_plan = 'now' then
      v_eway_status := 'ready_to_generate';
    else
      v_eway_status := 'not_required';
    end if;
  end if;

  if v_existing.id is not null then
    v_invoice_id := v_existing.id;
    update public.invoices set
      invoice_number = v_invoice_number,
      invoice_date = coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      status = v_status,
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
      eway_status = v_eway_status,
      idempotency_key = v_idempotency,
      issued_at = v_issued_at,
      updated_at = now()
    where id = v_invoice_id and company_id = v_profile.company_id and status = 'draft';

    delete from public.invoice_items where invoice_id = v_invoice_id and company_id = v_profile.company_id;
  else
    insert into public.invoices (
      company_id, invoice_number, invoice_date, status, customer_id, customer_name,
      customer_gstin, customer_phone, customer_email, billing_address, shipping_address,
      billing_state, billing_state_code, billing_pin_code, shipping_state, shipping_state_code,
      shipping_pin_code, place_of_supply, place_of_supply_code, supply_type, payment_type,
      subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total,
      additional_charges, additional_charges_label, round_off, grand_total, amount_received,
      balance_due, amount_in_words, payment_status, transport, notes, terms, company_snapshot,
      eway_status, idempotency_key, issued_at, created_by
    ) values (
      v_profile.company_id,
      v_invoice_number,
      coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      v_status,
      v_customer_id,
      coalesce(v_customer->>'name', ''),
      nullif(v_customer->>'gstin', ''),
      nullif(v_customer->>'phone', ''),
      nullif(v_customer->>'email', ''),
      nullif(v_customer->>'billingAddress', ''),
      coalesce(nullif(v_customer->>'shippingAddress', ''), nullif(v_customer->>'billingAddress', '')),
      coalesce(nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      coalesce(nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      nullif(v_customer->>'billingPin', ''),
      coalesce(nullif(v_customer->>'shippingState', ''), nullif(v_customer->>'billingState', ''), nullif(p_payload->>'placeOfSupply', '')),
      coalesce(nullif(v_customer->>'shippingStateCode', ''), nullif(v_customer->>'billingStateCode', ''), nullif(p_payload->>'placeOfSupplyCode', '')),
      coalesce(nullif(v_customer->>'shippingPin', ''), nullif(v_customer->>'billingPin', '')),
      coalesce(nullif(p_payload->>'placeOfSupply', ''), nullif(v_customer->>'billingState', '')),
      coalesce(nullif(p_payload->>'placeOfSupplyCode', ''), nullif(v_customer->>'billingStateCode', '')),
      coalesce(nullif(p_payload->>'supplyType', ''), 'intra'),
      v_payment_type,
      coalesce((p_payload->>'subtotal')::numeric, 0),
      coalesce((p_payload->>'discountTotal')::numeric, 0),
      coalesce((p_payload->>'taxableTotal')::numeric, 0),
      coalesce((p_payload->>'cgstTotal')::numeric, 0),
      coalesce((p_payload->>'sgstTotal')::numeric, 0),
      coalesce((p_payload->>'igstTotal')::numeric, 0),
      coalesce((p_payload->>'gstTotal')::numeric, 0),
      coalesce((p_payload->>'additionalCharges')::numeric, 0),
      coalesce(nullif(p_payload->>'additionalChargesLabel', ''), 'Freight / Other Charges'),
      coalesce((p_payload->>'roundOff')::numeric, 0),
      v_grand_total,
      v_received,
      v_balance,
      nullif(p_payload->>'amountInWords', ''),
      v_payment_status,
      p_payload->'transport',
      nullif(p_payload->>'notes', ''),
      v_settings.terms,
      case when v_status = 'issued' then p_payload->'companySnapshot' else null end,
      v_eway_status,
      v_idempotency,
      v_issued_at,
      v_profile.id
    ) returning id into v_invoice_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_idx := v_idx + 1;
    v_variant_id := nullif(trim(v_item->>'variantId'), '')::uuid;
    v_base_qty := coalesce((v_item->>'baseQuantity')::numeric, 0);

    insert into public.invoice_items (
      company_id, invoice_id, line_no, product_id, variant_id, description, hsn_code,
      article_number, size, colour, mrp, quantity, unit, unit_factor, base_quantity, rate,
      discount_percent, discount_amount, taxable_amount, gst_rate, cgst_amount, sgst_amount,
      igst_amount, gst_amount, line_total
    ) values (
      v_profile.company_id,
      v_invoice_id,
      v_idx,
      nullif(trim(v_item->>'productId'), '')::uuid,
      v_variant_id,
      coalesce(v_item->>'description', ''),
      coalesce(v_item->>'hsnCode', ''),
      coalesce(v_item->>'articleNumber', ''),
      coalesce(v_item->>'size', ''),
      coalesce(v_item->>'colour', ''),
      coalesce((v_item->>'mrp')::numeric, 0),
      coalesce((v_item->>'quantity')::numeric, 0),
      coalesce(nullif(v_item->>'unit', ''), 'pairs'),
      coalesce((v_item->>'unitFactor')::numeric, 1),
      v_base_qty,
      coalesce((v_item->>'rate')::numeric, 0),
      coalesce((v_item->>'discountPercent')::numeric, 0),
      coalesce((v_item->>'discountAmount')::numeric, 0),
      coalesce((v_item->>'taxableAmount')::numeric, 0),
      coalesce((v_item->>'gstRate')::numeric, 0),
      coalesce((v_item->>'cgstAmount')::numeric, 0),
      coalesce((v_item->>'sgstAmount')::numeric, 0),
      coalesce((v_item->>'igstAmount')::numeric, 0),
      coalesce((v_item->>'gstAmount')::numeric, 0),
      coalesce((v_item->>'lineTotal')::numeric, 0)
    ) returning id into v_item_id;

    if v_status = 'issued' and coalesce(v_settings.track_stock, true) and v_variant_id is not null then
      if coalesce(v_settings.allow_negative_stock, true) then
        update public.product_variants
        set stock_quantity = stock_quantity - v_base_qty, updated_at = now()
        where id = v_variant_id and company_id = v_profile.company_id
        returning stock_quantity into v_new_stock;
      else
        update public.product_variants
        set stock_quantity = stock_quantity - v_base_qty, updated_at = now()
        where id = v_variant_id and company_id = v_profile.company_id and stock_quantity >= v_base_qty
        returning stock_quantity into v_new_stock;
      end if;

      if not found then
        raise exception 'Insufficient stock for "%". Enable negative stock in Settings or adjust inventory.', coalesce(v_item->>'description', 'item');
      end if;

      insert into public.stock_movements (
        company_id, variant_id, movement_type, quantity, balance_after,
        reference_type, reference_id, invoice_item_id, notes, created_by
      ) values (
        v_profile.company_id, v_variant_id, 'sale', -v_base_qty, v_new_stock,
        'invoice', v_invoice_id, v_item_id, 'Invoice ' || v_invoice_number, v_profile.id
      );
    end if;
  end loop;

  if v_status = 'issued' and v_received > 0 then
    insert into public.payments (
      company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by
    ) values (
      v_profile.company_id,
      v_invoice_id,
      v_customer_id,
      v_received,
      case when v_payment_type = 'credit' then 'adjustment' else v_payment_type end,
      v_invoice_number,
      coalesce(nullif(p_payload->>'invoiceDate', '')::date, current_date),
      'invoice',
      'Amount received with invoice',
      v_profile.id
    );
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id,
    v_profile.id,
    v_profile.full_name,
    case when v_status = 'issued' then 'invoice.issued' else 'invoice.draft_saved' end,
    'invoice',
    v_invoice_id,
    jsonb_build_object(
      'invoiceNumber', v_invoice_number,
      'customer', coalesce(v_customer->>'name', ''),
      'grandTotal', v_grand_total,
      'itemCount', v_idx
    )
  );

  return jsonb_build_object(
    'id', v_invoice_id,
    'invoiceNumber', v_invoice_number,
    'status', v_status,
    'duplicate', false
  );
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 2: rpc_cancel_invoice
-- ----------------------------------------------------------------------------
create or replace function public.rpc_cancel_invoice(p_invoice_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_settings record;
  v_invoice record;
  v_item record;
  v_has_sale boolean;
  v_new_stock numeric(12,3);
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Enter a cancellation reason (at least 3 characters)';
  end if;

  select id, company_id, full_name, role, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then
    raise exception 'Active profile not found';
  end if;

  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  select id, status, invoice_number into v_invoice
  from public.invoices
  where id = p_invoice_id and company_id = v_profile.company_id
  limit 1 for update;

  if not found then
    raise exception 'Invoice not found';
  end if;
  if v_invoice.status = 'cancelled' then
    raise exception 'Invoice is already cancelled';
  end if;
  if v_invoice.status <> 'issued' then
    raise exception 'Only issued invoices can be cancelled';
  end if;

  update public.invoices
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_profile.id,
      cancel_reason = trim(p_reason),
      balance_due = 0,
      eway_status = 'demo_cancelled',
      updated_at = now()
  where id = p_invoice_id and company_id = v_profile.company_id;

  if coalesce(v_settings.track_stock, true) then
    for v_item in
      select id, variant_id, base_quantity from public.invoice_items where invoice_id = p_invoice_id
    loop
      if v_item.variant_id is null then continue; end if;
      select exists(
        select 1 from public.stock_movements
        where invoice_item_id = v_item.id and movement_type = 'sale'
      ) into v_has_sale;
      if not v_has_sale then continue; end if;

      update public.product_variants
      set stock_quantity = stock_quantity + v_item.base_quantity, updated_at = now()
      where id = v_item.variant_id and company_id = v_profile.company_id
      returning stock_quantity into v_new_stock;

      if found then
        insert into public.stock_movements (
          company_id, variant_id, movement_type, quantity, balance_after,
          reference_type, reference_id, invoice_item_id, notes, created_by
        ) values (
          v_profile.company_id, v_item.variant_id, 'cancellation', v_item.base_quantity, v_new_stock,
          'invoice', p_invoice_id, v_item.id, 'Invoice cancelled: ' || coalesce(v_invoice.invoice_number, ''), v_profile.id
        ) on conflict do nothing;
      end if;
    end loop;
  end if;

  update public.eway_bills
  set status = 'demo_cancelled', cancelled_at = now(), cancel_reason = trim(p_reason), updated_at = now()
  where invoice_id = p_invoice_id and company_id = v_profile.company_id;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'invoice.cancelled', 'invoice', p_invoice_id,
    jsonb_build_object('invoiceNumber', v_invoice.invoice_number, 'reason', trim(p_reason))
  );

  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 3: rpc_adjust_stock
-- ----------------------------------------------------------------------------
create or replace function public.rpc_adjust_stock(
  p_variant_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_notes text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_settings record;
  v_variant record;
  v_next numeric(12,3);
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_quantity = 0 then raise exception 'Enter a non-zero stock adjustment quantity'; end if;
  if p_movement_type not in ('adjustment', 'purchase', 'return') then
    raise exception 'Select a valid stock movement type';
  end if;

  select id, company_id, full_name, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  select * into v_settings from public.company_settings where company_id = v_profile.company_id limit 1;

  select v.id, v.stock_quantity, v.size, v.colour, p.article_number
  into v_variant
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where v.id = p_variant_id and v.company_id = v_profile.company_id
  limit 1 for update of v;

  if not found then raise exception 'Product variant not found'; end if;

  v_next := v_variant.stock_quantity + p_quantity;
  if v_next < 0 and not coalesce(v_settings.allow_negative_stock, true) then
    raise exception 'Only % units are available for % / %. Enable negative stock in Settings to override.',
      round(v_variant.stock_quantity, 0), v_variant.article_number, v_variant.size;
  end if;

  update public.product_variants
  set stock_quantity = v_next, updated_at = now()
  where id = p_variant_id and company_id = v_profile.company_id;

  insert into public.stock_movements (
    company_id, variant_id, movement_type, quantity, balance_after, reference_type, notes, created_by
  ) values (
    v_profile.company_id, p_variant_id, p_movement_type, p_quantity, v_next,
    'manual', coalesce(nullif(trim(p_notes), ''), 'Manual ' || p_movement_type), v_profile.id
  );

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'inventory.adjusted', 'product_variant', p_variant_id,
    jsonb_build_object(
      'article', v_variant.article_number,
      'size', v_variant.size,
      'colour', v_variant.colour,
      'from', v_variant.stock_quantity,
      'to', v_next,
      'movementType', p_movement_type
    )
  );

  return jsonb_build_object('stockQuantity', to_char(v_next, 'FM999999990.000'));
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 4: rpc_record_payment
-- ----------------------------------------------------------------------------
create or replace function public.rpc_record_payment(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_invoice_id uuid := nullif(trim(p_payload->>'invoiceId'), '')::uuid;
  v_customer_id uuid := nullif(trim(p_payload->>'customerId'), '')::uuid;
  v_amount numeric(14,2) := coalesce((p_payload->>'amount')::numeric, 0);
  v_method text := coalesce(nullif(p_payload->>'method', ''), 'cash');
  v_paid_at date := coalesce(nullif(p_payload->>'paidAt', '')::date, current_date);
  v_invoice record;
  v_payment_id uuid;
  v_received numeric(14,2);
  v_balance numeric(14,2);
  v_pstatus text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_amount <= 0 then raise exception 'Payment amount must be greater than zero'; end if;
  if v_method not in ('cash','upi','bank','card','cheque','adjustment') then
    raise exception 'Invalid payment method';
  end if;

  select id, company_id, full_name, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  if v_invoice_id is not null then
    select id, grand_total, amount_received, balance_due, payment_type, customer_id, status
    into v_invoice
    from public.invoices
    where id = v_invoice_id and company_id = v_profile.company_id
    limit 1 for update;

    if not found then raise exception 'Invoice not found'; end if;
    if v_invoice.status <> 'issued' then
      raise exception 'Payments can only be recorded against issued invoices';
    end if;
    if v_amount > (v_invoice.balance_due + 0.01) then
      raise exception 'The outstanding balance on this invoice is %', v_invoice.balance_due;
    end if;
    if v_customer_id is null then v_customer_id := v_invoice.customer_id; end if;
  end if;

  insert into public.payments (
    company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by
  ) values (
    v_profile.company_id,
    v_invoice_id,
    v_customer_id,
    v_amount,
    v_method,
    nullif(p_payload->>'reference', ''),
    v_paid_at,
    'manual',
    nullif(p_payload->>'notes', ''),
    v_profile.id
  ) returning id into v_payment_id;

  if v_invoice.id is not null then
    v_received := round(v_invoice.amount_received + v_amount, 2);
    v_balance := round(greatest(v_invoice.grand_total - v_received, 0), 2);
    if v_balance <= 0.005 then
      v_pstatus := 'paid';
    elsif v_received > 0 then
      v_pstatus := 'partial';
    elsif v_invoice.payment_type = 'credit' then
      v_pstatus := 'credit';
    else
      v_pstatus := 'unpaid';
    end if;

    update public.invoices
    set amount_received = v_received, balance_due = v_balance, payment_status = v_pstatus, updated_at = now()
    where id = v_invoice.id and company_id = v_profile.company_id;
  end if;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'payment.recorded', 'payment', v_payment_id,
    jsonb_build_object('amount', v_amount, 'method', v_method, 'invoiceId', v_invoice_id)
  );

  return jsonb_build_object('id', v_payment_id);
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 5: rpc_generate_eway_bill (Demo Mode Only)
-- Never creates duplicate invoice; never deducts stock again.
-- ----------------------------------------------------------------------------
create or replace function public.rpc_generate_eway_bill(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_invoice record;
  v_existing record;
  v_invoice_id uuid := (p_payload->>'invoiceId')::uuid;
  v_eway_id uuid;
  v_demo_ref text := p_payload->>'demoReference';
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  select id, status, invoice_number into v_invoice
  from public.invoices
  where id = v_invoice_id and company_id = v_profile.company_id
  limit 1 for update;

  if not found then raise exception 'Invoice not found'; end if;
  if v_invoice.status <> 'issued' then
    raise exception 'A demo E-Way Bill can only be generated for an issued invoice';
  end if;

  select id, demo_reference, status into v_existing
  from public.eway_bills where invoice_id = v_invoice_id limit 1;

  if found then
    if v_existing.status <> 'demo_cancelled' then
      return jsonb_build_object('id', v_existing.id, 'demoReference', v_existing.demo_reference, 'existing', true);
    end if;
    raise exception 'The demo E-Way Bill for this invoice was cancelled';
  end if;

  insert into public.eway_bills (
    company_id, invoice_id, demo_reference, status, provider,
    transport_mode, transporter_name, transporter_id, transporter_gstin,
    vehicle_number, vehicle_type, distance_km, lr_number,
    transport_document_no, transport_document_date, dispatch_location, delivery_location,
    origin_pin_code, destination_pin_code, transport, part_a, part_b, qr_payload,
    provider_response, generated_at, generated_by
  ) values (
    v_profile.company_id,
    v_invoice_id,
    v_demo_ref,
    'demo_generated',
    'demo',
    p_payload->>'transportMode',
    p_payload->>'transporterName',
    nullif(p_payload->>'transporterId', ''),
    nullif(p_payload->>'transporterGstin', ''),
    nullif(p_payload->>'vehicleNumber', ''),
    nullif(p_payload->>'vehicleType', ''),
    coalesce((p_payload->>'distanceKm')::numeric, 0),
    nullif(p_payload->>'lrNumber', ''),
    nullif(p_payload->>'transportDocumentNo', ''),
    nullif(p_payload->>'transportDocumentDate', '')::date,
    nullif(p_payload->>'dispatchLocation', ''),
    nullif(p_payload->>'deliveryLocation', ''),
    nullif(p_payload->>'originPinCode', ''),
    nullif(p_payload->>'destinationPinCode', ''),
    p_payload->'transport',
    p_payload->'partA',
    p_payload->'partB',
    p_payload->>'qrPayload',
    p_payload->'providerResponse',
    now(),
    v_profile.id
  ) returning id into v_eway_id;

  update public.invoices
  set eway_status = 'demo_generated',
      transport = p_payload->'transport',
      updated_at = now()
  where id = v_invoice_id and company_id = v_profile.company_id;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'eway.demo_generated', 'eway_bill', v_eway_id,
    jsonb_build_object('invoiceId', v_invoice_id, 'invoiceNumber', v_invoice.invoice_number, 'demoReference', v_demo_ref)
  );

  return jsonb_build_object('id', v_eway_id, 'demoReference', v_demo_ref, 'existing', false);
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 6: rpc_cancel_eway_bill
-- ----------------------------------------------------------------------------
create or replace function public.rpc_cancel_eway_bill(p_eway_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_eway record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Enter a cancellation reason';
  end if;

  select id, company_id, full_name, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;

  select id, invoice_id, demo_reference, status into v_eway
  from public.eway_bills where id = p_eway_id and company_id = v_profile.company_id limit 1 for update;
  if not found then raise exception 'Demo E-Way Bill not found'; end if;
  if v_eway.status = 'demo_cancelled' then raise exception 'Already cancelled'; end if;

  update public.eway_bills
  set status = 'demo_cancelled', cancelled_at = now(), cancel_reason = trim(p_reason), updated_at = now()
  where id = p_eway_id and company_id = v_profile.company_id;

  update public.invoices
  set eway_status = 'demo_cancelled', updated_at = now()
  where id = v_eway.invoice_id and company_id = v_profile.company_id;

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'eway.demo_cancelled', 'eway_bill', p_eway_id,
    jsonb_build_object('demoReference', v_eway.demo_reference, 'reason', trim(p_reason))
  );

  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- Transactional RPC 7: rpc_update_company_settings (Admin only)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_update_company_settings(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_profile record;
  v_prefix text := upper(coalesce(nullif(p_payload->>'invoicePrefix', ''), 'INV'));
  v_fy text := coalesce(nullif(p_payload->>'financialYear', ''), '2026-27');
  v_start integer := coalesce((p_payload->>'invoiceStartNumber')::integer, 1);
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select id, company_id, full_name, role, active into v_profile
  from public.profiles where id = v_user_id limit 1;
  if not found or not v_profile.active then raise exception 'Active profile not found'; end if;
  if v_profile.role <> 'admin' then raise exception 'Administrator access is required'; end if;

  update public.companies
  set name = p_payload->>'companyName', updated_at = now()
  where id = v_profile.company_id;

  update public.company_settings set
    logo_url = case when p_payload ? 'logoUrl' then nullif(p_payload->>'logoUrl', '') else logo_url end,
    signature_url = case when p_payload ? 'signatureUrl' then nullif(p_payload->>'signatureUrl', '') else signature_url end,
    address_line1 = nullif(p_payload->>'addressLine1', ''),
    address_line2 = nullif(p_payload->>'addressLine2', ''),
    city = nullif(p_payload->>'city', ''),
    state = p_payload->>'stateName',
    state_code = p_payload->>'stateCode',
    pin_code = nullif(p_payload->>'pinCode', ''),
    gstin = nullif(upper(coalesce(p_payload->>'gstin', '')), ''),
    pan = nullif(upper(coalesce(p_payload->>'pan', '')), ''),
    phone = nullif(p_payload->>'phone', ''),
    email = nullif(p_payload->>'email', ''),
    bank_name = nullif(p_payload->>'bankName', ''),
    bank_account_no = nullif(p_payload->>'bankAccountNo', ''),
    ifsc_code = nullif(upper(coalesce(p_payload->>'ifscCode', '')), ''),
    branch_name = nullif(p_payload->>'branchName', ''),
    invoice_prefix = v_prefix,
    invoice_start_number = v_start,
    financial_year = v_fy,
    terms = nullif(p_payload->>'terms', ''),
    invoice_notes = nullif(p_payload->>'invoiceNotes', ''),
    low_stock_threshold = coalesce((p_payload->>'lowStockThreshold')::numeric, 6),
    track_stock = coalesce((p_payload->>'trackStock')::boolean, true),
    allow_negative_stock = coalesce((p_payload->>'allowNegativeStock')::boolean, true),
    units = coalesce(p_payload->'units', units),
    print_preferences = coalesce(p_payload->'printPreferences', print_preferences),
    eway_mode = 'demo',
    updated_at = now()
  where company_id = v_profile.company_id;

  insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
  values (v_profile.company_id, v_fy, v_prefix, v_start)
  on conflict (company_id, financial_year, prefix) do nothing;

  update public.invoice_sequences
  set next_number = v_start, updated_at = now()
  where company_id = v_profile.company_id and financial_year = v_fy and prefix = v_prefix
    and not exists (
      select 1 from public.invoices i
      where i.company_id = v_profile.company_id and i.status = 'issued'
        and i.invoice_number like (v_prefix || '/' || v_fy || '/%')
    );

  insert into public.audit_logs (company_id, actor_id, actor_name, action, entity_type, entity_id, details)
  values (
    v_profile.company_id, v_profile.id, v_profile.full_name,
    'settings.updated', 'company_settings', v_profile.company_id,
    jsonb_build_object('companyName', p_payload->>'companyName', 'prefix', v_prefix, 'financialYear', v_fy)
  );

  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- Server-side Aggregation RPC 8: rpc_dashboard_summary (>1000 records safe)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_dashboard_summary(p_today date, p_month_start date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_threshold numeric;
  v_today_sales numeric := 0;
  v_today_count integer := 0;
  v_month_sales numeric := 0;
  v_month_count integer := 0;
  v_receivable numeric := 0;
  v_month_expenses numeric := 0;
  v_low_stock integer := 0;
  v_eway_pending integer := 0;
  v_recent jsonb;
  v_top_products jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select company_id into v_company_id from public.profiles where id = v_user_id and active = true limit 1;
  if v_company_id is null then raise exception 'Active profile not found'; end if;

  select coalesce(low_stock_threshold, 6) into v_threshold from public.company_settings where company_id = v_company_id;

  select coalesce(sum(grand_total), 0), count(*)::int
  into v_today_sales, v_today_count
  from public.invoices
  where company_id = v_company_id and status = 'issued' and invoice_date = p_today;

  select coalesce(sum(grand_total), 0), count(*)::int
  into v_month_sales, v_month_count
  from public.invoices
  where company_id = v_company_id and status = 'issued' and invoice_date >= p_month_start;

  select coalesce(sum(balance_due), 0) into v_receivable
  from public.invoices
  where company_id = v_company_id and status = 'issued' and balance_due > 0;

  select coalesce(sum(amount), 0) into v_month_expenses
  from public.expenses
  where company_id = v_company_id and expense_date >= p_month_start;

  select count(*)::int into v_low_stock
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where v.company_id = v_company_id and v.active = true and p.active = true
    and v.stock_quantity <= coalesce(v.low_stock_level, p.low_stock_level, v_threshold);

  select count(*)::int into v_eway_pending
  from public.invoices
  where company_id = v_company_id and status = 'issued'
    and eway_status in ('transport_pending', 'ready_to_generate');

  select coalesce(jsonb_agg(row_to_json(r)), '[]'::jsonb) into v_recent
  from (
    select id, invoice_number, invoice_date, customer_name, grand_total, balance_due, payment_status, eway_status, status
    from public.invoices
    where company_id = v_company_id
    order by created_at desc
    limit 8
  ) r;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_top_products
  from (
    select ii.article_number, max(ii.description) as description,
           coalesce(sum(ii.base_quantity), 0) as pairs_sold,
           coalesce(sum(ii.line_total), 0) as revenue
    from public.invoice_items ii
    join public.invoices i on i.id = ii.invoice_id
    where i.company_id = v_company_id and i.status = 'issued' and i.invoice_date >= p_month_start
    group by ii.article_number
    order by pairs_sold desc
    limit 5
  ) t;

  return jsonb_build_object(
    'todaySales', v_today_sales,
    'todayCount', v_today_count,
    'monthSales', v_month_sales,
    'monthCount', v_month_count,
    'receivable', v_receivable,
    'monthExpenses', v_month_expenses,
    'lowStockCount', v_low_stock,
    'ewayPendingCount', v_eway_pending,
    'recentInvoices', v_recent,
    'topProducts', v_top_products
  );
end $$;

-- ----------------------------------------------------------------------------
-- Server-side Aggregation RPC 9: rpc_reports_summary (>1000 records safe)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_reports_summary(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_totals jsonb;
  v_gst_slabs jsonb;
  v_hsn_summary jsonb;
  v_customer_summary jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select company_id into v_company_id from public.profiles where id = v_user_id and active = true limit 1;
  if v_company_id is null then raise exception 'Active profile not found'; end if;

  select jsonb_build_object(
    'invoiceCount', count(*)::int,
    'taxableTotal', coalesce(sum(taxable_total), 0),
    'cgstTotal', coalesce(sum(cgst_total), 0),
    'sgstTotal', coalesce(sum(sgst_total), 0),
    'igstTotal', coalesce(sum(igst_total), 0),
    'gstTotal', coalesce(sum(gst_total), 0),
    'grandTotal', coalesce(sum(grand_total), 0),
    'amountReceived', coalesce(sum(amount_received), 0),
    'balanceDue', coalesce(sum(balance_due), 0)
  ) into v_totals
  from public.invoices
  where company_id = v_company_id and status = 'issued'
    and invoice_date between p_from and p_to;

  select coalesce(jsonb_agg(row_to_json(s)), '[]'::jsonb) into v_gst_slabs
  from (
    select ii.gst_rate,
           coalesce(sum(ii.taxable_amount), 0) as taxable_amount,
           coalesce(sum(ii.cgst_amount), 0) as cgst_amount,
           coalesce(sum(ii.sgst_amount), 0) as sgst_amount,
           coalesce(sum(ii.igst_amount), 0) as igst_amount,
           coalesce(sum(ii.gst_amount), 0) as gst_amount,
           coalesce(sum(ii.line_total), 0) as line_total
    from public.invoice_items ii
    join public.invoices i on i.id = ii.invoice_id
    where i.company_id = v_company_id and i.status = 'issued'
      and i.invoice_date between p_from and p_to
    group by ii.gst_rate
    order by ii.gst_rate asc
  ) s;

  select coalesce(jsonb_agg(row_to_json(h)), '[]'::jsonb) into v_hsn_summary
  from (
    select coalesce(nullif(ii.hsn_code, ''), 'N/A') as hsn_code,
           ii.gst_rate,
           coalesce(sum(ii.base_quantity), 0) as total_qty,
           coalesce(sum(ii.taxable_amount), 0) as taxable_amount,
           coalesce(sum(ii.gst_amount), 0) as gst_amount,
           coalesce(sum(ii.line_total), 0) as total_value
    from public.invoice_items ii
    join public.invoices i on i.id = ii.invoice_id
    where i.company_id = v_company_id and i.status = 'issued'
      and i.invoice_date between p_from and p_to
    group by coalesce(nullif(ii.hsn_code, ''), 'N/A'), ii.gst_rate
    order by total_value desc
  ) h;

  select coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb) into v_customer_summary
  from (
    select customer_name,
           max(customer_gstin) as customer_gstin,
           count(*)::int as invoice_count,
           coalesce(sum(grand_total), 0) as total_sales,
           coalesce(sum(balance_due), 0) as balance_due
    from public.invoices
    where company_id = v_company_id and status = 'issued'
      and invoice_date between p_from and p_to
    group by customer_name
    order by total_sales desc
    limit 50
  ) c;

  return jsonb_build_object(
    'totals', v_totals,
    'gstSlabs', v_gst_slabs,
    'hsnSummary', v_hsn_summary,
    'customerSummary', v_customer_summary
  );
end $$;
