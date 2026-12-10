// Standalone schema smoke test: applies all migrations to an isolated
// embedded Postgres (PGlite) database and verifies core functions.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-db-test-${crypto.randomUUID()}`);
const pg = await PGlite.create({ dataDir });
let failed = false;

try {
  await pg.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text);
    create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
    end $$;
  `);

  const files = fs.readdirSync(path.join(dir, "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    process.stdout.write(`applying ${file} ... `);
    await pg.exec(fs.readFileSync(path.join(dir, "supabase", "migrations", file), "utf8"));
    console.log("ok");
  }

  const tables = await pg.query(`
    select table_name from information_schema.tables
    where table_schema='public' order by table_name
  `);
  console.log("tables:", tables.rows.map((r) => r.table_name).join(", "));

  const company = await pg.query(
    `insert into companies(name) values ('Test Footwear') returning id`,
  );
  const companyId = company.rows[0].id;
  await pg.query(
    `insert into company_settings(company_id, gstin, state, state_code, financial_year)
     values ($1,'33TEST1234F1Z5','Tamil Nadu','33','2026-27')`,
    [companyId],
  );
  await pg.query("select seed_company_defaults($1)", [companyId]);
  await pg.query("select seed_company_demo($1)", [companyId]);

  const counts = await pg.query(`
    select
      (select count(*)::int from hsn_tax_rates) as hsn,
      (select count(*)::int from products) as products,
      (select count(*)::int from product_variants) as variants,
      (select count(*)::int from customers) as customers,
      (select count(*)::int from transporters) as transporters,
      (select count(*)::int from stock_movements) as movements
  `);
  console.log("seed counts:", counts.rows[0]);

  // demo function must be idempotent
  await pg.query("select seed_company_demo($1)", [companyId]);
  const after = await pg.query("select count(*)::int as c from products");
  console.log("idempotent products:", after.rows[0].c);

  // sequence + invoice + items
  const inv = await pg.query(
    `insert into invoices(company_id, invoice_number, invoice_date, status, customer_name, place_of_supply, place_of_supply_code, supply_type, grand_total, issued_at)
     values ($1,'INV-0001',current_date,'issued','Test Customer','Tamil Nadu','33','intra',1180,now()) returning id`,
    [companyId],
  );
  await pg.query(
    `insert into invoice_items(company_id, invoice_id, line_no, description, quantity, rate, taxable_amount, gst_rate, cgst_amount, sgst_amount, gst_amount, line_total)
     values ($1,$2,1,'Test item',2,500,1000,18,90,90,180,1180)`,
    [companyId, inv.rows[0].id],
  );
  const sums = await pg.query(
    `select sum(taxable_amount) taxable, sum(gst_amount) gst from invoice_items where invoice_id=$1`,
    [inv.rows[0].id],
  );
  console.log("invoice sums:", sums.rows[0]);

  const indexes = await pg.query(
    `select indexname from pg_indexes where schemaname='public' and indexname in ('invoices_number_key','stock_movements_invoice_item_once')`,
  );
  console.log("key indexes:", indexes.rows.map((r) => r.indexname));

  // duplicate invoice number must fail
  try {
    await pg.query(
      `insert into invoices(company_id, invoice_number, invoice_date, status, customer_name)
       values ($1,'INV-0001',current_date,'issued','Dup')`,
      [companyId],
    );
    console.log("FAIL duplicate invoice number accepted");
    failed = true;
  } catch {
    console.log("duplicate invoice number rejected: ok");
  }

  // duplicate stock movement for same item must fail
  const variant = await pg.query("select id from product_variants limit 1");
  const item = await pg.query("select id from invoice_items limit 1");
  const addMovement = () =>
    pg.query(
      `insert into stock_movements(company_id, variant_id, movement_type, quantity, invoice_item_id)
       values ($1,$2,'sale',1,$3)`,
      [companyId, variant.rows[0].id, item.rows[0].id],
    );
  await addMovement();
  try {
    await addMovement();
    console.log("FAIL duplicate stock deduction accepted");
    failed = true;
  } catch {
    console.log("duplicate stock deduction rejected: ok");
  }
} catch (err) {
  console.error(err);
  failed = true;
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);
