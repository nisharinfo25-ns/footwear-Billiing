import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const dir = process.cwd();
const dataDir = path.join(os.tmpdir(), `fw-v5-mand-${crypto.randomUUID()}`);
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

  const compRes = await pg.query(`insert into companies(name) values ('Mandatory Inventory Test Co') returning id`);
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

  // Initial Inventory: 100 pairs (Size 8: 40, Size 9: 30, Size 10: 30)
  const p1 = await pg.query(
    `insert into products(company_id, article_number, name, category, hsn_code, mrp, wholesale_rate, purchase_rate, gst_rate)
     values ($1,'8821','WALKAROO SANDAL','Men','6402',699,400,250,12) returning id`,
    [companyId],
  );
  const p1Id = p1.rows[0].id;
  const v8821 = {};
  for (const [sz, qty] of [["8", 40], ["9", 30], ["10", 30]]) {
    const v = await pg.query(
      `insert into product_variants(product_id, company_id, sku, size, colour, mrp, wholesale_rate, purchase_rate, stock_quantity)
       values ($1,$2,$3,$4,'Black',699,400,250,$5) returning id`,
      [p1Id, companyId, `8821-BLK-${sz}`, sz, qty],
    );
    v8821[sz] = v.rows[0].id;
  }
  const getTotal = async () => (await pg.query(`select sum(stock_quantity)::int as t from product_variants where product_id=$1`, [p1Id])).rows[0].t;
  assert.equal(await getTotal(), 100, "Initial Inventory must be 100 pairs");
  console.log("1. Initial Inventory = 100 pairs");

  // 2. Purchase: 75 pairs (pass variantId: null for Size 9 to prove V5 auto-resolution works!) -> Expected 175
  const purRes = await pg.query(`select rpc_save_purchase($1::jsonb) as r`, [JSON.stringify({
    idempotencyKey: "mand-pur-75",
    supplierName: "V5 Test Supplier",
    purchaseDate: "2026-12-24",
    supplyType: "none",
    paymentMode: "credit",
    paidAmount: 0,
    subtotal: 18750, taxableTotal: 18750, grandTotal: 18750, totalPairs: 75,
    items: [
      { productId: p1Id, variantId: v8821["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", hsnCode: "6402", quantity: 25, purchaseRate: 250, taxableAmount: 6250, lineTotal: 6250 },
      { productId: p1Id, variantId: null, articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "9", hsnCode: "6402", quantity: 25, purchaseRate: 250, taxableAmount: 6250, lineTotal: 6250 },
      { productId: p1Id, variantId: v8821["10"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "10", hsnCode: "6402", quantity: 25, purchaseRate: 250, taxableAmount: 6250, lineTotal: 6250 },
    ],
  })]);
  const purId = purRes.rows[0].r.id;
  assert.equal(await getTotal(), 175, "Purchase 75 pairs must update Inventory to 175");
  console.log("2. After Purchase (+75 pairs, incl. null variantId resolution) = 175 pairs");

  // 3. Manual Stock Entry: 25 pairs -> Expected 200
  await pg.query(`select rpc_save_manual_stock_entry($1::jsonb)`, [JSON.stringify({
    idempotencyKey: "mand-stk-25",
    entryDate: "2026-12-24",
    reason: "existing_physical",
    remarks: "Shelf count",
    items: [
      { productId: p1Id, variantId: v8821["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", quantity: 25, purchaseRate: 250 },
    ],
  })]);
  assert.equal(await getTotal(), 200, "Manual Stock Entry 25 pairs must update Inventory to 200");
  console.log("3. After Manual Stock Entry (+25 pairs) = 200 pairs");

  // 4. Sales Bill: 20 pairs -> Expected 180
  const cust = await pg.query(`insert into customers(company_id, name) values ($1,'Mandatory Buyer') returning id`, [companyId]);
  const saleRes = await pg.query(`select rpc_save_invoice($1::jsonb) as r`, [JSON.stringify({
    idempotencyKey: "mand-sale-20",
    status: "issued",
    billType: "sales_bill",
    invoiceDate: "2026-12-24",
    customer: { id: cust.rows[0].id, name: "Mandatory Buyer" },
    supplyType: "intra",
    paymentType: "cash", paymentStatus: "paid",
    amountReceived: 8000, balanceDue: 0,
    subtotal: 8000, discountTotal: 0, taxableTotal: 8000, gstTotal: 0, grandTotal: 8000,
    items: [{ productId: p1Id, variantId: v8821["8"], description: "WALKAROO SANDAL", articleNumber: "8821", size: "8", colour: "Black", quantity: 20, baseQuantity: 20, rate: 400, taxableAmount: 8000, lineTotal: 8000 }],
  })]);
  const saleId = saleRes.rows[0].r.id;
  assert.equal(await getTotal(), 180, "Sales Bill 20 pairs must update Inventory to 180");
  console.log("4. After Sales Bill (-20 pairs) = 180 pairs");

  // 5. Purchase Return: 10 pairs -> Expected 170
  const pItem = (await pg.query(`select id from purchase_items where purchase_id=$1 and variant_id=$2 limit 1`, [purId, v8821["10"]])).rows[0].id;
  await pg.query(`select rpc_create_purchase_return($1::jsonb)`, [JSON.stringify({
    purchaseId: purId,
    returnDate: "2026-12-24",
    reason: "Defective pair",
    idempotencyKey: "mand-pret-10",
    items: [{ purchaseItemId: pItem, variantId: v8821["10"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "10", quantity: 10, rate: 250, gstRate: 0, taxableAmount: 2500, gstAmount: 0, lineTotal: 2500 }],
  })]);
  assert.equal(await getTotal(), 170, "Purchase Return 10 pairs must update Inventory to 170");
  console.log("5. After Purchase Return (-10 pairs) = 170 pairs");

  // 6. Sellable Sales Return: 5 pairs -> Expected Final Inventory 175
  const sItem = (await pg.query(`select id from invoice_items where invoice_id=$1 limit 1`, [saleId])).rows[0].id;
  await pg.query(`select rpc_create_sales_return($1::jsonb)`, [JSON.stringify({
    invoiceId: saleId,
    returnDate: "2026-12-24",
    reason: "Size exchange",
    idempotencyKey: "mand-sret-5",
    items: [{ invoiceItemId: sItem, variantId: v8821["8"], articleNumber: "8821", productName: "WALKAROO SANDAL", colour: "Black", size: "8", quantity: 5, isDamaged: false, rate: 400, gstRate: 0, taxableAmount: 2000, gstAmount: 0, lineTotal: 2000 }],
  })]);
  assert.equal(await getTotal(), 175, "Sellable Sales Return 5 pairs must update Final Inventory to 175");
  console.log("6. After Sellable Sales Return (+5 pairs) = 175 pairs (FINAL VERIFIED)");

  console.log("\nMANDATORY END-TO-END INVENTORY TEST PASSED: 100 -> 175 -> 200 -> 180 -> 170 -> 175.");
} finally {
  await pg.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
