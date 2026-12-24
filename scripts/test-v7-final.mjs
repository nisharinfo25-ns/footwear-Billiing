import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v7-mand-${crypto.randomUUID()}`);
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
  await pg.exec(fs.readFileSync(path.join(dir, "supabase-schema-v5.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(dir, "supabase-schema-v6.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(dir, "supabase-schema-v7.sql"), "utf8"));

  const compRes = await pg.query(`insert into companies(name) values ('V7 Mandatory Test Co') returning id`);
  const companyId = compRes.rows[0].id;
  await pg.query(
    `insert into company_settings(company_id, gstin, state, state_code, financial_year, track_stock, allow_negative_stock)
     values ($1,'','Tamil Nadu','33','2026-27',true,false)`,
    [companyId],
  );
  await pg.query(
    `insert into profiles(id, company_id, full_name, email, role, active)
     values ($1,$2,'Test Admin','test-admin@footwear.local','admin',true)`,
    [ADMIN_ID, companyId],
  );

  // =========================================================================
  // SECTION 56: MANDATORY INVENTORY TEST
  // 100 -> Purchase +75 = 175 -> Manual +25 = 200 -> Quotation 20 = 200
  // -> Convert & Complete Bill -20 = 180 -> Purchase Return -10 = 170
  // -> Sellable Sales Return +5 = 175
  // =========================================================================
  const p1 = await pg.query(
    `insert into products(company_id, article_number, name, category, hsn_code, mrp, wholesale_rate, purchase_rate, gst_rate)
     values ($1,'1221','Walkaro Slipper','Men','6402',599,400,250,0) returning id`,
    [companyId],
  );
  const p1Id = p1.rows[0].id;
  const vars = {};
  for (const [sz, qty] of [["7", 25], ["8", 25], ["9", 25], ["10", 25]]) {
    const v = await pg.query(
      `insert into product_variants(product_id, company_id, sku, size, colour, mrp, wholesale_rate, purchase_rate, stock_quantity)
       values ($1,$2,$3,$4,'Black',599,400,250,$5) returning id`,
      [p1Id, companyId, `1221-BLK-${sz}`, sz, qty],
    );
    vars[sz] = v.rows[0].id;
  }
  const getTotal = async () => (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [p1Id])).rows[0].t;
  assert.equal(await getTotal(), 100, "Initial inventory must be 100 pairs");

  // Purchase +75 = 175
  const pur = await pg.query(`select rpc_save_purchase($1::jsonb) as r`, [JSON.stringify({
    idempotencyKey: "v7-pur-75",
    supplierName: "Walkaro Depot",
    purchaseDate: "2026-12-24",
    supplyType: "none",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 18750, taxableTotal: 18750, grandTotal: 18750, totalPairs: 75,
    items: [
      { productId: p1Id, variantId: vars["7"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "7", sizeSeries: "7*10", seriesSizes: ["7","8","9","10"], quantity: 20, purchaseRate: 250, salesRate: 400, taxableAmount: 5000, lineTotal: 5000 },
      { productId: p1Id, variantId: vars["8"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "8", sizeSeries: "7*10", seriesSizes: ["7","8","9","10"], quantity: 20, purchaseRate: 250, salesRate: 400, taxableAmount: 5000, lineTotal: 5000 },
      { productId: p1Id, variantId: vars["9"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "9", sizeSeries: "7*10", seriesSizes: ["7","8","9","10"], quantity: 20, purchaseRate: 250, salesRate: 400, taxableAmount: 5000, lineTotal: 5000 },
      { productId: p1Id, variantId: vars["10"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "10", sizeSeries: "7*10", seriesSizes: ["7","8","9","10"], quantity: 15, purchaseRate: 250, salesRate: 400, taxableAmount: 3750, lineTotal: 3750 },
    ],
  })]);
  const purId = pur.rows[0].r.id;
  assert.equal(await getTotal(), 175, "After Purchase +75 = 175");

  // Manual Stock Entry +25 = 200
  await pg.query(`select rpc_save_manual_stock_entry($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "v7-stk-25",
    entryDate: "2026-12-24",
    reason: "existing_physical",
    remarks: "Shelf count",
    items: [{ productId: p1Id, variantId: vars["7"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "7", quantity: 25, purchaseRate: 250 }],
  })]);
  assert.equal(await getTotal(), 200, "After Manual Stock +25 = 200");

  // Generate Quotation 20 pairs -> Stock stays 200, Quotation Number QT-2026-0001
  const cust = await pg.query(`insert into customers(company_id, name) values ($1,'Chennai Traders') returning id`, [companyId]);
  const custId = cust.rows[0].id;
  const qtnRes = await pg.query(`select rpc_save_invoice($1::jsonb) as r`, [JSON.stringify({
    idempotencyKey: "v7-qtn-20",
    status: "draft",
    billType: "sales_bill",
    invoiceDate: "2026-12-24",
    customer: { id: custId, name: "Chennai Traders" },
    paymentType: "cash", paymentStatus: "unpaid",
    amountReceived: 0, balanceDue: 0,
    subtotal: 8000, discountTotal: 0, taxableTotal: 8000, gstTotal: 0, grandTotal: 8000,
    items: [{
      productId: p1Id, variantId: vars["7"], description: "Walkaro Slipper", articleNumber: "1221", size: "7*10", colour: "Black",
      quantity: 20, baseQuantity: 20, rate: 400, taxableAmount: 8000, lineTotal: 8000,
      sizeAllocations: [
        { variantId: vars["7"], size: "7", quantity: 5 },
        { variantId: vars["8"], size: "8", quantity: 5 },
        { variantId: vars["9"], size: "9", quantity: 5 },
        { variantId: vars["10"], size: "10", quantity: 5 },
      ],
    }],
  })]);
  const qtnId = qtnRes.rows[0].r.id;
  assert.ok(qtnRes.rows[0].r.invoiceNumber.startsWith("QT-2026-"), `Expected QT-2026-..., got ${qtnRes.rows[0].r.invoiceNumber}`);
  assert.equal(await getTotal(), 200, "Quotation must NOT deduct stock (200)");

  // Convert Quotation & Complete Bill -> 200 - 20 = 180
  const convRes = await pg.query(`select rpc_save_invoice($1::jsonb) as r`, [JSON.stringify({
    id: qtnId,
    idempotencyKey: "v7-conv-20",
    status: "issued",
    billType: "sales_bill",
    invoiceDate: "2026-12-24",
    customer: { id: custId, name: "Chennai Traders" },
    paymentType: "cash", paymentStatus: "paid",
    amountReceived: 8000, balanceDue: 0,
    subtotal: 8000, discountTotal: 0, taxableTotal: 8000, gstTotal: 0, grandTotal: 8000,
    items: [{
      productId: p1Id, variantId: vars["7"], description: "Walkaro Slipper", articleNumber: "1221", size: "7*10", colour: "Black",
      quantity: 20, baseQuantity: 20, rate: 400, taxableAmount: 8000, lineTotal: 8000,
      sizeAllocations: [
        { variantId: vars["7"], size: "7", quantity: 5 },
        { variantId: vars["8"], size: "8", quantity: 5 },
        { variantId: vars["9"], size: "9", quantity: 5 },
        { variantId: vars["10"], size: "10", quantity: 5 },
      ],
    }],
  })]);
  assert.ok(convRes.rows[0].r.invoiceNumber.startsWith("SB/"), "Converted bill uses SB/ sequence");
  assert.equal(await getTotal(), 180, "After Converted Bill -20 = 180");

  // Purchase Return -10 = 170
  const pItem = (await pg.query(`select id from purchase_items where purchase_id=$1 and variant_id=$2 limit 1`, [purId, vars["10"]])).rows[0].id;
  await pg.query(`select rpc_create_purchase_return($1::jsonb)`, [JSON.stringify({
    purchaseId: purId, returnDate: "2026-12-24", reason: "Damaged box", idempotencyKey: "v7-pret-10",
    items: [{ purchaseItemId: pItem, variantId: vars["10"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "10", quantity: 10, rate: 250, gstRate: 0, taxableAmount: 2500, gstAmount: 0, lineTotal: 2500 }],
  })]);
  assert.equal(await getTotal(), 170, "After Purchase Return -10 = 170");

  // Sellable Sales Return +5 = 175
  const sItem = (await pg.query(`select id from invoice_items where invoice_id=$1 limit 1`, [qtnId])).rows[0].id;
  await pg.query(`select rpc_create_sales_return($1::jsonb)`, [JSON.stringify({
    invoiceId: qtnId, returnDate: "2026-12-24", reason: "Size return", idempotencyKey: "v7-sret-5",
    items: [{ invoiceItemId: sItem, variantId: vars["7"], articleNumber: "1221", productName: "Walkaro Slipper", colour: "Black", size: "7", quantity: 5, isDamaged: false, rate: 400, gstRate: 0, taxableAmount: 2000, gstAmount: 0, lineTotal: 2000 }],
  })]);
  assert.equal(await getTotal(), 175, "Final Inventory must be 175 pairs");
  console.log("PASS SECTION 56: Inventory 100 -> 175 -> 200 -> 200(QT) -> 180(SB) -> 170(PR) -> 175(SR)");

  // =========================================================================
  // SECTION 57: MANDATORY CUSTOMER LEDGER TEST
  // Opening 0 -> Bill1 10k = 10k -> Pay1 4k = 6k -> QT 20k = 6k -> Bill2 5k = 11k -> Pay2 3k = 8k
  // =========================================================================
  const c2 = (await pg.query(`insert into customers(company_id, name) values ($1,'Madurai Footwear') returning id`, [companyId])).rows[0].id;
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "v7-c2-b1", status: "issued", billType: "sales_bill", invoiceDate: "2026-12-24",
    customer: { id: c2, name: "Madurai Footwear" }, paymentType: "credit", paymentStatus: "unpaid",
    amountReceived: 0, balanceDue: 10000, subtotal: 10000, discountTotal: 0, taxableTotal: 10000, gstTotal: 0, grandTotal: 10000,
    items: [{ productId: p1Id, variantId: vars["8"], description: "Walkaro Slipper", articleNumber: "1221", size: "8", colour: "Black", quantity: 10, baseQuantity: 10, rate: 1000, taxableAmount: 10000, lineTotal: 10000, sizeAllocations: [{ variantId: vars["8"], size: "8", quantity: 10 }] }],
  })]);
  await pg.query(`select rpc_record_payment($1::jsonb)`, [JSON.stringify({ customerId: c2, amount: 4000, method: "cash", paidAt: "2026-12-24" })]);
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "v7-c2-qt", status: "draft", billType: "sales_bill", invoiceDate: "2026-12-24",
    customer: { id: c2, name: "Madurai Footwear" }, paymentType: "cash", paymentStatus: "unpaid",
    amountReceived: 0, balanceDue: 0, subtotal: 20000, discountTotal: 0, taxableTotal: 20000, gstTotal: 0, grandTotal: 20000,
    items: [{ productId: p1Id, variantId: vars["8"], description: "Walkaro Slipper", articleNumber: "1221", size: "8", colour: "Black", quantity: 20, baseQuantity: 20, rate: 1000, taxableAmount: 20000, lineTotal: 20000 }],
  })]);
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "v7-c2-b2", status: "issued", billType: "sales_bill", invoiceDate: "2026-12-24",
    customer: { id: c2, name: "Madurai Footwear" }, paymentType: "credit", paymentStatus: "unpaid",
    amountReceived: 0, balanceDue: 5000, subtotal: 5000, discountTotal: 0, taxableTotal: 5000, gstTotal: 0, grandTotal: 5000,
    items: [{ productId: p1Id, variantId: vars["9"], description: "Walkaro Slipper", articleNumber: "1221", size: "9", colour: "Black", quantity: 5, baseQuantity: 5, rate: 1000, taxableAmount: 5000, lineTotal: 5000, sizeAllocations: [{ variantId: vars["9"], size: "9", quantity: 5 }] }],
  })]);
  await pg.query(`select rpc_record_payment($1::jsonb)`, [JSON.stringify({ customerId: c2, amount: 3000, method: "upi", paidAt: "2026-12-24" })]);

  const led = (await pg.query(`select debit::numeric::float8 as d, credit::numeric::float8 as c from customer_ledger_entries where customer_id=$1 order by created_at asc`, [c2])).rows;
  const runBalances = [];
  let run = 0;
  for (const r of led) {
    run += r.d - r.c;
    runBalances.push(run);
  }
  assert.deepEqual(runBalances, [10000, 6000, 11000, 8000], "Running balances must be [10000, 6000, 11000, 8000]");
  console.log("PASS SECTION 57: Customer Ledger Running Balance [10000, 6000, 11000, 8000] (Quotation 20k excluded)");

  console.log("\nALL V7 MANDATORY INVENTORY & CUSTOMER LEDGER TESTS PASSED.");
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
