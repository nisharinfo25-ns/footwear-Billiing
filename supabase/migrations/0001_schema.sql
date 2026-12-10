-- ============================================================
-- Footwear Wholesale GST Billing - Core schema
-- Target: Supabase PostgreSQL 15+ (also runs on embedded PGlite)
-- ============================================================

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ------------------------------------------------------------
-- companies
-- ------------------------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_demo boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- company_settings (one row per company)
-- ------------------------------------------------------------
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
  print_preferences jsonb not null default '{"paper_size":"A4","show_logo":true,"show_bank":true,"show_signature":true,"show_terms":true,"show_transport":true,"copies":1}'::jsonb,
  units jsonb not null default '{"pairs":"pairs","box":"box","carton":"carton","box_factor":12,"carton_factor":120}'::jsonb,
  track_stock boolean not null default true,
  allow_negative_stock boolean not null default true,
  low_stock_threshold numeric(12,3) not null default 6,
  eway_mode text not null default 'demo',
  invoice_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- profiles (auth users mirrored, with role + company)
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- customers
-- ------------------------------------------------------------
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
  created_at timestamptz not null default now()
);
create index if not exists customer_addresses_customer_idx on public.customer_addresses(customer_id);

-- ------------------------------------------------------------
-- products & variants
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- HSN tax rate master
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- transporters & vehicles
-- ------------------------------------------------------------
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
  created_at timestamptz not null default now()
);
create unique index if not exists vehicles_unique_key on public.vehicles(company_id, lower(vehicle_number));

-- ------------------------------------------------------------
-- invoice sequences (transactional numbering)
-- ------------------------------------------------------------
create table if not exists public.invoice_sequences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  financial_year text not null,
  prefix text not null,
  next_number integer not null default 1 check (next_number >= 1),
  updated_at timestamptz not null default now(),
  unique (company_id, financial_year, prefix)
);

-- ------------------------------------------------------------
-- invoices
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- invoice items (with historical snapshots)
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- e-way bills (demo + future provider)
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- stock movements
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- payments
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- expenses
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- audit logs
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- updated_at triggers
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'companies','company_settings','profiles','customers','products','product_variants',
    'hsn_tax_rates','transporters','invoices','eway_bills'
  ]
  loop
    execute format('drop trigger if exists set_%1$s_updated_at on public.%1$I', t);
    execute format('create trigger set_%1$s_updated_at before update on public.%1$I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- ------------------------------------------------------------
-- helper functions for RLS
-- ------------------------------------------------------------
create or replace function public.app_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where id = auth.uid() and active = true limit 1
$$;

create or replace function public.app_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active = true limit 1
$$;

-- ------------------------------------------------------------
-- Default master data seeding (idempotent)
-- ------------------------------------------------------------
create or replace function public.seed_company_defaults(p_company_id uuid)
returns void language plpgsql as $$
begin
  if exists (select 1 from public.hsn_tax_rates where company_id = p_company_id) then
    return;
  end if;

  insert into public.hsn_tax_rates
    (company_id, hsn_code, chapter, description, gst_rate, effective_from, value_from, value_to, notes)
  values
    (p_company_id,'6401','64','Waterproof footwear with outer soles and uppers of rubber or plastics',5,current_date,0,1000,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6401','64','Waterproof footwear with outer soles and uppers of rubber or plastics',18,current_date,1000.01,null,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6402','64','Other footwear with outer soles and uppers of rubber or plastics',5,current_date,0,1000,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6402','64','Other footwear with outer soles and uppers of rubber or plastics',18,current_date,1000.01,null,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6403','64','Footwear with outer soles of rubber/plastics and uppers of leather',5,current_date,0,1000,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6403','64','Footwear with outer soles of rubber/plastics and uppers of leather',18,current_date,1000.01,null,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6404','64','Footwear with outer soles of rubber/plastics and uppers of textile materials',5,current_date,0,1000,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6404','64','Footwear with outer soles of rubber/plastics and uppers of textile materials',18,current_date,1000.01,null,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6405','64','Other footwear',5,current_date,0,1000,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6405','64','Other footwear',18,current_date,1000.01,null,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.'),
    (p_company_id,'6406','64','Parts of footwear (including uppers, insoles, etc.)',18,current_date,null,null,'Illustrative rate. Reference classification only - verify the current notified rate and value condition.')
  on conflict do nothing;
end $$;

-- ------------------------------------------------------------
-- Demo data (optional, opt-in)
-- ------------------------------------------------------------
create or replace function public.seed_company_demo(p_company_id uuid)
returns void language plpgsql as $$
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
