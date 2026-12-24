import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v6-final-${crypto.randomUUID()}`);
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

  const compRes = await pg.query(`insert into companies(name) values ('V6 Wholesale Footwear') returning id`);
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

  // 1-4: Purchase new Article 1234 Walkaro Slipper with size series 7*10 (10 each = 40 pairs), Selling Price 450
  const pur1 = await pg.query(`select rpc_save_purchase($1::jsonb) as r`, [JSON.stringify({
    idempotencyKey: "v6-pur-1",
    supplierName: "Walkaro Factory",
    purchaseDate: "2026-12-24",
    supplyType: "none",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 12000, taxableTotal: 12000, grandTotal: 12000, totalPairs: 40,
    items: ["7", "8", "9", "10"].map((sz) => ({
      articleNumber: "1234",
      productName: "Walkaro Slipper",
      colour: "Black",
      size: sz,
      sizeSeries: "7*10",
      seriesSizes: ["7", "8", "9", "10"],
      quantity: 10,
      purchaseRate: 300,
      salesRate: 450,
      mrp: 599,
      taxableAmount: 3000,
      lineTotal: 3000,
    })),
  })]);
  assert.equal(pur1.rows[0].r.duplicate, false);
  const supId = pur1.rows[0].r.supplierId;
  assert.ok(supId, "Supplier auto-created on purchase save");

  const prod1234 = (await pg.query(`select id from products where company_id=$1 and article_number='1234'`, [companyId])).rows[0];
  assert.ok(prod1234, "Article 1234 auto-registered");
  const stock1 = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [prod1234.id])).rows[0].t;
  assert.equal(stock1, 40, "Inventory = 40 pairs after 7*10 purchase");

  // 5-9: Second purchase on same Article 1234 with overlapping/new series 9*11 (5 each = 15 pairs)
  await pg.query(`select rpc_save_purchase($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "v6-pur-2",
    supplierId: supId,
    supplierName: "Walkaro Factory",
    purchaseDate: "2026-12-24",
    supplyType: "none",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 4500, taxableTotal: 4500, grandTotal: 4500, totalPairs: 15,
    items: ["9", "10", "11"].map((sz) => ({
      productId: prod1234.id,
      articleNumber: "1234",
      productName: "Walkaro Slipper",
      colour: "Black",
      size: sz,
      sizeSeries: "9*11",
      seriesSizes: ["9", "10", "11"],
      quantity: 5,
      purchaseRate: 300,
      salesRate: 450,
      mrp: 599,
      taxableAmount: 1500,
      lineTotal: 1500,
    })),
  })]);

  const seriesCount = (await pg.query(`select count(*)::int as c from product_size_series where product_id=$1`, [prod1234.id])).rows[0].c;
  const varCount = (await pg.query(`select count(*)::int as c from product_variants where product_id=$1`, [prod1234.id])).rows[0].c;
  const stock2 = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [prod1234.id])).rows[0].t;
  assert.equal(seriesCount, 2, "Registered 2 series (7*10 and 9*11)");
  assert.equal(varCount, 5, "Only 5 unique physical variants (7,8,9,10,11) — no duplicates");
  assert.equal(stock2, 55, "Total stock = 40 + 15 = 55 pairs without double counting");
  console.log("PASS: Series registration (7*10, 9*11), no duplicate variants, exact stock = 55");

  // 14-28: Series-wise Billing with auto-created Customer & Transporter + exact size_allocations
  const varsRows = (await pg.query(`select id, size from product_variants where product_id=$1`, [prod1234.id])).rows;
  const varBySize = Object.fromEntries(varsRows.map((r) => [r.size, r.id]));

  const bill1 = await pg.query(`select rpc_save_invoice($1::jsonb) as r`, [JSON.stringify({
    idempotencyKey: "v6-bill-1",
    status: "issued",
    billType: "sales_bill",
    invoiceDate: "2026-12-24",
    customer: { id: null, name: "Kovai Shoes" },
    transport: { transporterId: null, transporterName: "ABT Parcel" },
    supplyType: "intra",
    paymentType: "cash",
    paymentStatus: "partial",
    amountReceived: 4000,
    balanceDue: 6000,
    subtotal: 10000, discountTotal: 0, taxableTotal: 10000, gstTotal: 0, grandTotal: 10000,
    items: [{
      productId: prod1234.id,
      variantId: varBySize["7"],
      description: "Walkaro Slipper",
      articleNumber: "1234",
      size: "7*10",
      colour: "Black",
      quantity: 5,
      baseQuantity: 5,
      rate: 2000,
      taxableAmount: 10000,
      lineTotal: 10000,
      sizeAllocations: [
        { variantId: varBySize["7"], size: "7", quantity: 1 },
        { variantId: varBySize["8"], size: "8", quantity: 2 },
        { variantId: varBySize["9"], size: "9", quantity: 1 },
        { variantId: varBySize["10"], size: "10", quantity: 1 },
      ],
    }],
  })]);
  const custId = bill1.rows[0].r.customerId;
  assert.ok(custId, "Customer Kovai Shoes auto-registered on bill save");
  assert.ok(bill1.rows[0].r.transporterId, "Transporter ABT Parcel auto-registered on bill save");
  const stockAfterBill = (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [prod1234.id])).rows[0].t;
  assert.equal(stockAfterBill, 50, "Stock after selling 5 pairs across 7*10 = 50");
  const sz8Stock = (await pg.query(`select stock_quantity::int as s from product_variants where id=$1`, [varBySize["8"]])).rows[0].s;
  assert.equal(sz8Stock, 8, "Size 8 had 10, sold 2 -> 8 remaining");
  console.log("PASS: Series-wise Billing deducted exact sizes (7:1,8:2,9:1,10:1), auto-created Customer & Transporter");

  // 29-34: Customer Running Balance: 10,000 - 4,000 = 6,000 -> +5,000 = 11,000 -> -3,000 = 8,000
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "v6-bill-2",
    status: "issued",
    billType: "sales_bill",
    invoiceDate: "2026-12-24",
    customer: { id: custId, name: "Kovai Shoes" },
    supplyType: "intra",
    paymentType: "credit",
    paymentStatus: "unpaid",
    amountReceived: 0,
    balanceDue: 5000,
    subtotal: 5000, discountTotal: 0, taxableTotal: 5000, gstTotal: 0, grandTotal: 5000,
    items: [{
      productId: prod1234.id,
      variantId: varBySize["11"],
      description: "Walkaro Slipper",
      articleNumber: "1234",
      size: "11",
      colour: "Black",
      quantity: 2,
      baseQuantity: 2,
      rate: 2500,
      taxableAmount: 5000,
      lineTotal: 5000,
      sizeAllocations: [{ variantId: varBySize["11"], size: "11", quantity: 2 }],
    }],
  })]);
  await pg.query(`select rpc_record_payment($1::jsonb)`, [JSON.stringify({
    customerId: custId,
    amount: 3000,
    method: "upi",
    paidAt: "2026-12-24",
    idempotencyKey: "v6-cust-pay-3k",
  })]);
  const ledgerRows = (await pg.query(`select debit::numeric::float8 as d, credit::numeric::float8 as c from customer_ledger_entries where customer_id=$1 order by created_at asc`, [custId])).rows;
  let running = 0;
  for (const r of ledgerRows) running += r.d - r.c;
  assert.equal(running, 8000, "Customer running balance must equal 8,000 (10k - 4k + 5k - 3k)");
  console.log("PASS: Customer running balance verified: 0 -> 6,000 -> 11,000 -> 8,000");

  // 35: Supplier payment without purchaseId (v_purchase fix)
  await pg.query(`select rpc_record_supplier_payment($1::jsonb)`, [JSON.stringify({
    supplierId: supId,
    purchaseId: null,
    amount: 2000,
    method: "cash",
    paidAt: "2026-12-24",
    idempotencyKey: "v6-sup-pay-2k",
  })]);
  console.log("PASS: Supplier payment without purchaseId succeeded");

  console.log("\nALL V6 E2E TESTS PASSED SUCCESSFULLY.");
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
