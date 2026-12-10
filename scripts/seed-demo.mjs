/**
 * Idempotent Demo Data Seed & Safe Cleanup Script
 * Creates exactly 50 unique footwear products (10 per category: Men's, Ladies', Boys', Girls', Kids'),
 * 10 fictional sample customers, and 5 fictional sample transporters.
 *
 * Usage:
 *   node scripts/seed-demo.mjs --base-url http://127.0.0.1:3100 --email <email> --password <password>
 *   node scripts/seed-demo.mjs --local-pglite
 *   node scripts/seed-demo.mjs --local-pglite --cleanup
 */

const CATEGORIES = [
  {
    category: "Men's Footwear",
    prefix: "DMN",
    sizes: ["7", "8", "9", "10"],
    items: [
      { name: "WalkPro Classic Leather Formal Oxford Shoes", type: "Formal shoes", colour: "Black", hsn: "6403", mrp: 1899, rate: 1250, gst: 18 },
      { name: "SprintX Breathable Mesh Running Sports Shoes", type: "Sports shoes", colour: "Navy Blue", hsn: "6404", mrp: 1499, rate: 980, gst: 5 },
      { name: "UrbanStep Canvas Lace-Up Casual Sneakers for Daily Wear", type: "Casual shoes", colour: "Olive", hsn: "6404", mrp: 999, rate: 640, gst: 5 },
      { name: "BreezeFit Cushioned EVA Outdoor Buckle Sandals", type: "Sandals", colour: "Brown", hsn: "6402", mrp: 699, rate: 430, gst: 5 },
      { name: "RelaxoGrip Ortho Soft-Sole Home Slippers", type: "Slippers", colour: "Grey", hsn: "6402", mrp: 399, rate: 245, gst: 5 },
      { name: "Heritage Kolhapuri Pattern Leatherette Chappal", type: "Chappals", colour: "Tan", hsn: "6403", mrp: 599, rate: 360, gst: 5 },
      { name: "AeroWave Lightweight Beach & Pool Flip-Flops", type: "Flip-flops", colour: "Charcoal", hsn: "6402", mrp: 299, rate: 175, gst: 5 },
      { name: "Executive Derby Slip-On Formal Office Shoes with Memory Foam Insole", type: "Formal shoes", colour: "Dark Brown", hsn: "6403", mrp: 2199, rate: 1420, gst: 18 },
      { name: "TrailBlaze High-Traction Turf Training Sports Shoes", type: "Sports shoes", colour: "Black/Red", hsn: "6404", mrp: 1699, rate: 1120, gst: 18 },
      { name: "StreetLoft Suede Slip-On Casual Loafers", type: "Casual shoes", colour: "Beige", hsn: "6405", mrp: 1199, rate: 790, gst: 5 },
    ],
  },
  {
    category: "Ladies' Footwear",
    prefix: "DLD",
    sizes: ["5", "6", "7", "8"],
    items: [
      { name: "GraceWalk Embroidered Festive Block Heel Sandals", type: "Sandals", colour: "Gold", hsn: "6402", mrp: 899, rate: 560, gst: 5 },
      { name: "FlexiStride Knit Slip-On Walking Sports Shoes", type: "Sports shoes", colour: "Peach", hsn: "6404", mrp: 1299, rate: 840, gst: 5 },
      { name: "BellaSoft Extra-Cushion Arch Support Ladies Chappal", type: "Chappals", colour: "Maroon", hsn: "6402", mrp: 449, rate: 275, gst: 5 },
      { name: "VelvetTouch Anti-Skid Bathroom & Indoor Slippers", type: "Slippers", colour: "Lavender", hsn: "6402", mrp: 349, rate: 210, gst: 5 },
      { name: "MetroChic Pointed-Toe Kitten Heel Formal Shoes for Office & Events", type: "Formal shoes", colour: "Black", hsn: "6403", mrp: 1599, rate: 1050, gst: 18 },
      { name: "SunWave Printed Summer Resort Flip-Flops", type: "Flip-flops", colour: "Coral", hsn: "6402", mrp: 279, rate: 165, gst: 5 },
      { name: "CloudStep White Platform Casual Sneakers", type: "Casual shoes", colour: "White", hsn: "6404", mrp: 1099, rate: 720, gst: 5 },
      { name: "AuraEthnic Metallic Cross-Strap Wedge Sandals", type: "Sandals", colour: "Rose Gold", hsn: "6402", mrp: 799, rate: 495, gst: 5 },
      { name: "SilkLine Comfort Flat Bellies Casual Shoes", type: "Casual shoes", colour: "Nude", hsn: "6405", mrp: 649, rate: 410, gst: 5 },
      { name: "OrthoCare Doctor Sole Diabetic Friendly Ladies Chappal with Wide Strap", type: "Chappals", colour: "Brown", hsn: "6402", mrp: 549, rate: 340, gst: 5 },
    ],
  },
  {
    category: "Boys' Footwear",
    prefix: "DBY",
    sizes: ["1", "2", "3", "4"],
    items: [
      { name: "ScholarGuard Black Velcro Formal School Shoes", type: "School shoes", colour: "Black", hsn: "6403", mrp: 799, rate: 510, gst: 5 },
      { name: "JuniorDash Breathable Mesh Sports Shoes", type: "Sports shoes", colour: "Royal Blue", hsn: "6404", mrp: 899, rate: 580, gst: 5 },
      { name: "CanvasAce High-Top Casual Sneakers", type: "Casual shoes", colour: "Denim", hsn: "6404", mrp: 749, rate: 475, gst: 5 },
      { name: "ActiveTrail Double-Strap Outdoor Sandals", type: "Sandals", colour: "Olive/Black", hsn: "6402", mrp: 499, rate: 315, gst: 5 },
      { name: "CoolSlide Molded EVA Boys Pool Slippers", type: "Slippers", colour: "Navy", hsn: "6402", mrp: 299, rate: 185, gst: 5 },
      { name: "CampusWhite PT Canvas Lace-Up School Shoes", type: "School shoes", colour: "White", hsn: "6404", mrp: 599, rate: 380, gst: 5 },
      { name: "WaveRider Graphic Print Rubber Flip-Flops", type: "Flip-flops", colour: "Red/Black", hsn: "6402", mrp: 249, rate: 150, gst: 5 },
      { name: "TurboGrip Non-Marking Indoor Court Sports Shoes for Junior Athletes", type: "Sports shoes", colour: "Neon Green", hsn: "6404", mrp: 1199, rate: 790, gst: 5 },
      { name: "PlayTime Washable Lightweight Clogs Chappals", type: "Chappals", colour: "Slate", hsn: "6402", mrp: 399, rate: 250, gst: 5 },
      { name: "SmartJunior Buckle Loafers Casual Shoes", type: "Casual shoes", colour: "Tan", hsn: "6405", mrp: 849, rate: 540, gst: 5 },
    ],
  },
  {
    category: "Girls' Footwear",
    prefix: "DGR",
    sizes: ["1", "2", "3", "4"],
    items: [
      { name: "AcademyStar Black Mary-Jane School Shoes", type: "School shoes", colour: "Black", hsn: "6403", mrp: 749, rate: 480, gst: 5 },
      { name: "PinkSprint Cushioned Jogging Sports Shoes", type: "Sports shoes", colour: "Pink/White", hsn: "6404", mrp: 899, rate: 575, gst: 5 },
      { name: "SparkleStep Glitter Strap Party Sandals", type: "Sandals", colour: "Silver", hsn: "6402", mrp: 649, rate: 410, gst: 5 },
      { name: "BerrySoft Floral Print Home Slippers", type: "Slippers", colour: "Magenta", hsn: "6402", mrp: 299, rate: 185, gst: 5 },
      { name: "DaisyWalk Elasticated Casual Slip-On Shoes", type: "Casual shoes", colour: "Sky Blue", hsn: "6404", mrp: 699, rate: 445, gst: 5 },
      { name: "RibbonBell White Canvas School Shoes", type: "School shoes", colour: "White", hsn: "6404", mrp: 549, rate: 350, gst: 5 },
      { name: "RainbowPop Soft Foam Beach Flip-Flops", type: "Flip-flops", colour: "Aqua", hsn: "6402", mrp: 229, rate: 140, gst: 5 },
      { name: "CharmFlat Bow Detail Girls Festive Sandals with Cushioned Footbed", type: "Sandals", colour: "Cream", hsn: "6402", mrp: 599, rate: 375, gst: 5 },
      { name: "FeatherLite Pastel Knit Casual Sneakers", type: "Casual shoes", colour: "Mint", hsn: "6404", mrp: 849, rate: 540, gst: 5 },
      { name: "ComfyStep Everyday Buckle Girls Chappals", type: "Chappals", colour: "Rose", hsn: "6402", mrp: 379, rate: 235, gst: 5 },
    ],
  },
  {
    category: "Kids' Footwear",
    prefix: "DKD",
    sizes: ["7C", "8C", "9C", "10C"],
    items: [
      { name: "TinyTots Soft-Sole LED Light-Up Casual Shoes", type: "Casual shoes", colour: "Blue/Yellow", hsn: "6404", mrp: 649, rate: 415, gst: 5 },
      { name: "DinoStep Cartoon Molded EVA Kids Clogs Slippers", type: "Slippers", colour: "Green", hsn: "6402", mrp: 349, rate: 215, gst: 5 },
      { name: "LittleChamp Hook-and-Loop Toddler Sports Shoes", type: "Sports shoes", colour: "Red", hsn: "6404", mrp: 599, rate: 385, gst: 5 },
      { name: "BumbleBee Back-Strap Anti-Slip Kids Flip-Flops", type: "Flip-flops", colour: "Yellow", hsn: "6402", mrp: 199, rate: 120, gst: 5 },
      { name: "NurseryEase Soft Velcro Black Kids School Shoes", type: "School shoes", colour: "Black", hsn: "6403", mrp: 549, rate: 350, gst: 5 },
      { name: "HappyFeet Squeaky First-Walker Kids Sandals", type: "Sandals", colour: "Orange", hsn: "6402", mrp: 399, rate: 250, gst: 5 },
      { name: "TeddyGrip Plush Warm Indoor Kids Slippers", type: "Slippers", colour: "Brown", hsn: "6405", mrp: 329, rate: 205, gst: 5 },
      { name: "PebblePlay Breathable Mesh Preschool Casual Shoes for Active Toddlers", type: "Casual shoes", colour: "Grey/Blue", hsn: "6404", mrp: 579, rate: 365, gst: 5 },
      { name: "StarryToe Adjustable Double-Buckle Kids Chappals", type: "Chappals", colour: "Purple", hsn: "6402", mrp: 299, rate: 185, gst: 5 },
      { name: "MiniRunner Flexible Sole Kids Sports Shoes", type: "Sports shoes", colour: "White/Blue", hsn: "6404", mrp: 699, rate: 445, gst: 5 },
    ],
  },
];

const DEMO_CUSTOMERS = [
  { name: "DEMO - Kaveri Footwear Emporium", gstin: "33AAACK1111A1Z1", phone: "9842100001", state: "Tamil Nadu", stateCode: "33", pinCode: "620001", billingAddress: "14, NSB Road, Tiruchirappalli" },
  { name: "DEMO - Meenakshi Shoe Palace", gstin: "33AAACM2222B1Z2", phone: "9842100002", state: "Tamil Nadu", stateCode: "33", pinCode: "625001", billingAddress: "88, West Tower Street, Madurai" },
  { name: "DEMO - Kongu Chappal Mart", gstin: "33AAACK3333C1Z3", phone: "9842100003", state: "Tamil Nadu", stateCode: "33", pinCode: "641001", billingAddress: "22, Oppanakara Street, Coimbatore" },
  { name: "DEMO - Nellai Footwear House", gstin: "33AAACN4444D1Z4", phone: "9842100004", state: "Tamil Nadu", stateCode: "33", pinCode: "627001", billingAddress: "7, East Car Street, Tirunelveli" },
  { name: "DEMO - Salem Wholesale Shoe Traders", gstin: "33AAACS5555E1Z5", phone: "9842100005", state: "Tamil Nadu", stateCode: "33", pinCode: "636001", billingAddress: "56, Bazaar Street, Salem" },
  { name: "DEMO - Bengaluru Step-In Distributors", gstin: "29AAACB6666F1Z6", phone: "9845100006", state: "Karnataka", stateCode: "29", pinCode: "560002", billingAddress: "19, Chickpet Main Road, Bengaluru" },
  { name: "DEMO - Cochin Metro Footwears", gstin: "32AAACC7777G1Z7", phone: "9847100007", state: "Kerala", stateCode: "32", pinCode: "682001", billingAddress: "31, Broadway Market, Ernakulam" },
  { name: "DEMO - Deccan Shoe Syndicate", gstin: "36AAACD8888H1Z8", phone: "9848100008", state: "Telangana", stateCode: "36", pinCode: "500002", billingAddress: "102, Begum Bazaar, Hyderabad" },
  { name: "DEMO - Pondy Coastal Traders", gstin: "", phone: "9843100009", state: "Puducherry", stateCode: "34", pinCode: "605001", billingAddress: "5, Nehru Street, Puducherry" },
  { name: "DEMO - Vijayawada Footwear Point", gstin: "37AAACV9999J1Z9", phone: "9849100010", state: "Andhra Pradesh", stateCode: "37", pinCode: "520001", billingAddress: "40, Besant Road, Vijayawada" },
];

const DEMO_TRANSPORTERS = [
  { name: "DEMO - Southern Express Cargo", transporterId: "33AAACS1001T1Z1", gstin: "33AAACS1001T1Z1", phone: "9443000001", vehicles: ["TN45DX1001", "TN45DX1002"] },
  { name: "DEMO - Cauvery Roadways Logistics", transporterId: "33AAACC2002T1Z2", gstin: "33AAACC2002T1Z2", phone: "9443000002", vehicles: ["TN59DX2001"] },
  { name: "DEMO - Malabar Parcel Service", transporterId: "32AAACM3003T1Z3", gstin: "32AAACM3003T1Z3", phone: "9443000003", vehicles: ["KL07DX3001"] },
  { name: "DEMO - Deccan Freight Movers", transporterId: "29AAACD4004T1Z4", gstin: "29AAACD4004T1Z4", phone: "9443000004", vehicles: ["KA01DX4001"] },
  { name: "DEMO - FastTrack Fleet Carriers", transporterId: "33AAACF5005T1Z5", gstin: "", phone: "9443000005", vehicles: ["TN01DX5001"] },
];

export function buildDemoProducts() {
  const list = [];
  for (const cat of CATEGORIES) {
    cat.items.forEach((item, idx) => {
      const num = String(idx + 1).padStart(2, "0");
      const articleNumber = `${cat.prefix}-${num}`;
      const size = cat.sizes[idx % cat.sizes.length];
      list.push({
        name: item.name,
        articleNumber,
        brand: articleNumber.split("-")[0],
        category: cat.category,
        sizeRange: cat.sizes.join("-"),
        colour: item.colour,
        hsnCode: item.hsn,
        mrp: item.mrp,
        wholesaleRate: item.rate,
        gstRate: item.gst,
        unit: "pairs",
        lowStockLevel: 12,
        notes: `Demo ${item.type}`,
        active: true,
        variants: [
          {
            size,
            colour: item.colour,
            sku: `${articleNumber}-${size}`,
            mrp: null,
            wholesaleRate: null,
            gstRate: null,
            openingStock: 500,
            lowStockLevel: 12,
            active: true,
          },
        ],
      });
    });
  }
  return list;
}

async function runViaApi(baseUrl, email, password, cleanup) {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!loginRes.ok) {
    throw new Error(`Login failed: ${loginRes.status} ${await loginRes.text()}`);
  }
  const setCookie = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [loginRes.headers.get("set-cookie")].filter(Boolean);
  const cookieHeader = setCookie.map((c) => c.split(";")[0]).join("; ");
  const headers = { "Content-Type": "application/json", Cookie: cookieHeader };

  if (cleanup) {
    console.log("API cleanup mode is handled via SQL/local script; use --local-pglite --cleanup or SQL `is_demo = true` filter.");
    return;
  }

  const products = buildDemoProducts();
  let createdProducts = 0;
  let skippedProducts = 0;
  for (const p of products) {
    const res = await fetch(`${baseUrl}/api/products`, { method: "POST", headers, body: JSON.stringify(p) });
    if (res.status === 200) createdProducts++;
    else if (res.status === 409) skippedProducts++;
    else throw new Error(`Product ${p.articleNumber} failed (${res.status}): ${await res.text()}`);
  }

  let createdCustomers = 0;
  let skippedCustomers = 0;
  for (const c of DEMO_CUSTOMERS) {
    const res = await fetch(`${baseUrl}/api/customers`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...c, shippingAddress: c.billingAddress, openingBalance: 0, active: true, addresses: [] }),
    });
    if (res.status === 200) createdCustomers++;
    else if (res.status === 409) skippedCustomers++;
    else throw new Error(`Customer ${c.name} failed (${res.status}): ${await res.text()}`);
  }

  let createdTransporters = 0;
  let skippedTransporters = 0;
  for (const t of DEMO_TRANSPORTERS) {
    const res = await fetch(`${baseUrl}/api/transporters`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...t, address: "Demo Logistics Park", notes: "Demo transporter", active: true }),
    });
    if (res.status === 200) createdTransporters++;
    else if (res.status === 409) skippedTransporters++;
    else throw new Error(`Transporter ${t.name} failed (${res.status}): ${await res.text()}`);
  }

  console.log(
    JSON.stringify({
      ok: true,
      products: { total: products.length, created: createdProducts, skipped: skippedProducts },
      customers: { total: DEMO_CUSTOMERS.length, created: createdCustomers, skipped: skippedCustomers },
      transporters: { total: DEMO_TRANSPORTERS.length, created: createdTransporters, skipped: skippedTransporters },
    }),
  );
}

async function runLocalPglite(cleanup) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const crypto = await import("node:crypto");
  const { PGlite } = await import("@electric-sql/pglite");

  const dataDir = path.join(process.cwd(), ".data", "pglite-demo-test");
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pg = await PGlite.create({ dataDir });

  // Ensure schema is applied
  await pg.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text);
    create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
    end $$;
  `);
  const schemaPath = path.join(process.cwd(), "supabase", "migrations", "0001_schema.sql");
  const rlsPath = path.join(process.cwd(), "supabase", "migrations", "0002_rls.sql");
  await pg.exec(fs.readFileSync(schemaPath, "utf8"));
  await pg.exec(fs.readFileSync(rlsPath, "utf8"));

  const demoCompanyName = "Demo Test Footwear Wholesale";
  if (cleanup) {
    const res = await pg.query(`delete from public.companies where name = $1 and is_demo = true returning id`, [demoCompanyName]);
    console.log("Cleanup complete. Removed demo companies:", res.rows.length);
    return;
  }

  let comp = await pg.query(`select id from public.companies where name = $1 limit 1`, [demoCompanyName]);
  let companyId = comp.rows[0]?.id;
  if (!companyId) {
    companyId = crypto.randomUUID();
    await pg.query(`insert into public.companies (id, name, is_demo) values ($1, $2, true)`, [companyId, demoCompanyName]);
    await pg.query(
      `insert into public.company_settings (company_id, gstin, state, state_code, address_line1, city, pin_code) values ($1,'33DEMOTEST1234Z5','Tamil Nadu','33','100 Demo Bazaar Road','Tiruchirappalli','620001')`,
      [companyId],
    );
    await pg.query(`insert into public.invoice_sequences (company_id, financial_year, prefix, next_number) values ($1,'2026-27','DEMO',1)`, [companyId]);
  }

  const products = buildDemoProducts();
  let insertedProducts = 0;
  for (const p of products) {
    const res = await pg.query(
      `insert into public.products (company_id, name, article_number, brand, category, size_range, colour, hsn_code, mrp, wholesale_rate, gst_rate, unit, opening_stock, is_demo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,500,true)
       on conflict (company_id, lower(article_number)) do nothing returning id`,
      [companyId, p.name, p.articleNumber, p.brand, p.category, p.sizeRange, p.colour, p.hsnCode, p.mrp, p.wholesaleRate, p.gstRate, p.unit],
    );
    const pid = res.rows[0]?.id;
    if (pid) {
      insertedProducts++;
      const v = p.variants[0];
      await pg.query(
        `insert into public.product_variants (company_id, product_id, size, colour, sku, opening_stock, stock_quantity, low_stock_level)
         values ($1,$2,$3,$4,$5,500,500,12) on conflict do nothing`,
        [companyId, pid, v.size, v.colour, v.sku],
      );
    }
  }

  let insertedCustomers = 0;
  for (const c of DEMO_CUSTOMERS) {
    const exists = await pg.query(`select id from public.customers where company_id=$1 and name=$2 limit 1`, [companyId, c.name]);
    if (!exists.rows[0]) {
      await pg.query(
        `insert into public.customers (company_id, name, gstin, phone, billing_address, shipping_address, state, state_code, pin_code)
         values ($1,$2,$3,$4,$5,$5,$6,$7,$8)`,
        [companyId, c.name, c.gstin || null, c.phone, c.billingAddress, c.state, c.stateCode, c.pinCode],
      );
      insertedCustomers++;
    }
  }

  let insertedTransporters = 0;
  for (const t of DEMO_TRANSPORTERS) {
    const exists = await pg.query(`select id from public.transporters where company_id=$1 and name=$2 limit 1`, [companyId, t.name]);
    if (!exists.rows[0]) {
      const tr = await pg.query(
        `insert into public.transporters (company_id, name, transporter_id, gstin, phone)
         values ($1,$2,$3,$4,$5) returning id`,
        [companyId, t.name, t.transporterId, t.gstin || null, t.phone],
      );
      for (const veh of t.vehicles) {
        await pg.query(`insert into public.vehicles (company_id, transporter_id, vehicle_number) values ($1,$2,$3) on conflict do nothing`, [companyId, tr.rows[0].id, veh]);
      }
      insertedTransporters++;
    }
  }

  console.log(JSON.stringify({ ok: true, mode: "local-pglite-isolated", companyId, insertedProducts, insertedCustomers, insertedTransporters }));
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
  const args = process.argv.slice(2);
  const cleanup = args.includes("--cleanup");
  if (args.includes("--local-pglite")) {
    runLocalPglite(cleanup).catch((e) => {
      console.error(e);
      process.exit(1);
    });
  } else {
    const getArg = (flag) => {
      const i = args.indexOf(flag);
      return i >= 0 ? args[i + 1] : null;
    };
    const baseUrl = getArg("--base-url") || "http://127.0.0.1:3100";
    const email = getArg("--email") || process.env.TEST_EMAIL;
    const password = getArg("--password") || process.env.TEST_PASSWORD;
    if (!email || !password) {
      console.error("Provide --email and --password (or --local-pglite)");
      process.exit(1);
    }
    runViaApi(baseUrl, email, password, cleanup).catch((e) => {
      console.error(e);
      process.exit(1);
    });
  }
}
