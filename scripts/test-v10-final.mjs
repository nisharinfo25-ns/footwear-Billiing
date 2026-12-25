import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v10-e2e-${crypto.randomUUID()}`);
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
    "supabase-schema-v9-series-inventory.sql",
    "supabase-schema-v10-negative-stock.sql",
  ]) {
    await db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  }

  await db.exec(`
    insert into public.companies (id, name, is_demo, active) values ('${COMPANY_ID}', 'Test Footwear Co', false, true);
    insert into public.company_settings (company_id, state_code, invoice_prefix, financial_year, allow_negative_stock) values ('${COMPANY_ID}', '33', 'SB', '2026-27', true);
    insert into public.profiles (id, company_id, email, full_name, role, active) values ('${ADMIN_ID}', '${COMPANY_ID}', 'test-admin@footwear.local', 'Admin', 'admin', true);
  `);

  // SECTION 40: Mandatory Purchase Row Test (1001 - 7*10 (40), 1*5 (50), 8*10 (30) = 120 pairs, Rs 23,600)
  const items1001 = [
    ...["7", "8", "9", "10"].map((sz) => ({
      articleNumber: "1001", productName: "Walkaro", colour: "Black", size: sz, sizeSeries: "7*10",
      seriesSizes: ["7", "8", "9", "10"], quantity: 10, purchaseRate: 200, salesRate: 250, mrp: 399, gstRate: 0,
      taxableAmount: 2000, lineTotal: 2000,
    })),
    ...["1", "2", "3", "4", "5"].map((sz) => ({
      articleNumber: "1001", productName: "Walkaro", colour: "Black", size: sz, sizeSeries: "1*5",
      seriesSizes: ["1", "2", "3", "4", "5"], quantity: 10, purchaseRate: 180, salesRate: 230, mrp: 349, gstRate: 0,
      taxableAmount: 1800, lineTotal: 1800,
    })),
    ...["8", "9", "10"].map((sz) => ({
      articleNumber: "1001", productName: "Walkaro", colour: "Black", size: sz, sizeSeries: "8*10",
      seriesSizes: ["8", "9", "10"], quantity: 10, purchaseRate: 220, salesRate: 280, mrp: 449, gstRate: 0,
      taxableAmount: 2200, lineTotal: 2200,
    })),
  ];
  await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v10-p1", status: "recorded", supplierName: "Walkaro Depot", purchaseDate: "2026-06-10",
      supplyType: "none", paymentMode: "credit", totalPairs: 120, subtotal: 23600, grandTotal: 23600, paidAmount: 0,
      items: items1001,
    }),
  ]);

  const cat1001 = await db.query(
    `select size_series from public.product_size_series where company_id=$1 and article_number='1001' order by size_series`,
    [COMPANY_ID],
  );
  assert.deepEqual(cat1001.rows.map((r) => r.size_series), ["1*5", "7*10", "8*10"]);
  const inv1001 = await db.query(
    `select sum(stock_quantity)::numeric::float8 as tot from public.product_variants where company_id=$1`,
    [COMPANY_ID],
  );
  assert.equal(inv1001.rows[0].tot, 120);

  // SECTION 41: Mandatory Negative Stock Test (0 -> -5 -> -8 -> +20 = 12)
  const prodRes = await db.query(
    `insert into public.products (company_id, name, article_number, colour, size_range, hsn_code, purchase_rate, wholesale_rate, gst_rate, active)
     values ($1, 'Relaxo', '2002', 'Blue', '8*10', '6402', 150, 220, 0, true) returning id`,
    [COMPANY_ID],
  );
  const prod2002Id = prodRes.rows[0].id;
  const serRes = await db.query(
    `insert into public.product_size_series (company_id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp)
     values ($1, $2, '2002', 'Relaxo', 'Blue', '8*10', '["8","9","10"]'::jsonb, 150, 220, 0) returning id`,
    [COMPANY_ID, prod2002Id],
  );
  const var8Res = await db.query(
    `insert into public.product_variants (company_id, product_id, series_id, size_series, size, colour, sku, purchase_rate, wholesale_rate, stock_quantity, active)
     values ($1, $2, $3, '8*10', '8', 'Blue', '2002-BLU-8*10-8', 150, 220, 0, true) returning id`,
    [COMPANY_ID, prod2002Id, serRes.rows[0].id],
  );
  const var8Id = var8Res.rows[0].id;

  // Sell 5 pairs from 0 -> -5
  await db.query(`select public.rpc_save_invoice($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v10-neg-1", status: "issued", billType: "sales_bill", invoiceDate: "2026-06-11",
      paymentType: "cash", subtotal: 1100, grandTotal: 1100, amountReceived: 1100, balanceDue: 0,
      customer: { name: "Cash Buyer" },
      items: [{
        productId: prod2002Id, variantId: var8Id, description: "Relaxo", hsnCode: "6402", articleNumber: "2002",
        size: "8*10", colour: "Blue", quantity: 5, unitFactor: 1, baseQuantity: 5, rate: 220, lineTotal: 1100,
        sizeAllocations: [{ variantId: var8Id, size: "8", quantity: 5 }],
      }],
    }),
  ]);
  let stk = await db.query(`select stock_quantity::numeric::float8 as q from public.product_variants where id=$1`, [var8Id]);
  assert.equal(stk.rows[0].q, -5, "0 - 5 must equal -5");

  // Sell 3 more -> -8
  await db.query(`select public.rpc_save_invoice($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v10-neg-2", status: "issued", billType: "sales_bill", invoiceDate: "2026-06-11",
      paymentType: "cash", subtotal: 660, grandTotal: 660, amountReceived: 660, balanceDue: 0,
      customer: { name: "Cash Buyer" },
      items: [{
        productId: prod2002Id, variantId: var8Id, description: "Relaxo", hsnCode: "6402", articleNumber: "2002",
        size: "8*10", colour: "Blue", quantity: 3, unitFactor: 1, baseQuantity: 3, rate: 220, lineTotal: 660,
        sizeAllocations: [{ variantId: var8Id, size: "8", quantity: 3 }],
      }],
    }),
  ]);
  stk = await db.query(`select stock_quantity::numeric::float8 as q from public.product_variants where id=$1`, [var8Id]);
  assert.equal(stk.rows[0].q, -8, "-5 - 3 must equal -8");

  // Purchase +20 pairs -> 12
  await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v10-neg-rec", status: "recorded", supplierName: "Relaxo Depot", purchaseDate: "2026-06-12",
      supplyType: "none", paymentMode: "credit", totalPairs: 20, subtotal: 3000, grandTotal: 3000, paidAmount: 0,
      items: [{
        productId: prod2002Id, variantId: var8Id, articleNumber: "2002", productName: "Relaxo", colour: "Blue",
        size: "8", sizeSeries: "8*10", seriesSizes: ["8", "9", "10"], quantity: 20, purchaseRate: 150, salesRate: 220,
        mrp: 0, gstRate: 0, taxableAmount: 3000, lineTotal: 3000,
      }],
    }),
  ]);
  stk = await db.query(`select stock_quantity::numeric::float8 as q from public.product_variants where id=$1`, [var8Id]);
  assert.equal(stk.rows[0].q, 12, "-8 + 20 must equal 12");

  console.log("PASS V10: Section 40 (1001 3 series = 120 pairs, Rs 23,600) & Section 41 (Negative Stock 0 -> -5 -> -8 -> +20 = 12) OK!");
} finally {
  await db.close();
}
