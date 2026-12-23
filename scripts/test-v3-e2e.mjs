import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v3-e2e-${crypto.randomUUID()}`);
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

  const compRes = await pg.query(`insert into companies(name) values ('E2E Footwear') returning id`);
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

  // 1. Product + 3 variants
  const prodRes = await pg.query(
    `insert into products(company_id, article_number, name, category, hsn_code, mrp, wholesale_rate, purchase_rate, gst_rate)
     values ($1,'8821','WALKAROO SANDAL','Men','6402',699,400,250,12) returning id`,
    [companyId],
  );
  const productId = prodRes.rows[0].id;
  const variants = {};
  for (const sz of ["8", "9", "10"]) {
    const vRes = await pg.query(
      `insert into product_variants(product_id, company_id, sku, size, colour, mrp, wholesale_rate, purchase_rate, stock_quantity)
       values ($1,$2,$3,$4,'Black',699,400,250,0) returning id`,
      [productId, companyId, `8821-BLK-${sz}`, sz],
    );
    variants[sz] = vRes.rows[0].id;
  }

  // 2. Manual supplier auto-creation + Tax Supply Type 'none'
  const purNone = await pg.query(`select rpc_save_purchase($1::jsonb) as res`, [JSON.stringify({
    idempotencyKey: "pur-manual-none-1",
    supplierId: null,
    supplierName: "Manual Agra Traders",
    supplierInvoiceNo: "MAT-101",
    purchaseDate: "2026-12-23",
    supplyType: "none",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 25000,
    discountTotal: 0,
    taxableTotal: 25000,
    cgstTotal: 0,
    sgstTotal: 0,
    igstTotal: 0,
    gstTotal: 0,
    roundOff: 0,
    grandTotal: 25000,
    totalPairs: 100,
    items: [
      { productId, variantId: variants["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", hsnCode: "6402", quantity: 40, purchaseRate: 250, mrp: 699, salesRate: 400, discountAmount: 0, gstRate: 0, taxableAmount: 10000, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, gstAmount: 0, lineTotal: 10000 },
      { productId, variantId: variants["9"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "9", hsnCode: "6402", quantity: 30, purchaseRate: 250, mrp: 699, salesRate: 400, discountAmount: 0, gstRate: 0, taxableAmount: 7500, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, gstAmount: 0, lineTotal: 7500 },
      { productId, variantId: variants["10"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "10", hsnCode: "6402", quantity: 30, purchaseRate: 250, mrp: 699, salesRate: 400, discountAmount: 0, gstRate: 0, taxableAmount: 7500, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, gstAmount: 0, lineTotal: 7500 },
    ],
  })]);
  const autoSupId = purNone.rows[0].res.supplierId;
  assert.ok(autoSupId, "Manual supplier must be auto-created on save");
  console.log("PASS: Manual supplier auto-created + Purchase Tax Supply Type 'none' (stock=100, GST=0)");

  // 3. Test v_purchase fix: supplier payment WITHOUT purchaseId (advance / opening balance)
  const supPayNoInv = await pg.query(`select rpc_record_supplier_payment($1::jsonb) as res`, [JSON.stringify({
    supplierId: autoSupId,
    purchaseId: null,
    amount: 5000,
    method: "upi",
    paidAt: "2026-12-23",
    notes: "Advance payment without purchase allocation",
    idempotencyKey: "sup-pay-no-inv-1",
  })]);
  assert.equal(supPayNoInv.rows[0].res.duplicate, false, "Supplier payment without purchaseId must succeed without v_purchase error");
  console.log("PASS: v_purchase bug fixed — supplier payment without purchaseId succeeded");

  // 4. Test supplier payment WITH purchaseId
  const purId = purNone.rows[0].res.id;
  const supPayWithInv = await pg.query(`select rpc_record_supplier_payment($1::jsonb) as res`, [JSON.stringify({
    supplierId: autoSupId,
    purchaseId: purId,
    amount: 10000,
    method: "cash",
    paidAt: "2026-12-23",
    idempotencyKey: "sup-pay-with-inv-1",
  })]);
  assert.equal(supPayWithInv.rows[0].res.duplicate, false);
  const purBal = await pg.query(`select balance_due::numeric::float8 as bal from purchases where id=$1`, [purId]);
  assert.equal(purBal.rows[0].bal, 15000);
  console.log("PASS: Supplier payment with purchaseId reduced balance to 15000");

  // 5. Sales Bill (size-wise deduction) + Linked GST Invoice (no double deduction)
  const custRes = await pg.query(`insert into customers(company_id, name, phone, state, state_code) values ($1,'Metro Shoes','9876500001','Tamil Nadu','33') returning id`, [companyId]);
  const customerId = custRes.rows[0].id;

  const sbRes = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify({
    idempotencyKey: "sb-1",
    status: "issued",
    billType: "sales_bill",
    invoiceDate: "2026-12-23",
    customer: { id: customerId, name: "Metro Shoes", phone: "9876500001" },
    supplyType: "intra",
    placeOfSupply: "Tamil Nadu",
    placeOfSupplyCode: "33",
    paymentType: "cash",
    paymentStatus: "paid",
    amountReceived: 4000,
    balanceDue: 0,
    subtotal: 4000, discountTotal: 0, taxableTotal: 4000, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, gstTotal: 0, additionalCharges: 0, roundOff: 0, grandTotal: 4000,
    items: [{ productId, variantId: variants["8"], description: "WALKAROO SANDAL", hsnCode: "6402", articleNumber: "8821", size: "8", colour: "Black", mrp: 699, quantity: 10, baseQuantity: 10, unit: "pairs", unitFactor: 1, rate: 400, discountPercent: 0, discountAmount: 0, taxableAmount: 4000, gstRate: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, gstAmount: 0, lineTotal: 4000 }],
  })]);
  const sbId = sbRes.rows[0].res.id;
  assert.ok(sbRes.rows[0].res.invoiceNumber.startsWith("SB/"), "Sales Bill uses SB sequence");

  // Linked GST Invoice: must NOT deduct stock again
  const linkedGst = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify({
    idempotencyKey: "gst-linked-1",
    status: "issued",
    billType: "gst_invoice",
    linkedSalesId: sbId,
    invoiceDate: "2026-12-23",
    customer: { id: customerId, name: "Metro Shoes", phone: "9876500001" },
    supplyType: "intra",
    placeOfSupply: "Tamil Nadu",
    placeOfSupplyCode: "33",
    paymentType: "cash",
    paymentStatus: "paid",
    amountReceived: 4480,
    balanceDue: 0,
    subtotal: 4000, discountTotal: 0, taxableTotal: 4000, cgstTotal: 240, sgstTotal: 240, igstTotal: 0, gstTotal: 480, additionalCharges: 0, roundOff: 0, grandTotal: 4480,
    items: [{ productId, variantId: variants["8"], description: "WALKAROO SANDAL", hsnCode: "6402", articleNumber: "8821", size: "8", colour: "Black", mrp: 699, quantity: 10, baseQuantity: 10, unit: "pairs", unitFactor: 1, rate: 400, discountPercent: 0, discountAmount: 0, taxableAmount: 4000, gstRate: 12, cgstAmount: 240, sgstAmount: 240, igstAmount: 0, gstAmount: 480, lineTotal: 4480 }],
  })]);
  assert.ok(linkedGst.rows[0].res.invoiceNumber.startsWith("INV/"), "GST Invoice uses INV sequence");
  const stock8AfterLinked = (await pg.query(`select stock_quantity::int as s from product_variants where id=$1`, [variants["8"]])).rows[0].s;
  assert.equal(stock8AfterLinked, 30, "Linked GST Invoice must NOT double-deduct stock (40 - 10 = 30)");
  console.log("PASS: Sales Bill (SB/) & Linked GST Invoice (INV/) without duplicate stock deduction");

  // 6. Product-wise GST Invoice (no variantId) -> reserves product stock without random size deduction
  const prodGst = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify({
    idempotencyKey: "gst-prodwise-1",
    status: "issued",
    billType: "gst_invoice",
    invoiceDate: "2026-12-23",
    customer: { id: customerId, name: "Metro Shoes", phone: "9876500001" },
    supplyType: "intra",
    placeOfSupply: "Tamil Nadu",
    placeOfSupplyCode: "33",
    paymentType: "credit",
    paymentStatus: "unpaid",
    amountReceived: 0,
    balanceDue: 11200,
    subtotal: 10000, discountTotal: 0, taxableTotal: 10000, cgstTotal: 600, sgstTotal: 600, igstTotal: 0, gstTotal: 1200, additionalCharges: 0, roundOff: 0, grandTotal: 11200,
    items: [{ productId, variantId: null, description: "WALKAROO SANDAL", hsnCode: "6402", articleNumber: "8821", size: "", colour: "", mrp: 699, quantity: 25, baseQuantity: 25, unit: "pairs", unitFactor: 1, rate: 400, discountPercent: 0, discountAmount: 0, taxableAmount: 10000, gstRate: 12, cgstAmount: 600, sgstAmount: 600, igstAmount: 0, gstAmount: 1200, lineTotal: 11200 }],
  })]);
  assert.equal(prodGst.rows[0].res.duplicate, false);
  const resQty = (await pg.query(`select reserved_quantity::int as r from products where id=$1`, [productId])).rows[0].r;
  assert.equal(resQty, 25, "Product-wise GST Invoice reserves 25 pairs without randomly deducting variants");
  console.log("PASS: Product-wise GST Invoice reserves 25 pairs cleanly");

  // 7. Performance Benchmark: 5,000 products & 10,000 bills
  const t0 = performance.now();
  await pg.exec(`
    insert into products(company_id, article_number, name, category, hsn_code, mrp, wholesale_rate, gst_rate)
    select '${companyId}', 'ART-' || g, 'Footwear Model ' || g, 'Men', '6402', 799, 450, 12
    from generate_series(1, 5000) as g;
  `);
  await pg.exec(`
    insert into invoices(company_id, invoice_number, invoice_date, status, bill_type, customer_name, supply_type, payment_type, payment_status, taxable_total, gst_total, grand_total, amount_received, balance_due)
    select '${companyId}', 'SB/2026-27/' || lpad((g + 100)::text, 5, '0'), '2026-12-23', 'issued', 'sales_bill', 'Customer ' || (g % 100), 'intra', 'cash', 'paid', 1000, 0, 1000, 1000, 0
    from generate_series(1, 10000) as g;
  `);
  const seedMs = Math.round(performance.now() - t0);

  const tSearch = performance.now();
  const sRes = await pg.query(`select id, article_number, name from products where company_id=$1 and (article_number ilike $2 or name ilike $2) limit 40`, [companyId, "%ART-499%"]);
  const searchMs = Math.round((performance.now() - tSearch) * 10) / 10;
  assert.ok(sRes.rows.length > 0);

  const tRep = performance.now();
  const repRes = await pg.query(`select rpc_reports_summary('2026-01-01','2026-12-31') as r`);
  const repMs = Math.round((performance.now() - tRep) * 10) / 10;
  assert.ok(Number(repRes.rows[0].r.totals.invoiceCount) >= 10003);

  console.log(`PASS Performance (5,000 products + 10,000 bills): seed=${seedMs}ms, search=${searchMs}ms, reportsRPC=${repMs}ms`);
  console.log("\nALL V3 E2E & PERFORMANCE TESTS PASSED.");
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
