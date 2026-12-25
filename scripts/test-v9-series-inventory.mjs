import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v9-cat-${crypto.randomUUID()}`);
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
  ]) {
    await db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  }

  await db.exec(`
    insert into public.companies (id, name, is_demo, active) values ('${COMPANY_ID}', 'Test Footwear Co', false, true);
    insert into public.company_settings (company_id, state_code, invoice_prefix, financial_year) values ('${COMPANY_ID}', '33', 'SB', '2026-27');
    insert into public.profiles (id, company_id, email, full_name, role, active) values ('${ADMIN_ID}', '${COMPANY_ID}', 'test-admin@footwear.local', 'Admin', 'admin', true);
  `);

  // Create Catalogue A: Article 1221, Black, Series 7*10 (10 pairs each = 40 pairs) @ Pur 200, Sell 250
  await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v9-cat-a",
      status: "recorded",
      supplierName: "Metro Footwear",
      purchaseDate: "2026-06-01",
      supplyType: "none",
      paymentMode: "cash",
      totalPairs: 40,
      subtotal: 8000,
      grandTotal: 8000,
      paidAmount: 3000,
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

  // Create Catalogue B: Article 1221, Black, Series 8*10 (20 pairs each = 60 pairs) @ Pur 220, Sell 280
  await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v9-cat-b",
      status: "recorded",
      supplierName: "Metro Footwear",
      purchaseDate: "2026-06-02",
      supplyType: "none",
      paymentMode: "credit",
      totalPairs: 60,
      subtotal: 13200,
      grandTotal: 13200,
      paidAmount: 0,
      items: ["8", "9", "10"].map((sz) => ({
        articleNumber: "1221",
        productName: "Walkaro Slipper",
        colour: "Black",
        size: sz,
        sizeSeries: "8*10",
        seriesSizes: ["8", "9", "10"],
        quantity: 20,
        purchaseRate: 220,
        salesRate: 280,
        mrp: 449,
        gstRate: 0,
        taxableAmount: 4400,
        lineTotal: 4400,
      })),
    }),
  ]);

  // Verify independent stock before billing: Catalogue A = 40, Catalogue B = 60, Total = 100
  const beforeVars = await db.query(
    `select size_series, sum(stock_quantity)::numeric::float8 as qty
       from public.product_variants where company_id=$1 group by size_series order by size_series`,
    [COMPANY_ID],
  );
  assert.deepEqual(beforeVars.rows, [
    { size_series: "7*10", qty: 40 },
    { size_series: "8*10", qty: 60 },
  ]);

  // Fetch Catalogue A & B variant IDs and verify repeated selection (1221 7*10 added 3x -> 12 pairs, 1221 8*10 -> 3 pairs = 15 total pairs)
  const catAVars = await db.query(
    `select id, product_id, size from public.product_variants where company_id=$1 and size_series='7*10' order by size::int`,
    [COMPANY_ID],
  );
  const catBVars = await db.query(
    `select id, product_id, size from public.product_variants where company_id=$1 and size_series='8*10' order by size::int`,
    [COMPANY_ID],
  );
  assert.equal(catAVars.rows.length, 4);
  assert.equal(catBVars.rows.length, 3);

  await db.query(`select public.rpc_save_invoice($1::jsonb)`, [
    JSON.stringify({
      idempotencyKey: "v9-bill-b",
      status: "issued",
      billType: "sales_bill",
      invoiceDate: "2026-06-03",
      paymentType: "cash",
      subtotal: 3840,
      grandTotal: 3840,
      amountReceived: 3840,
      balanceDue: 0,
      customer: { name: "Ravi Traders" },
      items: [
        {
          productId: catAVars.rows[0].product_id,
          variantId: catAVars.rows[0].id,
          description: "Walkaro Slipper",
          hsnCode: "6402",
          articleNumber: "1221",
          size: "7*10",
          colour: "Black",
          quantity: 12,
          unitFactor: 1,
          baseQuantity: 12,
          rate: 250,
          lineTotal: 3000,
          sizeAllocations: catAVars.rows.map((r) => ({ variantId: r.id, size: r.size, quantity: 3 })),
        },
        {
          productId: catBVars.rows[0].product_id,
          variantId: catBVars.rows[0].id,
          description: "Walkaro Slipper",
          hsnCode: "6402",
          articleNumber: "1221",
          size: "8*10",
          colour: "Black",
          quantity: 3,
          unitFactor: 1,
          baseQuantity: 3,
          rate: 280,
          lineTotal: 840,
          sizeAllocations: catBVars.rows.map((r) => ({ variantId: r.id, size: r.size, quantity: 1 })),
        },
      ],
    }),
  ]);

  // Verify Catalogue A = 28 (40 - 12), Catalogue B = 57 (60 - 3), Total Inventory = 85, and HSN = 6402 preserved!
  const afterVars = await db.query(
    `select size_series, sum(stock_quantity)::numeric::float8 as qty
       from public.product_variants where company_id=$1 group by size_series order by size_series`,
    [COMPANY_ID],
  );
  assert.deepEqual(afterVars.rows, [
    { size_series: "7*10", qty: 28 },
    { size_series: "8*10", qty: 57 },
  ]);

  const hsnCheck = await db.query(`select distinct hsn_code from public.invoice_items where company_id=$1`, [COMPANY_ID]);
  assert.equal(hsnCheck.rows[0].hsn_code, "6402");

  // Verify exact Bill History & Quotation History projections used in BillingPage and /api/invoices
  const billHistCheck = await db.query(
    `select id, invoice_number, invoice_date, customer_id, customer_name, customer_phone, customer_gstin, supply_type, payment_type, payment_status, status, subtotal, gst_total, grand_total, amount_received, balance_due, notes, created_at
       from public.invoices where company_id=$1 and status <> 'draft' order by created_at desc limit 50`,
    [COMPANY_ID],
  );
  assert.equal(billHistCheck.rows.length, 1, "Bill History query must return the completed bill");
  assert.equal(Number(billHistCheck.rows[0].grand_total), 3840);

  const dashRes = await db.query(`select public.rpc_dashboard_summary('2026-06-03', '2026-05-20', 6) as d`);
  assert.equal(Number(dashRes.rows[0].d.totalStockPairs), 85);

  // Verify Article "0000" leading zeros preserved & 5 independent catalogues registered
  const zeroCatalogues = [
    { colour: "Black", series: "7*10", sizes: ["7", "8", "9", "10"] },
    { colour: "Black", series: "8*10", sizes: ["8", "9", "10"] },
    { colour: "Black", series: "6*9", sizes: ["6", "7", "8", "9"] },
    { colour: "Black", series: "11*12", sizes: ["11", "12"] },
    { colour: "Blue", series: "7*10", sizes: ["7", "8", "9", "10"] },
  ];
  for (let i = 0; i < zeroCatalogues.length; i++) {
    const cat = zeroCatalogues[i];
    await db.query(`select public.rpc_save_purchase($1::jsonb)`, [
      JSON.stringify({
        idempotencyKey: `v9-0000-${i}`,
        status: "recorded",
        supplierName: "Metro Footwear",
        purchaseDate: "2026-06-04",
        supplyType: "none",
        paymentMode: "credit",
        totalPairs: cat.sizes.length * 5,
        subtotal: cat.sizes.length * 1000,
        grandTotal: cat.sizes.length * 1000,
        paidAmount: 0,
        items: cat.sizes.map((sz) => ({
          articleNumber: "0000",
          productName: "Zero Series Slipper",
          colour: cat.colour,
          size: sz,
          sizeSeries: cat.series,
          seriesSizes: cat.sizes,
          quantity: 5,
          purchaseRate: 200,
          salesRate: 250 + i * 10,
          mrp: 399,
          gstRate: 0,
          taxableAmount: 1000,
          lineTotal: 1000,
        })),
      }),
    ]);
  }
  const zeroSeriesRows = await db.query(
    `select article_number, colour, size_series, selling_price::numeric::float8 as price
       from public.product_size_series where company_id=$1 and article_number='0000' order by colour, size_series`,
    [COMPANY_ID],
  );
  assert.equal(zeroSeriesRows.rows.length, 5, "All 5 catalogues for Article 0000 must be registered");
  assert.equal(zeroSeriesRows.rows[0].article_number, "0000", "Leading zeros must be preserved");

  // Mandatory Section 43: Supplier Payment without purchaseId (no v_purchase error) & all payment methods
  const supRow = await db.query(`select id from public.suppliers where company_id=$1 limit 1`, [COMPANY_ID]);
  const supId = supRow.rows[0].id;
  for (const method of ["cash", "upi", "bank_transfer", "cheque"]) {
    await db.query(`select public.rpc_record_supplier_payment($1::jsonb)`, [
      JSON.stringify({
        supplierId: supId,
        amount: 500,
        method,
        paidAt: "2026-06-05",
        reference: `TEST-${method}`,
        idempotencyKey: `v9-spay-${method}`,
      }),
    ]);
  }
  const spayCount = await db.query(`select count(*)::int as c from public.supplier_payments where company_id=$1 and supplier_id=$2 and source='manual'`, [COMPANY_ID, supId]);
  assert.equal(spayCount.rows[0].c, 4, "All 4 supplier payment methods must succeed without v_purchase or check constraint error");

  console.log("PASS V9: Independent Catalogue Inventory A(40) + B(60)=100 -> Bill [A:12 + B:3 = 15 pairs, HSN 6402] -> A(28) + B(57)=85, Article 0000 (5 catalogues), & Supplier Payment methods OK!");
} finally {
  await db.close();
}
