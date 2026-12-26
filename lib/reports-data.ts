import type { SupabaseClient } from "@supabase/supabase-js";

export type ReportCompanyInfo = {
  name: string;
  gstin?: string | null;
  city?: string | null;
  state?: string | null;
  logoUrl?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type SizeQtyEntry = {
  size: string;
  qty: number;
};

export type SalesReportLine = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerId: string | null;
  customerName: string;
  articleNumber: string;
  productName: string;
  colour: string;
  sizeSeries: string;
  hsnCode: string;
  sizeAllocations: SizeQtyEntry[];
  sizeWiseText: string;
  quantity: number;
  sellingRate: number;
  discountPercent: number;
  discountAmount: number;
  netAmount: number;
  billGrandTotal: number;
  billDiscountTotal: number;
  billReceivedAmount: number;
  billOutstandingAmount: number;
  isFirstLineOfBill: boolean;
};

export type PurchaseReportLine = {
  id: string;
  purchaseId: string;
  purchaseNumber: string;
  supplierInvoiceNo: string;
  purchaseDate: string;
  supplierId: string | null;
  supplierName: string;
  lineNo: number;
  articleNumber: string;
  productName: string;
  colour: string;
  sizeSeries: string;
  hsnCode: string;
  sizeQuantities: SizeQtyEntry[];
  sizeWiseText: string;
  quantity: number;
  purchaseRate: number;
  sellingPrice: number;
  discountPercent: number;
  discountAmount: number;
  netPurchaseAmount: number;
  invoiceGrandTotal: number;
  invoicePaidAmount: number;
  invoiceBalancePayable: number;
  isFirstLineOfPurchase: boolean;
};

export type StockVariantEntry = {
  variantId: string;
  size: string;
  currentStock: number;
  purchaseRate: number;
  wholesaleRate: number;
};

export type StockCatalogueBase = {
  catalogueKey: string;
  productId: string;
  articleNumber: string;
  productName: string;
  colour: string;
  sizeSeries: string;
  hsnCode: string;
  purchaseRate: number;
  sellingPrice: number;
  variants: StockVariantEntry[];
};

export type StockMovementEntry = {
  variantId: string;
  movementType: string;
  quantity: number;
  date: string; // YYYY-MM-DD in IST/UTC date slice
};

const PAGE_SIZE = 1000;

async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await fetchPage(offset, offset + PAGE_SIZE - 1);
    if (error) {
      throw new Error(error.message);
    }
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return all;
}

function normalizeSizeAllocations(raw: unknown, fallbackSize?: string | null, fallbackQty?: number): SizeQtyEntry[] {
  if (Array.isArray(raw) && raw.length > 0) {
    const entries: SizeQtyEntry[] = [];
    for (const item of raw) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const size = String(rec.size ?? "").trim();
        const qty = Number(rec.qty ?? rec.quantity ?? 0);
        if (size) {
          entries.push({ size, qty: Number.isFinite(qty) ? qty : 0 });
        }
      }
    }
    if (entries.length > 0) return entries;
  }
  const size = String(fallbackSize ?? "").trim();
  const qty = Number(fallbackQty ?? 0);
  if (size) {
    return [{ size, qty: Number.isFinite(qty) ? qty : 0 }];
  }
  return [];
}

function formatSizeWiseText(entries: SizeQtyEntry[]): string {
  if (entries.length === 0) return "—";
  return entries.map((e) => `${e.size}:${e.qty}`).join(", ");
}

function inferSizeSeries(entries: SizeQtyEntry[], explicitSeries?: string | null, fallbackSize?: string | null): string {
  const cleanExplicit = String(explicitSeries ?? "").trim();
  if (cleanExplicit) return cleanExplicit;
  if (entries.length > 1) {
    return `${entries[0].size}*${entries[entries.length - 1].size}`;
  }
  if (entries.length === 1) return entries[0].size;
  const cleanFallback = String(fallbackSize ?? "").trim();
  return cleanFallback || "—";
}

export async function fetchDetailedReportDatasets(
  supabase: SupabaseClient,
  companyId: string
): Promise<{
  salesLines: SalesReportLine[];
  purchaseLines: PurchaseReportLine[];
  stockCatalogues: StockCatalogueBase[];
  stockMovements: StockMovementEntry[];
  warnings: string[];
}> {
  const warnings: string[] = [];

  const [invoicesRes, invoiceItemsRes, purchasesRes, purchaseItemsRes, variantsRes, movementsRes] =
    await Promise.allSettled([
      fetchAllPages<{
        id: string;
        invoice_number: string | null;
        invoice_date: string | null;
        customer_id: string | null;
        customer_name: string | null;
        status: string | null;
        grand_total: number | null;
        discount_total: number | null;
        amount_received: number | null;
        balance_due: number | null;
      }>((from, to) =>
        supabase
          .from("invoices")
          .select(
            "id, invoice_number, invoice_date, customer_id, customer_name, status, grand_total, discount_total, amount_received, balance_due"
          )
          .eq("company_id", companyId)
          .neq("status", "void")
          .neq("status", "draft")
          .order("invoice_date", { ascending: false })
          .order("created_at", { ascending: false })
          .range(from, to)
      ),
      fetchAllPages<{
        id: string;
        invoice_id: string;
        line_no: number | null;
        article_number: string | null;
        description: string | null;
        colour: string | null;
        size: string | null;
        hsn_code: string | null;
        size_allocations: unknown;
        quantity: number | null;
        rate: number | null;
        discount_percent: number | null;
        discount_amount: number | null;
        line_total: number | null;
      }>((from, to) =>
        supabase
          .from("invoice_items")
          .select(
            "id, invoice_id, line_no, article_number, description, colour, size, hsn_code, size_allocations, quantity, rate, discount_percent, discount_amount, line_total"
          )
          .eq("company_id", companyId)
          .order("line_no", { ascending: true })
          .range(from, to)
      ),
      fetchAllPages<{
        id: string;
        purchase_number: string | null;
        supplier_invoice_no: string | null;
        purchase_date: string | null;
        supplier_id: string | null;
        supplier_name: string | null;
        status: string | null;
        grand_total: number | null;
        paid_amount: number | null;
        balance_due: number | null;
      }>((from, to) =>
        supabase
          .from("purchases")
          .select(
            "id, purchase_number, supplier_invoice_no, purchase_date, supplier_id, supplier_name, status, grand_total, paid_amount, balance_due"
          )
          .eq("company_id", companyId)
          .neq("status", "void")
          .order("purchase_date", { ascending: false })
          .order("created_at", { ascending: false })
          .range(from, to)
      ),
      fetchAllPages<{
        id: string;
        purchase_id: string;
        line_no: number | null;
        article_number: string | null;
        product_name: string | null;
        colour: string | null;
        size: string | null;
        size_series: string | null;
        hsn_code: string | null;
        quantity: number | null;
        purchase_rate: number | null;
        sales_rate: number | null;
        discount_percent: number | null;
        discount_amount: number | null;
        line_total: number | null;
      }>((from, to) =>
        supabase
          .from("purchase_items")
          .select(
            "id, purchase_id, line_no, article_number, product_name, colour, size, size_series, hsn_code, quantity, purchase_rate, sales_rate, discount_percent, discount_amount, line_total"
          )
          .eq("company_id", companyId)
          .order("line_no", { ascending: true })
          .range(from, to)
      ),
      fetchAllPages<{
        id: string;
        product_id: string;
        series_id: string | null;
        size_series: string | null;
        size: string | null;
        colour: string | null;
        stock_quantity: number | null;
        purchase_rate: number | null;
        wholesale_rate: number | null;
        active: boolean | null;
        products:
          | {
              name: string | null;
              article_number: string | null;
              size_range: string | null;
              hsn_code: string | null;
              purchase_rate: number | null;
              wholesale_rate: number | null;
              active: boolean | null;
            }
          | Array<{
              name: string | null;
              article_number: string | null;
              size_range: string | null;
              hsn_code: string | null;
              purchase_rate: number | null;
              wholesale_rate: number | null;
              active: boolean | null;
            }>
          | null;
      }>((from, to) =>
        supabase
          .from("product_variants")
          .select(
            "id, product_id, series_id, size_series, size, colour, stock_quantity, purchase_rate, wholesale_rate, active, products!inner(name, article_number, size_range, hsn_code, purchase_rate, wholesale_rate, active)"
          )
          .eq("company_id", companyId)
          .range(from, to)
      ),
      fetchAllPages<{
        id: string;
        variant_id: string;
        movement_type: string | null;
        quantity: number | null;
        created_at: string | null;
      }>((from, to) =>
        supabase
          .from("stock_movements")
          .select("id, variant_id, movement_type, quantity, created_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: true })
          .range(from, to)
      ),
    ]);

  const invoices = invoicesRes.status === "fulfilled" ? invoicesRes.value : [];
  if (invoicesRes.status === "rejected") warnings.push(`Sales bills: ${invoicesRes.reason}`);

  const invoiceItems = invoiceItemsRes.status === "fulfilled" ? invoiceItemsRes.value : [];
  if (invoiceItemsRes.status === "rejected") warnings.push(`Sales items: ${invoiceItemsRes.reason}`);

  const purchases = purchasesRes.status === "fulfilled" ? purchasesRes.value : [];
  if (purchasesRes.status === "rejected") warnings.push(`Purchases: ${purchasesRes.reason}`);

  const purchaseItems = purchaseItemsRes.status === "fulfilled" ? purchaseItemsRes.value : [];
  if (purchaseItemsRes.status === "rejected") warnings.push(`Purchase items: ${purchaseItemsRes.reason}`);

  const variants = variantsRes.status === "fulfilled" ? variantsRes.value : [];
  if (variantsRes.status === "rejected") warnings.push(`Inventory variants: ${variantsRes.reason}`);

  const movementsRaw = movementsRes.status === "fulfilled" ? movementsRes.value : [];
  if (movementsRes.status === "rejected") warnings.push(`Stock movements: ${movementsRes.reason}`);

  // 1. Build Sales Report Lines
  const invoiceMap = new Map(invoices.map((inv) => [inv.id, inv]));
  const itemsByInvoice = new Map<string, typeof invoiceItems>();
  for (const item of invoiceItems) {
    if (!invoiceMap.has(item.invoice_id)) continue;
    const arr = itemsByInvoice.get(item.invoice_id) ?? [];
    arr.push(item);
    itemsByInvoice.set(item.invoice_id, arr);
  }

  const salesLines: SalesReportLine[] = [];
  for (const inv of invoices) {
    const items = itemsByInvoice.get(inv.id) ?? [];
    const grandTotal = Number(inv.grand_total ?? 0);
    const discountTotal = Number(inv.discount_total ?? 0);
    const received = Number(inv.amount_received ?? 0);
    const outstanding = Number(inv.balance_due ?? Math.max(0, grandTotal - received));

    if (items.length === 0) {
      salesLines.push({
        id: `inv-${inv.id}`,
        invoiceId: inv.id,
        invoiceNumber: String(inv.invoice_number ?? "—"),
        invoiceDate: String(inv.invoice_date ?? "").slice(0, 10),
        customerId: inv.customer_id ?? null,
        customerName: String(inv.customer_name ?? "Walk-in Customer"),
        articleNumber: "—",
        productName: "—",
        colour: "—",
        sizeSeries: "—",
        hsnCode: "—",
        sizeAllocations: [],
        sizeWiseText: "—",
        quantity: 0,
        sellingRate: 0,
        discountPercent: 0,
        discountAmount: discountTotal,
        netAmount: grandTotal,
        billGrandTotal: grandTotal,
        billDiscountTotal: discountTotal,
        billReceivedAmount: received,
        billOutstandingAmount: outstanding,
        isFirstLineOfBill: true,
      });
      continue;
    }

    items.forEach((item, idx) => {
      const qty = Number(item.quantity ?? 0);
      const sizeAllocations = normalizeSizeAllocations(item.size_allocations, item.size, qty);
      const sizeSeries = inferSizeSeries(sizeAllocations, null, item.size);
      salesLines.push({
        id: item.id,
        invoiceId: inv.id,
        invoiceNumber: String(inv.invoice_number ?? "—"),
        invoiceDate: String(inv.invoice_date ?? "").slice(0, 10),
        customerId: inv.customer_id ?? null,
        customerName: String(inv.customer_name ?? "Walk-in Customer"),
        articleNumber: String(item.article_number ?? "").trim() || "—",
        productName: String(item.description ?? "").trim() || "—",
        colour: String(item.colour ?? "").trim() || "—",
        sizeSeries,
        hsnCode: String(item.hsn_code ?? "").trim() || "—",
        sizeAllocations,
        sizeWiseText: formatSizeWiseText(sizeAllocations),
        quantity: qty,
        sellingRate: Number(item.rate ?? 0),
        discountPercent: Number(item.discount_percent ?? 0),
        discountAmount: Number(item.discount_amount ?? 0),
        netAmount: Number(item.line_total ?? 0),
        billGrandTotal: grandTotal,
        billDiscountTotal: discountTotal,
        billReceivedAmount: received,
        billOutstandingAmount: outstanding,
        isFirstLineOfBill: idx === 0,
      });
    });
  }

  // 2. Build Purchase Report Lines (preserving every original purchase line separately)
  const purchaseMap = new Map(purchases.map((p) => [p.id, p]));
  const itemsByPurchase = new Map<string, typeof purchaseItems>();
  for (const item of purchaseItems) {
    if (!purchaseMap.has(item.purchase_id)) continue;
    const arr = itemsByPurchase.get(item.purchase_id) ?? [];
    arr.push(item);
    itemsByPurchase.set(item.purchase_id, arr);
  }

  const purchaseLines: PurchaseReportLine[] = [];
  for (const pur of purchases) {
    const items = itemsByPurchase.get(pur.id) ?? [];
    const grandTotal = Number(pur.grand_total ?? 0);
    const paid = Number(pur.paid_amount ?? 0);
    const balance = Number(pur.balance_due ?? Math.max(0, grandTotal - paid));

    if (items.length === 0) {
      purchaseLines.push({
        id: `pur-${pur.id}`,
        purchaseId: pur.id,
        purchaseNumber: String(pur.purchase_number ?? "—"),
        supplierInvoiceNo: String(pur.supplier_invoice_no ?? "").trim(),
        purchaseDate: String(pur.purchase_date ?? "").slice(0, 10),
        supplierId: pur.supplier_id ?? null,
        supplierName: String(pur.supplier_name ?? "Supplier"),
        lineNo: 1,
        articleNumber: "—",
        productName: "—",
        colour: "—",
        sizeSeries: "—",
        hsnCode: "—",
        sizeQuantities: [],
        sizeWiseText: "—",
        quantity: 0,
        purchaseRate: 0,
        sellingPrice: 0,
        discountPercent: 0,
        discountAmount: 0,
        netPurchaseAmount: grandTotal,
        invoiceGrandTotal: grandTotal,
        invoicePaidAmount: paid,
        invoiceBalancePayable: balance,
        isFirstLineOfPurchase: true,
      });
      continue;
    }

    items.forEach((item, idx) => {
      const qty = Number(item.quantity ?? 0);
      const size = String(item.size ?? "").trim();
      const sizeQuantities = size ? [{ size, qty }] : [];
      const sizeSeries = inferSizeSeries(sizeQuantities, item.size_series, item.size);
      purchaseLines.push({
        id: item.id,
        purchaseId: pur.id,
        purchaseNumber: String(pur.purchase_number ?? "—"),
        supplierInvoiceNo: String(pur.supplier_invoice_no ?? "").trim(),
        purchaseDate: String(pur.purchase_date ?? "").slice(0, 10),
        supplierId: pur.supplier_id ?? null,
        supplierName: String(pur.supplier_name ?? "Supplier"),
        lineNo: Number(item.line_no ?? idx + 1),
        articleNumber: String(item.article_number ?? "").trim() || "—",
        productName: String(item.product_name ?? "").trim() || "—",
        colour: String(item.colour ?? "").trim() || "—",
        sizeSeries,
        hsnCode: String(item.hsn_code ?? "").trim() || "—",
        sizeQuantities,
        sizeWiseText: formatSizeWiseText(sizeQuantities),
        quantity: qty,
        purchaseRate: Number(item.purchase_rate ?? 0),
        sellingPrice: Number(item.sales_rate ?? 0),
        discountPercent: Number(item.discount_percent ?? 0),
        discountAmount: Number(item.discount_amount ?? 0),
        netPurchaseAmount: Number(item.line_total ?? 0),
        invoiceGrandTotal: grandTotal,
        invoicePaidAmount: paid,
        invoiceBalancePayable: balance,
        isFirstLineOfPurchase: idx === 0,
      });
    });
  }

  // 3. Build Stock Catalogues grouped by (product_id, colour, size_series)
  const catMap = new Map<string, StockCatalogueBase>();
  for (const v of variants) {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    if (!prod || v.active === false || prod.active === false) continue;

    const articleNumber = String(prod.article_number ?? "").trim() || "—";
    const productName = String(prod.name ?? "").trim() || "Unnamed Product";
    const colour = String(v.colour ?? "").trim() || "Default";
    const sizeSeries =
      String(v.size_series ?? "").trim() ||
      String(prod.size_range ?? "").trim() ||
      String(v.size ?? "").trim() ||
      "Standard";
    const hsnCode = String(prod.hsn_code ?? "").trim() || "—";
    const purchaseRate = Number(v.purchase_rate ?? prod.purchase_rate ?? 0);
    const sellingPrice = Number(v.wholesale_rate ?? prod.wholesale_rate ?? 0);

    const key = v.series_id
      ? `series:${v.series_id}`
      : `${v.product_id}::${colour.toLowerCase()}::${sizeSeries.toLowerCase()}`;

    let existing = catMap.get(key);
    if (!existing) {
      existing = {
        catalogueKey: key,
        productId: v.product_id,
        articleNumber,
        productName,
        colour,
        sizeSeries,
        hsnCode,
        purchaseRate,
        sellingPrice,
        variants: [],
      };
      catMap.set(key, existing);
    }

    existing.variants.push({
      variantId: v.id,
      size: String(v.size ?? "").trim() || "—",
      currentStock: Number(v.stock_quantity ?? 0),
      purchaseRate,
      wholesaleRate: sellingPrice,
    });
  }

  const stockCatalogues = Array.from(catMap.values()).map((cat) => ({
    ...cat,
    variants: [...cat.variants].sort((a, b) =>
      a.size.localeCompare(b.size, undefined, { numeric: true, sensitivity: "base" })
    ),
  }));

  stockCatalogues.sort((a, b) => {
    const artCmp = a.articleNumber.localeCompare(b.articleNumber, undefined, {
      numeric: true,
      sensitivity: "base",
    });
    if (artCmp !== 0) return artCmp;
    const colCmp = a.colour.localeCompare(b.colour);
    if (colCmp !== 0) return colCmp;
    return a.sizeSeries.localeCompare(b.sizeSeries, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });

  const stockMovements: StockMovementEntry[] = movementsRaw.map((m) => ({
    variantId: m.variant_id,
    movementType: String(m.movement_type ?? "adjustment"),
    quantity: Number(m.quantity ?? 0),
    date: String(m.created_at ?? "").slice(0, 10),
  }));

  return {
    salesLines,
    purchaseLines,
    stockCatalogues,
    stockMovements,
    warnings,
  };
}
