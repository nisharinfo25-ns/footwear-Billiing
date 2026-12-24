import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v8-ms-${crypto.randomUUID()}`);
const db = await PGlite.create({ dataDir });
const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const COMPANY_ID = "22222222-2222-4222-8222-222222222222";

try {
  await db.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text);
    insert into auth.users (id, email) values ('${ADMIN_ID}', 'test-admin@footwear.local');
    create or replace function auth.uid() returns uuid language sql stable as $$ select '${ADMIN_ID}'::uuid $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
    end $$;
  `);

  const files = fs.readdirSync(path.join(dir, "supabase", "migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(fs.readFileSync(path.join(dir, "supabase", "migrations", file), "utf8"));
  }
  const fullSchemaLines = fs.readFileSync(path.join(dir, "supabase-schema.sql"), "utf8").split("\n");
  const rpcStartIdx = fullSchemaLines.findIndex((l) => l.includes("create or replace function public.rpc_save_invoice"));
  if (rpcStartIdx >= 0) {
    await db.exec(fullSchemaLines.slice(rpcStartIdx).join("\n").replace(/-- =+\s*\n-- 13\. Storage[\s\S]*$/i, ""));
  }
  for (const f of [
    "supabase-schema-v2.sql",
    "supabase-schema-v3.sql",
    "supabase-schema-v4.sql",
    "supabase-schema-v5.sql",
    "supabase-schema-v6.sql",
    "supabase-schema-v7.sql",
    "supabase-schema-v8-perf.sql",
  ]) {
    await db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  }

  await db.exec(`
    insert into public.companies (id, name, is_demo, active) values ('${COMPANY_ID}', 'Test Footwear Co', false, true);
    insert into public.company_settings (company_id, state_code, invoice_prefix, financial_year) values ('${COMPANY_ID}', '33', 'SB', '2026-27');
    insert into public.profiles (id, company_id, email, full_name, role, active) values ('${ADMIN_ID}', '${COMPANY_ID}', 'test-admin@footwear.local', 'Admin', 'admin', true);
  `);

  // 1. Purchase 1: Article 1221 - Walkaro Slipper - Black - Series 7*10 @ Selling Price 250 (10 pairs each)
  await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v8-p1",
      status: "recorded",
      supplierName: "Metro Footwear",
      purchaseDate: "2026-06-01",
      supplyType: "none",
      paymentMode: "credit",
      totalPairs: 40,
      subtotal: 8000,
      grandTotal: 8000,
      paidAmount: 0,
      items: ["7", "8", "9", "10"].map((sz) => ({
        articleNumber: "1221",
        productName: "Walkaro Slipper",
        colour: "Black",
        size: sz,
        sizeSeries: "7*10",
        seriesSizes: ["7", "8", "9", "10"],
        quantity: 10,
        purchaseRate: 200,
        salesRate: 250,
        mrp: 399,
        gstRate: 0,
        taxableAmount: 2000,
        lineTotal: 2000,
      })),
    }),
  ]);

  // 2. Purchase 2: Same Article 1221 - Black - New Series 6*9 @ Selling Price 230 (5 pairs each)
  await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v8-p2",
      status: "recorded",
      supplierName: "Metro Footwear",
      purchaseDate: "2026-06-02",
      supplyType: "none",
      paymentMode: "credit",
      totalPairs: 20,
      subtotal: 3600,
      grandTotal: 3600,
      paidAmount: 0,
      items: ["6", "7", "8", "9"].map((sz) => ({
        articleNumber: "1221",
        productName: "Walkaro Slipper",
        colour: "Black",
        size: sz,
        sizeSeries: "6*9",
        seriesSizes: ["6", "7", "8", "9"],
        quantity: 5,
        purchaseRate: 180,
        salesRate: 230,
        mrp: 349,
        gstRate: 0,
        taxableAmount: 900,
        lineTotal: 900,
      })),
    }),
  ]);

  // Verify only ONE product master record for Article 1221
  const prodCount = await db.query(
    `select count(*)::int as c from public.products where company_id=$1 and article_number='1221'`,
    [COMPANY_ID],
  );
  assert.equal(prodCount.rows[0].c, 1, "Must keep one common product master for Article 1221");

  // Verify BOTH series remain registered with distinct selling prices
  const seriesRes = await db.query(
    `select size_series, selling_price::numeric::float8 as price from public.product_size_series where company_id=$1 and article_number='1221' order by size_series`,
    [COMPANY_ID],
  );
  assert.equal(seriesRes.rows.length, 2, "Both 6*9 and 7*10 must remain registered");
  assert.deepEqual(
    seriesRes.rows,
    [
      { size_series: "6*9", price: 230 },
      { size_series: "7*10", price: 250 },
    ],
    "Each series must retain its own selling price",
  );

  // Verify overlapping physical size stock (6=5, 7=15, 8=15, 9=15, 10=10 -> total 60)
  const varRes = await db.query(
    `select size, stock_quantity::numeric::float8 as qty from public.product_variants where company_id=$1 order by size::int`,
    [COMPANY_ID],
  );
  assert.deepEqual(varRes.rows, [
    { size: "6", qty: 5 },
    { size: "7", qty: 15 },
    { size: "8", qty: 15 },
    { size: "9", qty: 15 },
    { size: "10", qty: 10 },
  ]);

  // Verify rpc_dashboard_summary executes cleanly
  const dashRes = await db.query(`select public.rpc_dashboard_summary('2026-06-02', '2026-05-20', 6) as d`);
  assert.equal(Number(dashRes.rows[0].d.totalStockPairs), 60);

  // Verify exact column projections used in PurchasesPage, InventoryPage, and SuppliersPage
  const purPageCheck = await db.query(
    `select id, purchase_number, purchase_date, supplier_id, supplier_name, supplier_gstin, supplier_invoice_no, supplier_invoice_date, supply_type, total_pairs, subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total, round_off, grand_total, paid_amount, balance_due, payment_mode, payment_status, status, remarks, created_at
     from public.purchases where company_id=$1 order by purchase_date desc, created_at desc limit 50`,
    [COMPANY_ID],
  );
  assert.equal(purPageCheck.rows.length, 2, "Both purchases must be returned by PurchasesPage query");
  assert.equal(Number(purPageCheck.rows[1].total_pairs), 40);
  assert.equal(Number(purPageCheck.rows[1].grand_total), 8000);

  await db.query(
    `select id, entry_number, entry_date, reason, remarks, status, total_pairs, total_value, created_at
     from public.stock_entries where company_id=$1 limit 50`,
    [COMPANY_ID],
  );
  await db.query(
    `select id, name, supplier_code, gstin, pan, contact_person, phone, email, address, state, state_code, opening_balance, payment_terms, bank_name, bank_account_no, ifsc_code, notes, active
     from public.suppliers where company_id=$1 limit 300`,
    [COMPANY_ID],
  );

  console.log("PASS V8: Article 1221 single master, multi-series (7*10 @ 250, 6*9 @ 230), overlapping stock [5,15,15,15,10]=60, PurchasesPage/InventoryPage/SuppliersPage projections & rpc_dashboard_summary OK");
} finally {
  await db.close();
}
