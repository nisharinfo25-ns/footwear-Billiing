import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v4-manual-${crypto.randomUUID()}`);
const pg = await PGlite.create({ dataDir });
const ADMIN_ID = "11111111-1111-4111-8111-111111111111";

try {
  await pg.exec(`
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
    await pg.exec(fs.readFileSync(path.join(dir, "supabase", "migrations", file), "utf8"));
  }
  const fullSchemaLines = fs.readFileSync(path.join(dir, "supabase-schema.sql"), "utf8").split("\n");
  const rpcStartIdx = fullSchemaLines.findIndex((l) => l.includes("create or replace function public.rpc_save_invoice"));
  if (rpcStartIdx >= 0) {
    await pg.exec(fullSchemaLines.slice(rpcStartIdx).join("\n").replace(/-- =+\s*\n-- 13\. Storage[\s\S]*$/i, ""));
  }
  await pg.exec(fs.readFileSync(path.join(dir, "supabase-schema-v2.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(dir, "supabase-schema-v3.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(dir, "supabase-schema-v4.sql"), "utf8"));

  const compRes = await pg.query(`insert into companies(name) values ('V4 Test Footwear') returning id`);
  const companyId = compRes.rows[0].id;
  await pg.query(
    `insert into company_settings(company_id, gstin, state, state_code, financial_year, track_stock, allow_negative_stock)
     values ($1,'33TEST1234F1Z5','Tamil Nadu','33','2026-27',true,false)`,
    [companyId],
  );
  await pg.query(
    `insert into profiles(id, company_id, full_name, email, role, active)
     values ($1,$2,'Test Admin','test-admin@footwear.local','admin',true)`,
    [ADMIN_ID, companyId],
  );

  // Create Product 1 (Article 8821) + 3 sizes
  const p1 = await pg.query(
    `insert into products(company_id, article_number, name, category, hsn_code, mrp, wholesale_rate, purchase_rate, gst_rate)
     values ($1,'8821','WALKAROO SANDAL','Men','6402',699,400,250,12) returning id`,
    [companyId],
  );
  const p1Id = p1.rows[0].id;
  const v8821 = {};
  for (const sz of ["8", "9", "10"]) {
    const v = await pg.query(
      `insert into product_variants(product_id, company_id, sku, size, colour, mrp, wholesale_rate, purchase_rate, stock_quantity)
       values ($1,$2,$3,$4,'Black',699,400,250,0) returning id`,
      [p1Id, companyId, `8821-BLK-${sz}`, sz],
    );
    v8821[sz] = v.rows[0].id;
  }

  // Create Product 2 (Article 9922) for multi-product manual stock entry test
  const p2 = await pg.query(
    `insert into products(company_id, article_number, name, category, hsn_code, mrp, wholesale_rate, purchase_rate, gst_rate)
     values ($1,'9922','PARAGON FLIP','Men','6402',399,220,150,12) returning id`,
    [companyId],
  );
  const p2Id = p2.rows[0].id;

  // Test 1: Purchase of 75 pairs automatically increases inventory by 75 pairs
  await pg.query(`select rpc_save_purchase($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "pur-75",
    supplierName: "Agra Footwear Co",
    purchaseDate: "2026-12-24",
    supplyType: "none",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 18750, taxableTotal: 18750, grandTotal: 18750, totalPairs: 75,
    items: [
      { productId: p1Id, variantId: v8821["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", hsnCode: "6402", quantity: 20, purchaseRate: 250, taxableAmount: 5000, lineTotal: 5000 },
      { productId: p1Id, variantId: v8821["9"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "9", hsnCode: "6402", quantity: 30, purchaseRate: 250, taxableAmount: 7500, lineTotal: 7500 },
      { productId: p1Id, variantId: v8821["10"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "10", hsnCode: "6402", quantity: 25, purchaseRate: 250, taxableAmount: 6250, lineTotal: 6250 },
    ],
  })]);
  const sAfterPur = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [p1Id])).rows[0].t;
  assert.equal(sAfterPur, 75, "Test 1: Purchase 75 pairs must set stock = 75");
  console.log("PASS Test 1: Purchase 75 pairs -> stock = 75");

  // Count supplier ledger & payments before Manual Stock Entry
  const supLedgerBefore = (await pg.query(`select count(*)::int as c from supplier_ledger_entries where company_id=$1`, [companyId])).rows[0].c;
  const supPayBefore = (await pg.query(`select count(*)::int as c from supplier_payments where company_id=$1`, [companyId])).rows[0].c;

  // Test 2, 3, 4, 6, 7: Manual Stock Entry of 50 pairs on Article 8821 + new Blue variants on Article 9922 (60 pairs) together
  const mPayload = {
    idempotencyKey: "stk-manual-1",
    entryDate: "2026-12-24",
    reason: "existing_physical",
    remarks: "Godown shelf count",
    updateMasterPrices: false,
    items: [
      { productId: p1Id, variantId: v8821["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", quantity: 10, purchaseRate: 250 },
      { productId: p1Id, variantId: v8821["9"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "9", quantity: 20, purchaseRate: 250 },
      { productId: p1Id, variantId: v8821["10"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "10", quantity: 20, purchaseRate: 250 },
      // New colour + size variants auto-created on Article 9922 (6*8 -> 6, 7, 8)
      { productId: p2Id, variantId: null, articleNumber: "9922", productName: "PARAGON FLIP", colour: "Blue", size: "6", quantity: 20, purchaseRate: 150 },
      { productId: p2Id, variantId: null, articleNumber: "9922", productName: "PARAGON FLIP", colour: "Blue", size: "7", quantity: 20, purchaseRate: 150 },
      { productId: p2Id, variantId: null, articleNumber: "9922", productName: "PARAGON FLIP", colour: "Blue", size: "8", quantity: 20, purchaseRate: 150 },
    ],
  };
  const mRes1 = await pg.query(`select rpc_save_manual_stock_entry($1::jsonb) as r`, [JSON.stringify(mPayload)]);
  assert.equal(mRes1.rows[0].r.duplicate, false);
  assert.equal(Number(mRes1.rows[0].r.totalPairs), 110);

  // Verify Article 8821 incremented from 75 -> 125 (not replaced!)
  const s8821 = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [p1Id])).rows[0].t;
  assert.equal(s8821, 125, "Test 2-4: 75 + 50 must equal 125 pairs");
  const s9922 = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [p2Id])).rows[0].t;
  assert.equal(s9922, 60, "Test 6-7: Article 9922 Blue sizes 6,7,8 created with 60 pairs");
  console.log("PASS Test 2-7: Manual Stock Entry incremented 8821 (75+50=125) & created 9922 Blue (60)");

  // Test 8 & 9: No supplier ledger or Cash & Bank impact
  const supLedgerAfter = (await pg.query(`select count(*)::int as c from supplier_ledger_entries where company_id=$1`, [companyId])).rows[0].c;
  const supPayAfter = (await pg.query(`select count(*)::int as c from supplier_payments where company_id=$1`, [companyId])).rows[0].c;
  assert.equal(supLedgerAfter, supLedgerBefore, "Test 8: Manual Stock Entry must not touch supplier_ledger_entries");
  assert.equal(supPayAfter, supPayBefore, "Test 9: Manual Stock Entry must not touch supplier_payments");
  console.log("PASS Test 8 & 9: Supplier ledger & Cash/Bank untouched by Manual Stock Entry");

  // Test 10: Duplicate save request idempotency
  const mDup = await pg.query(`select rpc_save_manual_stock_entry($1::jsonb) as r`, [JSON.stringify(mPayload)]);
  assert.equal(mDup.rows[0].r.duplicate, true, "Test 10: Duplicate idempotencyKey must be blocked");
  const s8821AfterDup = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [p1Id])).rows[0].t;
  assert.equal(s8821AfterDup, 125);
  console.log("PASS Test 10: Duplicate save blocked without double-increment");

  // Test 11: Permanent stock entry history & unified stock movements
  const entryCount = (await pg.query(`select count(*)::int as c from stock_entries where company_id=$1`, [companyId])).rows[0].c;
  const movManualCount = (await pg.query(`select count(*)::int as c from stock_movements where company_id=$1 and movement_type='manual_stock_entry'`, [companyId])).rows[0].c;
  assert.equal(entryCount, 1);
  assert.equal(movManualCount, 6);
  console.log("PASS Test 11: Stock entry history & unified stock movements recorded");

  // Test 13: Sales Billing deducts from updated inventory (sell 25 from size 8 -> 30 - 25 = 5)
  const cust = await pg.query(`insert into customers(company_id, name) values ($1,'Test Buyer') returning id`, [companyId]);
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "sale-after-manual",
    status: "issued",
    billType: "sales_bill",
    invoiceDate: "2026-12-24",
    customer: { id: cust.rows[0].id, name: "Test Buyer" },
    supplyType: "intra",
    paymentType: "cash", paymentStatus: "paid",
    amountReceived: 10000, balanceDue: 0,
    subtotal: 10000, discountTotal: 0, taxableTotal: 10000, gstTotal: 0, grandTotal: 10000,
    items: [{ productId: p1Id, variantId: v8821["8"], description: "WALKAROO SANDAL", articleNumber: "8821", size: "8", colour: "Black", quantity: 25, baseQuantity: 25, rate: 400, taxableAmount: 10000, lineTotal: 10000 }],
  })]);
  const s8AfterSale = (await pg.query(`select stock_quantity::int as s from product_variants where id=$1`, [v8821["8"]])).rows[0].s;
  assert.equal(s8AfterSale, 5, "Test 13: Size 8 had 20+10=30, sold 25 -> 5 remaining");
  console.log("PASS Test 13: Sales Billing uses combined Purchase + Manual stock (30 - 25 = 5)");

  // Authorized reversal check (should block if insufficient stock on size 8 where only 5 left vs 10 added!)
  await assert.rejects(
    () => pg.query(`select rpc_reverse_manual_stock_entry($1::uuid, 'Test reversal')`, [mRes1.rows[0].r.id]),
    /insufficient stock/i,
    "Reversal must block negative inventory",
  );
  console.log("PASS: Authorized reversal blocks negative inventory cleanly");

  console.log("\nALL V4 MANUAL STOCK & INVENTORY INTEGRATION TESTS PASSED.");
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
