-- ============================================================
-- Row Level Security & role-based access
-- Company-level isolation for every business table.
-- The application server uses a trusted connection; these
-- policies protect direct Supabase client access as well.
-- ============================================================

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
alter table public.eway_bills enable row level security;
alter table public.stock_movements enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.audit_logs enable row level security;

-- companies ---------------------------------------------------
drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies for select
  using (id = public.app_company_id());

drop policy if exists companies_update_admin on public.companies;
create policy companies_update_admin on public.companies for update
  using (id = public.app_company_id() and public.app_role() = 'admin')
  with check (id = public.app_company_id() and public.app_role() = 'admin');

-- company_settings -------------------------------------------
drop policy if exists settings_select on public.company_settings;
create policy settings_select on public.company_settings for select
  using (company_id = public.app_company_id());

drop policy if exists settings_update_admin on public.company_settings;
create policy settings_update_admin on public.company_settings for update
  using (company_id = public.app_company_id() and public.app_role() = 'admin')
  with check (company_id = public.app_company_id() and public.app_role() = 'admin');

-- profiles ----------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or (company_id = public.app_company_id() and public.app_role() = 'admin'));

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles for update
  using (company_id = public.app_company_id() and public.app_role() = 'admin')
  with check (company_id = public.app_company_id() and public.app_role() = 'admin');

drop policy if exists profiles_insert_admin on public.profiles;
create policy profiles_insert_admin on public.profiles for insert
  with check (company_id = public.app_company_id() and public.app_role() = 'admin');

-- Generic company isolation (staff can operate business data) --
do $$
declare
  t text;
begin
  foreach t in array array[
    'customers','customer_addresses','products','product_variants','hsn_tax_rates',
    'transporters','vehicles','invoice_sequences','invoices','invoice_items',
    'eway_bills','stock_movements','payments','expenses'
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

-- audit logs: admins only ------------------------------------
drop policy if exists audit_admin_select on public.audit_logs;
create policy audit_admin_select on public.audit_logs for select
  using (company_id = public.app_company_id() and public.app_role() = 'admin');

drop policy if exists audit_company_insert on public.audit_logs;
create policy audit_company_insert on public.audit_logs for insert
  with check (company_id = public.app_company_id());

-- Grants ------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.companies, public.company_settings to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Optional Supabase Storage bucket for logos / signatures ----
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
    values ('company-assets', 'company-assets', true)
    on conflict (id) do update set public = true;
  end if;
end $$;
