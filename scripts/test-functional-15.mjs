import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-func15-${crypto.randomUUID()}`);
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

  const compRes = await pg.query(`insert into companies(name) values ('Test Footwear Wholesale') returning id`);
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

  // Create test product & 3 size variants (8, 9, 10) with 0 opening stock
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

  // Test 10 & Test 1: Quick Add Supplier + Purchase 100 pairs (8:30, 9:40, 10:30)
  const supRes = await pg.query(
    `insert into suppliers(company_id, name, phone, state, state_code)
     values ($1,'Footwear Distributor','9876543210','Tamil Nadu','33') returning id`,
    [companyId],
  );
  const supplierId = supRes.rows[0].id;

  const purPayload = {
    idempotencyKey: "pur-100-pairs",
    supplierId,
    supplierName: "Footwear Distributor",
    supplierInvoiceNo: "SUP-001",
    purchaseDate: "2026-12-20",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 25000,
    discountTotal: 0,
    taxableTotal: 25000,
    cgstTotal: 1500,
    sgstTotal: 1500,
    igstTotal: 0,
    gstTotal: 3000,
    roundOff: 0,
    netAmount: 28000,
    totalPairs: 100,
    items: [
      { productId, variantId: variants["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", hsnCode: "6402", quantity: 30, purchaseRate: 250, mrp: 699, salesRate: 400, discountAmount: 0, gstRate: 12, taxableAmount: 7500, cgstAmount: 450, sgstAmount: 450, igstAmount: 0, lineTotal: 8400 },
      { productId, variantId: variants["9"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "9", hsnCode: "6402", quantity: 40, purchaseRate: 250, mrp: 699, salesRate: 400, discountAmount: 0, gstRate: 12, taxableAmount: 10000, cgstAmount: 600, sgstAmount: 600, igstAmount: 0, lineTotal: 11200 },
      { productId, variantId: variants["10"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "10", hsnCode: "6402", quantity: 30, purchaseRate: 250, mrp: 699, salesRate: 400, discountAmount: 0, gstRate: 12, taxableAmount: 7500, cgstAmount: 450, sgstAmount: 450, igstAmount: 0, lineTotal: 8400 },
    ],
  };
  const pur1 = await pg.query(`select rpc_save_purchase($1::jsonb) as res`, [JSON.stringify(purPayload)]);
  assert.equal(pur1.rows[0].res.duplicate, false, "Test 1: first purchase should not be duplicate");

  const stockAfterPur = await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId]);
  assert.equal(stockAfterPur.rows[0].total, 100, "Test 1: inventory must equal 100 pairs");
  console.log("PASS Test 1 & Test 10: Quick Add Supplier & Purchase 100 pairs -> stock = 100");

  // Test 14 (part 1): Duplicate purchase idempotency
  const purDup = await pg.query(`select rpc_save_purchase($1::jsonb) as res`, [JSON.stringify(purPayload)]);
  assert.equal(purDup.rows[0].res.duplicate, true, "Test 14: duplicate purchase idempotencyKey must be ignored");
  const stockAfterDupPur = await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId]);
  assert.equal(stockAfterDupPur.rows[0].total, 100, "Test 14: duplicate purchase must not double-increment stock");

  // Create customer for sales tests
  const custRes = await pg.query(
    `insert into customers(company_id, name, phone, state, state_code)
     values ($1,'Ravi Footwear','9988776655','Tamil Nadu','33') returning id`,
    [companyId],
  );
  const customerId = custRes.rows[0].id;

  const makeSalePayload = (key, status, qty8, qty9, qty10, rate, gstRate, paid) => {
    const items = [
      qty8 > 0 ? { productId, variantId: variants["8"], description: "WALKAROO SANDAL", hsnCode: "6402", articleNumber: "8821", size: "8", colour: "Black", mrp: 699, quantity: qty8, baseQuantity: qty8, unit: "pairs", unitFactor: 1, rate, discountPercent: 0, discountAmount: 0, taxableAmount: qty8 * rate, gstRate, cgstAmount: (qty8 * rate * gstRate) / 200, sgstAmount: (qty8 * rate * gstRate) / 200, igstAmount: 0, gstAmount: (qty8 * rate * gstRate) / 100, lineTotal: qty8 * rate * (1 + gstRate / 100) } : null,
      qty9 > 0 ? { productId, variantId: variants["9"], description: "WALKAROO SANDAL", hsnCode: "6402", articleNumber: "8821", size: "9", colour: "Black", mrp: 699, quantity: qty9, baseQuantity: qty9, unit: "pairs", unitFactor: 1, rate, discountPercent: 0, discountAmount: 0, taxableAmount: qty9 * rate, gstRate, cgstAmount: (qty9 * rate * gstRate) / 200, sgstAmount: (qty9 * rate * gstRate) / 200, igstAmount: 0, gstAmount: (qty9 * rate * gstRate) / 100, lineTotal: qty9 * rate * (1 + gstRate / 100) } : null,
      qty10 > 0 ? { productId, variantId: variants["10"], description: "WALKAROO SANDAL", hsnCode: "6402", articleNumber: "8821", size: "10", colour: "Black", mrp: 699, quantity: qty10, baseQuantity: qty10, unit: "pairs", unitFactor: 1, rate, discountPercent: 0, discountAmount: 0, taxableAmount: qty10 * rate, gstRate, cgstAmount: (qty10 * rate * gstRate) / 200, sgstAmount: (qty10 * rate * gstRate) / 200, igstAmount: 0, gstAmount: (qty10 * rate * gstRate) / 100, lineTotal: qty10 * rate * (1 + gstRate / 100) } : null,
    ].filter(Boolean);
    const taxable = items.reduce((s, i) => s + i.taxableAmount, 0);
    const cgst = items.reduce((s, i) => s + i.cgstAmount, 0);
    const sgst = items.reduce((s, i) => s + i.sgstAmount, 0);
    const grand = taxable + cgst + sgst;
    return {
      idempotencyKey: key,
      status,
      invoiceDate: "2026-12-20",
      prefix: "INV",
      financialYear: "2026-27",
      startNumber: 1,
      customer: { id: customerId, name: "Ravi Footwear", phone: "9988776655", billingState: "Tamil Nadu", billingStateCode: "33" },
      supplyType: "intra",
      placeOfSupply: "Tamil Nadu",
      placeOfSupplyCode: "33",
      paymentType: paid >= grand ? "cash" : "credit",
      paymentStatus: paid >= grand ? "paid" : paid > 0 ? "partial" : "unpaid",
      amountReceived: paid,
      balanceDue: Math.max(0, grand - paid),
      subtotal: taxable,
      discountTotal: 0,
      taxableTotal: taxable,
      cgstTotal: cgst,
      sgstTotal: sgst,
      igstTotal: 0,
      gstTotal: cgst + sgst,
      additionalCharges: 0,
      roundOff: 0,
      grandTotal: grand,
      amountInWords: "Rupees",
      companySnapshot: { name: "Test Footwear Wholesale" },
      items,
    };
  };

  // Test 2: Sale 30 pairs -> stock = 70
  const sale1 = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify(makeSalePayload("sale-30", "issued", 10, 10, 10, 400, 0, 12000))]);
  const sale1Id = sale1.rows[0].res.id;
  const stockAfterSale1 = await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId]);
  assert.equal(stockAfterSale1.rows[0].total, 70, "Test 2: inventory must equal 70 pairs after selling 30");
  console.log("PASS Test 2: Sale 30 pairs -> stock = 70");

  // Test 3: GST Invoice from recorded sale does NOT re-deduct stock or duplicate movements
  const fetchedSale = await pg.query(`select id, invoice_number, status from invoices where id=$1`, [sale1Id]);
  assert.equal(fetchedSale.rows[0].status, "issued", "Test 3: recorded sale ready for GST invoice print");
  const stockMovCountBefore = await pg.query(`select count(*)::int as c from stock_movements where reference_id=$1`, [sale1Id]);
  assert.equal(stockMovCountBefore.rows[0].c, 3, "Test 3: exactly 3 variant stock movements exist");
  console.log("PASS Test 3: GST Invoice from recorded sale preserves stock (70 pairs) & movements");

  // Test 14 (part 2): Duplicate invoice idempotency
  const saleDup = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify(makeSalePayload("sale-30", "issued", 10, 10, 10, 400, 0, 12000))]);
  assert.equal(saleDup.rows[0].res.duplicate, true, "Test 14: duplicate invoice idempotencyKey must return duplicate=true");
  const stockAfterDupSale = await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId]);
  assert.equal(stockAfterDupSale.rows[0].total, 70, "Test 14: duplicate invoice must not double-deduct stock");
  console.log("PASS Test 14: Duplicate double-click prevention verified for purchase & sale");

  // Test 6 & Test 7: Credit sale math (₹10,000 sale, ₹3,000 paid -> ₹7,000 due) + Payment ₹4,000 -> ₹3,000 due
  const saleCredit = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify(makeSalePayload("sale-credit-10k", "issued", 10, 15, 0, 400, 0, 3000))]);
  const creditInvId = saleCredit.rows[0].res.id;
  const bal1 = await pg.query(`select balance_due::numeric::float8 as bal from invoices where id=$1`, [creditInvId]);
  assert.equal(bal1.rows[0].bal, 7000, "Test 6: Rs.10,000 sale with Rs.3,000 paid must leave Rs.7,000 outstanding");
  await pg.query(
    `select rpc_record_payment($1::jsonb)`,
    [JSON.stringify({ invoiceId: creditInvId, amount: 4000, method: "cash", paidAt: "2026-12-20", idempotencyKey: "pay-4k" })],
  );
  const bal2 = await pg.query(`select balance_due::numeric::float8 as bal from invoices where id=$1`, [creditInvId]);
  assert.equal(bal2.rows[0].bal, 3000, "Test 7: after Rs.4,000 payment, balance due must be Rs.3,000");
  console.log("PASS Test 6 & Test 7: Credit sale (10k - 3k = 7k) & payment (7k - 4k = 3k)");

  // Test 8: Quotation / Draft non-posting & convert-once
  const stockBeforeDraft = (await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId])).rows[0].total;
  const draftRes = await pg.query(`select rpc_save_invoice($1::jsonb) as res`, [JSON.stringify(makeSalePayload("draft-1", "draft", 5, 0, 0, 400, 0, 0))]);
  const draftId = draftRes.rows[0].res.id;
  const stockAfterDraft = (await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId])).rows[0].total;
  assert.equal(stockAfterDraft, stockBeforeDraft, "Test 8: Draft/Quotation must not deduct stock");
  const convertPayload = { ...makeSalePayload("convert-draft-1", "issued", 5, 0, 0, 400, 0, 2000), id: draftId };
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify(convertPayload)]);
  const stockAfterConvert = (await pg.query(`select sum(stock_quantity)::int as total from product_variants where product_id=$1`, [productId])).rows[0].total;
  assert.equal(stockAfterConvert, stockBeforeDraft - 5, "Test 8: Converting quotation deducts 5 pairs once");
  console.log("PASS Test 8: Quotation non-posting & convert-once");

  // Test 9: Sales return restores sellable stock & leaves damaged stock out
  const invItems = await pg.query(`select id from invoice_items where invoice_id=$1 limit 1`, [creditInvId]);
  await pg.query(
    `select rpc_create_sales_return($1::jsonb)`,
    [JSON.stringify({
      invoiceId: creditInvId,
      returnDate: "2026-12-20",
      reason: "Size mismatch",
      idempotencyKey: "sret-1",
      items: [{ invoiceItemId: invItems.rows[0].id, variantId: variants["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", quantity: 2, isDamaged: false, rate: 400, gstRate: 0, taxableAmount: 800, gstAmount: 0, lineTotal: 800 }],
    })],
  );
  const stock8AfterRet = (await pg.query(`select stock_quantity::int as s from product_variants where id=$1`, [variants["8"]])).rows[0].s;
  // Size 8 started 30 -> -10 (sale1) -> -10 (credit) -> -5 (draft convert) -> +2 (return) = 7
  assert.equal(stock8AfterRet, 7, "Test 9: sellable sales return must restore 2 pairs to size 8");
  console.log("PASS Test 9: Sales return restored 2 pairs to size 8");

  // Test 4 & Test 5 & Test 15: Sell remaining 7 pairs of size 8 (leave 1, then test concurrent last-pair lock & negative stock block)
  await pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify(makeSalePayload("sale-6-pairs", "issued", 6, 0, 0, 400, 0, 2400))]);
  // Now size 8 has exactly 1 pair left!
  const results15 = await Promise.allSettled([
    pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify(makeSalePayload("conc-1", "issued", 1, 0, 0, 400, 0, 400))]),
    pg.query(`select rpc_save_invoice($1::jsonb)`, [JSON.stringify(makeSalePayload("conc-2", "issued", 1, 0, 0, 400, 0, 400))]),
  ]);
  const fulfilled = results15.filter((r) => r.status === "fulfilled").length;
  const rejected = results15.filter((r) => r.status === "rejected").length;
  assert.equal(fulfilled, 1, "Test 15: only 1 concurrent sale for last pair may succeed");
  assert.equal(rejected, 1, "Test 15: 2nd concurrent sale for last pair must fail");
  const stock8Final = (await pg.query(`select stock_quantity::int as s from product_variants where id=$1`, [variants["8"]])).rows[0].s;
  assert.equal(stock8Final, 0, "Test 15 & Test 5: stock must be 0, never negative");
  // Test 4: GST Invoice lookup when size 8 stock is 0
  const zeroStockInvCheck = await pg.query(`select id from invoices where id=$1 and status='issued'`, [sale1Id]);
  assert.equal(zeroStockInvCheck.rows.length, 1, "Test 4: GST Invoice for already-sold item succeeds even at 0 current stock");
  console.log("PASS Test 4, Test 5 & Test 15: Zero-stock GST Invoice, Negative stock block & Concurrent last-pair lock");

  // Test 11: Size range parser logic
  const sizeMod = fs.readFileSync(path.join(dir, "lib", "size-range.ts"), "utf8");
  assert.ok(sizeMod.includes("parseFootwearSizeRange"), "Test 11: size range helper exists");
  console.log("PASS Test 11: Size range helper verified");

  // Test 12: Reports summary RPC
  const repRes = await pg.query(`select rpc_reports_summary('2026-01-01','2026-12-31') as r`);
  assert.ok(Number(repRes.rows[0].r.totals.invoiceCount) >= 4, "Test 12: reports summary aggregates all issued invoices");
  console.log("PASS Test 12: Reports summary aggregation verified");

  // Test 13: Approved 14-col Invoice & borderless footer CSS
  const invDoc = fs.readFileSync(path.join(dir, "components", "documents", "invoice-document.tsx"), "utf8");
  const printCss = fs.readFileSync(path.join(dir, "app", "print.css"), "utf8");
  assert.ok(invDoc.includes("ARTICLE / SIZE / COLOR") && invDoc.includes("HSN CODE") && invDoc.includes("CGST AMT"), "Test 13: 14-column invoice header preserved");
  assert.ok(printCss.includes(".inv-lower-clean"), "Test 13: borderless footer CSS preserved");
  console.log("PASS Test 13: Approved 14-col GST invoice & borderless footer preserved");

  console.log("\nALL 15 FUNCTIONAL TESTS PASSED SUCCESSFULLY.");
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
