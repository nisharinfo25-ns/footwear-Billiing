# Footwear Wholesale GST Billing Software

Wholesale GST billing, inventory, customer ledger, reports, and demonstration E-Way Bill system built with **Next.js 15**, **TypeScript**, **Tailwind CSS**, and **Supabase** (PostgreSQL + Auth + Storage + Row Level Security).

---

## 1. Environment Configuration

Create `.env.local` in the project root (already excluded from Git via `.gitignore`):

```env
NEXT_PUBLIC_SUPABASE_URL=https://ugmkntaocjgqwknvqwbm.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-supabase-anon-key>
EWAY_MODE=demo
```

> **Security note:** Never commit `.env.local` or any `SUPABASE_SERVICE_ROLE_KEY` to GitHub. Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are required for standard application operation.

---

## 2. Database Setup (Supabase SQL Editor)

1. Open your Supabase project dashboard and go to **SQL Editor**.
2. Open the file [`supabase-schema.sql`](./supabase-schema.sql) from the root of this repository.
3. Copy and paste the entire contents into a new SQL query and click **Run**.
4. The script is **idempotent** and safe to re-run without deleting existing business data. It creates:
   - All 19 tables (`companies`, `company_settings`, `profiles`, `customers`, `customer_addresses`, `products`, `product_variants`, `hsn_tax_rates`, `transporters`, `vehicles`, `invoice_sequences`, `invoices`, `invoice_items`, `invoice_drafts`, `eway_bills`, `stock_movements`, `payments`, `expenses`, `audit_logs`)
   - Trigram (`pg_trgm`) and B-tree indexes for fast search across thousands of records
   - Row Level Security (RLS) policies with company-level isolation and role-based access (`admin` / `staff`)
   - `company-assets` Storage bucket and admin-only upload policies
   - Transactional PostgreSQL RPC functions (`rpc_save_invoice`, `rpc_cancel_invoice`, `rpc_adjust_stock`, `rpc_record_payment`, `rpc_generate_eway_bill`, `rpc_cancel_eway_bill`, `rpc_update_company_settings`, `rpc_dashboard_summary`, `rpc_reports_summary`)

---

## 3. Creating the First Administrator Account

Public registration is disabled. Create the first administrator account in the Supabase Dashboard:

1. In Supabase Dashboard, go to **Authentication → Providers → Email** and ensure **Enable Email provider** is ON (and disable public signups if desired, or keep signups restricted).
2. Go to **Authentication → Users → Add User → Create New User**.
3. Enter the administrator's email and a strong password, and check **Auto Confirm User**. Copy the generated **User UID**.
4. In **SQL Editor**, run the following snippet (replace the placeholders with your actual values):

```sql
do $$
declare
  v_user_id uuid := 'PASTE-USER-UID-HERE';
  v_email text := 'admin@yourbusiness.com';
  v_admin_name text := 'Business Administrator';
  v_company_name text := 'Your Footwear Wholesale Co.';
  v_company_id uuid := gen_random_uuid();
begin
  insert into public.companies (id, name) values (v_company_id, v_company_name);

  insert into public.company_settings (
    company_id, state, state_code, invoice_prefix, invoice_start_number, financial_year
  ) values (
    v_company_id, 'Tamil Nadu', '33', 'INV', 1, '2026-27'
  );

  insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
  values (v_company_id, '2026-27', 'INV', 1);

  perform public.seed_company_defaults(v_company_id);

  insert into public.profiles (id, company_id, email, full_name, role, active)
  values (v_user_id, v_company_id, lower(v_email), v_admin_name, 'admin', true);
end $$;
```

### Staff Accounts
- Existing staff profiles can be edited (role, name, active status) directly from **Business Settings → Staff**.
- Creating new Supabase Auth users or resetting another user's password directly from the app requires adding `SUPABASE_SERVICE_ROLE_KEY` to your **server-side** environment variables (never `NEXT_PUBLIC_*`). Without it, create staff logins in **Supabase Dashboard → Authentication → Users** and insert their row into `public.profiles` with `role = 'staff'`.

---

## 4. Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## 5. Production Build & Vercel Deployment

1. Push the repository to GitHub (`.env.local` is ignored by `.gitignore`).
2. Import the repository into **Vercel**.
3. In Vercel **Project Settings → Environment Variables**, add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `EWAY_MODE=demo`
   - *(Optional, server-only)* `SUPABASE_SERVICE_ROLE_KEY` (only if you want in-app staff user creation/password reset)
4. Deploy. `npm run build` compiles and optimizes the Next.js application with no cron jobs required.
