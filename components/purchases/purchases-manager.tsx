"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Eye,
  FileDown,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, PageHeader, Spinner, StatCard } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { FOOTWEAR_CATEGORIES, INDIAN_STATES } from "@/lib/constants";
import { formatDate, todayIST } from "@/lib/dates";
import { calculateInvoiceTotals, calculateLine, d, inr, num, plainINR } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";
import { parseFootwearSizeRange } from "@/lib/size-range";
import type { ProductSearchRow } from "@/lib/types";

export type PurchaseRow = {
  id: string;
  purchase_number: string | null;
  supplier_id: string | null;
  supplier_name: string;
  supplier_gstin: string | null;
  supplier_invoice_no: string | null;
  supplier_invoice_date: string | null;
  purchase_date: string;
  status: string;
  supply_type: "none" | "intra" | "inter";
  payment_mode: string;
  total_pairs: string | number;
  taxable_total: string | number;
  gst_total: string | number;
  grand_total: string | number;
  paid_amount: string | number;
  balance_due: string | number;
  payment_status: string;
  remarks: string | null;
  items?: any[];
};

export type SupplierOption = {
  id: string;
  name: string;
  gstin: string | null;
  state_code: string | null;
};

type PurchaseLine = {
  key: string;
  productId: string | null;
  variantId: string | null;
  articleNumber: string;
  productName: string;
  colour: string;
  size: string;
  hsnCode: string;
  quantity: string;
  purchaseRate: string;
  mrp: string;
  salesRate: string;
  discountPercent: string;
  gstRate: string;
};

export function PurchasesManager({
  purchases,
  suppliers,
  variants,
  companyStateCode,
  companyName,
  initialLoadError = null,
}: {
  purchases: PurchaseRow[];
  suppliers: SupplierOption[];
  variants: ProductSearchRow[];
  companyStateCode: string;
  companyName: string;
  initialLoadError?: string | null;
}) {
  const router = useRouter();
  const [purchaseList, setPurchaseList] = useState<PurchaseRow[]>(purchases);
  const [loadError, setLoadError] = useState<string | null>(initialLoadError);
  const [tab, setTab] = useState<"history" | "entry">("history");

  useEffect(() => {
    setPurchaseList(purchases);
    setLoadError(initialLoadError);
  }, [purchases, initialLoadError]);

  async function refreshPurchases() {
    try {
      const res = await fetch("/api/purchases", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(data.error ?? "Failed to load purchase history.");
        return;
      }
      if (Array.isArray(data.items)) {
        setPurchaseList(data.items);
        setLoadError(null);
      }
    } catch {
      setLoadError("Network error while loading purchase history.");
    }
  }
  const [q, setQ] = useState("");
  const [payFilter, setPayFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);

  // Entry state
  const [editId, setEditId] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState(() => `pur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierGstin, setSupplierGstin] = useState("");
  const [supplierInvNo, setSupplierInvNo] = useState("");
  const [supplierInvDate, setSupplierInvDate] = useState(todayIST());
  const [purchaseDate, setPurchaseDate] = useState(todayIST());
  const [supplyType, setSupplyType] = useState<"none" | "intra" | "inter">("none");
  const [supplierDropOpen, setSupplierDropOpen] = useState(false);
  const [paymentMode, setPaymentMode] = useState("credit");
  const [paidAmount, setPaidAmount] = useState("0");
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<PurchaseLine[]>([]);

  // Size-range group builder inside Purchase Entry
  const [prodQuery, setProdQuery] = useState("");
  const [selectedArticle, setSelectedArticle] = useState("");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedProductName, setSelectedProductName] = useState("");
  const [selectedColour, setSelectedColour] = useState("");
  const [selectedSizeRange, setSelectedSizeRange] = useState("");
  const [selectedHsn, setSelectedHsn] = useState("6402");
  const [selectedPurRate, setSelectedPurRate] = useState("");
  const [selectedMrp, setSelectedMrp] = useState("");
  const [selectedSalesRate, setSelectedSalesRate] = useState("");
  const [selectedDisc, setSelectedDisc] = useState("0");
  const [selectedGst, setSelectedGst] = useState("5");
  const [sizeQuantities, setSizeQuantities] = useState<Array<{ size: string; variantId: string | null; qty: string }>>([]);

  // Modals
  const [quickProdOpen, setQuickProdOpen] = useState(false);
  const [quickSupOpen, setQuickSupOpen] = useState(false);
  const [viewPurchase, setViewPurchase] = useState<PurchaseRow | null>(null);
  const [returnPurchase, setReturnPurchase] = useState<PurchaseRow | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [payPurchase, setPayPurchase] = useState<PurchaseRow | null>(null);
  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payRef, setPayRef] = useState("");

  const [quickProd, setQuickProd] = useState({
    name: "",
    articleNumber: "",
    category: FOOTWEAR_CATEGORIES[0] as string,
    colour: "Black",
    sizeRange: "8*10",
    hsnCode: "6402",
    mrp: "",
    purchaseRate: "",
    wholesaleRate: "",
    gstRate: "5",
  });
  const [quickSup, setQuickSup] = useState({ name: "", gstin: "", phone: "", stateCode: "33", address: "" });

  // Group variants by article + colour + size_series for independent catalogue selection
  const articleGroups = useMemo(() => {
    const map = new Map<string, { productId: string; articleNumber: string; name: string; colour: string; sizeSeries: string; hsn: string; mrp: string; salesRate: string; gst: string; variants: ProductSearchRow[] }>();
    for (const v of variants as Array<ProductSearchRow & { size_series?: string }>) {
      const seriesLbl = (v.size_series || "").trim();
      const key = `${v.article_number}|${v.colour || ""}|${seriesLbl}`;
      const existing = map.get(key) ?? {
        productId: v.product_id,
        articleNumber: v.article_number,
        name: v.name,
        colour: v.colour || "",
        sizeSeries: seriesLbl,
        hsn: v.hsn_code,
        mrp: String(Number(v.mrp ?? 0)),
        salesRate: String(Number(v.wholesale_rate ?? 0)),
        gst: String(v.gst_rate ?? 5),
        variants: [],
      };
      if (Number(existing.salesRate) <= 0 && Number(v.wholesale_rate ?? 0) > 0) {
        existing.salesRate = String(Number(v.wholesale_rate));
      }
      if (Number(existing.mrp) <= 0 && Number(v.mrp ?? 0) > 0) {
        existing.mrp = String(Number(v.mrp));
      }
      existing.variants.push(v);
      map.set(key, existing);
    }
    return Array.from(map.values());
  }, [variants]);

  const matchingGroups = useMemo(() => {
    const term = prodQuery.trim().toLowerCase();
    if (!term) return [];
    return articleGroups
      .filter(
        (g) =>
          g.articleNumber.toLowerCase().includes(term) ||
          g.name.toLowerCase().includes(term) ||
          g.colour.toLowerCase().includes(term),
      )
      .slice(0, 10);
  }, [articleGroups, prodQuery]);

  function selectArticleGroup(g: (typeof articleGroups)[number]) {
    setSelectedProductId(g.productId);
    setSelectedArticle(g.articleNumber);
    setSelectedProductName(g.name);
    setSelectedColour(g.colour);
    setSelectedHsn(g.hsn);
    setSelectedMrp(g.mrp);
    setSelectedSalesRate(g.salesRate);
    setSelectedGst(g.gst);
    const sizes = g.variants
      .map((v) => ({ size: v.size || "-", variantId: v.variant_id, qty: "" }))
      .sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true }));
    setSelectedSizeRange(g.sizeSeries || sizes.map((s) => s.size).join(","));
    setSizeQuantities(sizes);
    setProdQuery("");
  }

  function expandManualSizeRange(raw: string) {
    const { sizes, error } = parseFootwearSizeRange(raw);
    if (error) {
      toast(error, "error");
      return;
    }
    if (!sizes.length) return;
    const seriesNorm = raw.trim().toLowerCase();
    setSizeQuantities(
      sizes.map((s) => {
        const match = (variants as Array<ProductSearchRow & { size_series?: string }>).find(
          (v) =>
            v.article_number.toLowerCase() === selectedArticle.toLowerCase() &&
            (v.colour || "").toLowerCase() === selectedColour.toLowerCase() &&
            (v.size_series || "").trim().toLowerCase() === seriesNorm &&
            (v.size || "").toLowerCase() === s.toLowerCase(),
        );
        return { size: s, variantId: match?.variant_id ?? null, qty: "" };
      }),
    );
  }

  function addSizeGroupToPurchase() {
    if (!selectedProductName.trim()) {
      toast("Select or enter a product first.", "error");
      return;
    }
    const valid = sizeQuantities.filter((sq) => Number(sq.qty) > 0);
    if (valid.length === 0) {
      toast("Enter quantity (> 0) for at least one size.", "error");
      return;
    }
    if (!(Number(selectedPurRate) >= 0)) {
      toast("Enter a valid purchase rate.", "error");
      return;
    }
    const newLines: PurchaseLine[] = valid.map((sq) => ({
      key: `${selectedArticle}-${selectedColour}-${sq.size}-${Date.now()}-${Math.random()}`,
      productId: selectedProductId,
      variantId: sq.variantId,
      articleNumber: selectedArticle,
      productName: selectedProductName,
      colour: selectedColour,
      size: sq.size,
      sizeSeries: selectedSizeRange || sq.size,
      seriesSizes: sizeQuantities.map((x) => x.size),
      hsnCode: selectedHsn,
      quantity: sq.qty,
      purchaseRate: selectedPurRate || "0",
      mrp: selectedMrp || "0",
      salesRate: selectedSalesRate || "0",
      discountPercent: selectedDisc || "0",
      gstRate: "0",
    }));
    setLines((prev) => [...prev, ...newLines]);
    setSelectedArticle("");
    setSelectedProductId(null);
    setSelectedProductName("");
    setSelectedColour("");
    setSelectedSizeRange("");
    setSelectedPurRate("");
    setSelectedSalesRate("");
    setSizeQuantities([]);
    toast(`Added ${valid.length} size line(s) to purchase.`);
  }

  const calc = useMemo(() => {
    const items = lines.map((l) =>
      calculateLine({
        quantity: l.quantity,
        rate: l.purchaseRate,
        discountPercent: l.discountPercent,
        gstRate: supplyType === "none" ? "0" : l.gstRate,
        supplyType: supplyType === "inter" ? "inter" : "intra",
        unitFactor: 1,
      }),
    );
    const totalPairs = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    const totals = calculateInvoiceTotals({ items, additionalCharges: 0, amountReceived: paidAmount });
    return { items, totalPairs, totals };
  }, [lines, supplyType, paidAmount]);

  async function savePurchase(status: "draft" | "recorded") {
    if (!supplierName.trim()) {
      toast("Select or enter a supplier name.", "error");
      return;
    }
    if (lines.length === 0) {
      toast("Add at least one product line.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/purchases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editId,
          idempotencyKey: idemKey,
          status,
          supplierId: supplierId || null,
          supplierName,
          supplierGstin,
          supplierInvoiceNo: supplierInvNo,
          supplierInvoiceDate: supplierInvDate,
          purchaseDate,
          supplyType,
          paymentMode,
          paidAmount: Number(paidAmount) || 0,
          remarks,
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            articleNumber: l.articleNumber,
            productName: l.productName,
            colour: l.colour,
            size: l.size,
            sizeSeries: (l as any).sizeSeries || l.size,
            seriesSizes: (l as any).seriesSizes || [l.size],
            hsnCode: l.hsnCode,
            quantity: Number(l.quantity) || 0,
            purchaseRate: Number(l.purchaseRate) || 0,
            mrp: Number(l.mrp) || 0,
            salesRate: Number(l.salesRate) || 0,
            discountPercent: Number(l.discountPercent) || 0,
            gstRate: 0,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save purchase.");
      toast(data.duplicate ? "Purchase already saved." : status === "recorded" ? `Purchase ${data.purchaseNumber ?? ""} saved & stock updated.` : "Draft saved.");
      setEditId(null);
      setLines([]);
      setIdemKey(`pur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      await refreshPurchases();
      setTab("history");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save purchase.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function createQuickProduct() {
    if (!quickProd.name.trim() || !quickProd.articleNumber.trim()) {
      toast("Product name and article number are required.", "error");
      return;
    }
    const { sizes, error } = parseFootwearSizeRange(quickProd.sizeRange);
    if (error || sizes.length === 0) {
      toast(error || "Enter a valid size or range (e.g. 8*10).", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: quickProd.name,
          articleNumber: quickProd.articleNumber,
          category: quickProd.category,
          colour: quickProd.colour,
          sizeRange: quickProd.sizeRange,
          hsnCode: quickProd.hsnCode,
          mrp: Number(quickProd.mrp) || 0,
          purchaseRate: Number(quickProd.purchaseRate) || 0,
          wholesaleRate: Number(quickProd.wholesaleRate) || 0,
          gstRate: Number(quickProd.gstRate) || 0,
          unit: "pairs",
          active: true,
          variants: sizes.map((s) => ({
            size: s,
            colour: quickProd.colour,
            sku: `${quickProd.articleNumber}-${quickProd.colour.slice(0, 3).toUpperCase()}-${s}`,
            openingStock: 0,
            active: true,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create product.");

      const searchRes = await fetch(`/api/products/search?q=${encodeURIComponent(quickProd.articleNumber)}`);
      const searchJson = await searchRes.json().catch(() => ({ items: [] }));
      const createdVars = (searchJson.items ?? []).filter(
        (x: ProductSearchRow) => x.article_number.toLowerCase() === quickProd.articleNumber.toLowerCase(),
      );

      setSelectedProductId(data.id);
      setSelectedArticle(quickProd.articleNumber);
      setSelectedProductName(quickProd.name);
      setSelectedColour(quickProd.colour);
      setSelectedHsn(quickProd.hsnCode);
      setSelectedMrp(quickProd.mrp);
      setSelectedPurRate(quickProd.purchaseRate);
      setSelectedSalesRate(quickProd.wholesaleRate);
      setSelectedGst(quickProd.gstRate);
      setSelectedSizeRange(quickProd.sizeRange);
      setSizeQuantities(
        sizes.map((s) => {
          const m = createdVars.find((v: ProductSearchRow) => v.size.toLowerCase() === s.toLowerCase());
          return { size: s, variantId: m?.variant_id ?? null, qty: "" };
        }),
      );
      setQuickProdOpen(false);
      toast("Product created with size variants. Enter quantities below.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create product.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function createQuickSupplier() {
    if (!quickSup.name.trim()) {
      toast("Supplier name is required.", "error");
      return;
    }
    setBusy(true);
    try {
      const stateName = INDIAN_STATES.find((s) => s.code === quickSup.stateCode)?.name ?? "Tamil Nadu";
      const res = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...quickSup, state: stateName, active: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create supplier.");
      setSupplierId(data.id);
      setSupplierName(quickSup.name);
      setSupplierGstin(quickSup.gstin);
      setSupplyType(quickSup.stateCode === companyStateCode ? "intra" : "inter");
      setQuickSupOpen(false);
      toast("Supplier created and selected.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create supplier.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function loadPurchaseForViewOrEdit(id: string, mode: "view" | "edit" | "return") {
    setBusy(true);
    try {
      const res = await fetch(`/api/purchases?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load purchase.");
      if (mode === "view") {
        setViewPurchase(data);
      } else if (mode === "return") {
        setReturnPurchase(data);
        setReturnQtys({});
        setReturnReason("");
      } else {
        setEditId(data.id);
        setIdemKey(`pur-edit-${data.id}-${Date.now()}`);
        setSupplierId(data.supplier_id ?? "");
        setSupplierName(data.supplier_name);
        setSupplierGstin(data.supplier_gstin ?? "");
        setSupplierInvNo(data.supplier_invoice_no ?? "");
        setSupplierInvDate(data.supplier_invoice_date ?? todayIST());
        setPurchaseDate(data.purchase_date ?? todayIST());
        setSupplyType(data.supply_type === "none" ? "none" : data.supply_type === "inter" ? "inter" : "intra");
        setPaymentMode(data.payment_mode ?? "credit");
        setPaidAmount(String(data.paid_amount ?? 0));
        setRemarks(data.remarks ?? "");
        setLines(
          (data.items ?? []).map((it: any) => ({
            key: it.id,
            productId: it.product_id,
            variantId: it.variant_id,
            articleNumber: it.article_number ?? "",
            productName: it.product_name,
            colour: it.colour ?? "",
            size: it.size ?? "",
            sizeSeries: it.size ?? "",
            seriesSizes: it.size ? [it.size] : [],
            hsnCode: it.hsn_code ?? "",
            quantity: String(it.quantity),
            purchaseRate: String(it.purchase_rate),
            mrp: String(it.mrp),
            salesRate: String(it.sales_rate),
            discountPercent: String(it.discount_percent ?? 0),
            gstRate: String(it.gst_rate ?? 5),
          })),
        );
        setTab("entry");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load purchase.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function submitPurchaseReturn() {
    if (!returnPurchase) return;
    const items = (returnPurchase.items ?? [])
      .map((it: any) => ({
        purchaseItemId: it.id,
        variantId: it.variant_id,
        articleNumber: it.article_number,
        productName: it.product_name,
        colour: it.colour,
        size: it.size,
        quantity: Number(returnQtys[it.id] || 0),
        rate: Number(it.purchase_rate || 0),
        gstRate: Number(it.gst_rate || 0),
      }))
      .filter((x) => x.quantity > 0 && x.variantId);
    if (items.length === 0) {
      toast("Enter at least one return quantity.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/purchases/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseId: returnPurchase.id,
          returnDate: todayIST(),
          reason: returnReason,
          idempotencyKey: `pret-${returnPurchase.id}-${Date.now()}`,
          items,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record purchase return.");
      toast(`Purchase Return ${data.returnNumber} recorded & stock deducted.`);
      setReturnPurchase(null);
      await refreshPurchases();
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record purchase return.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function submitPurchasePayment() {
    if (!payPurchase || !payPurchase.supplier_id) {
      toast("Supplier link is required for payment.", "error");
      return;
    }
    if (!(Number(payAmt) > 0)) {
      toast("Enter a valid payment amount.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/suppliers/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: payPurchase.supplier_id,
          purchaseId: payPurchase.id,
          amount: Number(payAmt),
          method: payMethod,
          reference: payRef,
          paidAt: todayIST(),
          idempotencyKey: `ppay-${payPurchase.id}-${Date.now()}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record payment.");
      toast("Supplier payment recorded.");
      setPayPurchase(null);
      await refreshPurchases();
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record payment.", "error");
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return purchaseList.filter((p) => {
      if (payFilter !== "all" && p.payment_status !== payFilter) return false;
      if (from && p.purchase_date < from) return false;
      if (to && p.purchase_date > to) return false;
      if (!term) return true;
      return (
        (p.purchase_number ?? "").toLowerCase().includes(term) ||
        (p.supplier_invoice_no ?? "").toLowerCase().includes(term) ||
        p.supplier_name.toLowerCase().includes(term)
      );
    });
  }, [purchaseList, q, payFilter, from, to]);

  const stats = useMemo(() => {
    return purchaseList.reduce(
      (acc, p) => {
        if (p.status === "recorded") {
          acc.pairs += num(p.total_pairs);
          acc.total += num(p.grand_total);
          acc.paid += num(p.paid_amount);
          acc.due += num(p.balance_due);
        }
        return acc;
      },
      { pairs: 0, total: 0, paid: 0, due: 0 },
    );
  }, [purchaseList]);

  async function exportHistoryExcel() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(
      filtered.map((p) => ({
        "Purchase No": p.purchase_number ?? "Draft",
        Date: formatDate(p.purchase_date),
        "Supplier Inv": p.supplier_invoice_no || "-",
        Supplier: p.supplier_name,
        Pairs: num(p.total_pairs),
        Amount: num(p.grand_total),
        Paid: num(p.paid_amount),
        Due: num(p.balance_due),
        Status: p.payment_status,
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Purchase History");
    XLSX.writeFile(wb, `purchase-history-${todayIST()}.xlsx`);
  }

  return (
    <div className="page-wrap">
      <PageHeader
        title="Purchases"
        subtitle="Record supplier purchases with 8*10 size-range auto-expansion, automatic stock increment, and returns."
        actions={
          <div className="flex gap-2">
            <button className={tab === "history" ? "btn-dark btn-sm" : "btn-outline btn-sm"} onClick={() => setTab("history")}>
              Purchase History
            </button>
            <button
              className={tab === "entry" ? "btn-primary btn-sm" : "btn-primary btn-sm"}
              onClick={() => {
                setEditId(null);
                setLines([]);
                setTab("entry");
              }}
            >
              <Plus className="h-4 w-4" /> New Purchase
            </button>
          </div>
        }
      />

      {tab === "history" ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Total Purchases" value={inr(stats.total, 0)} hint={`${purchaseList.length} purchase records`} icon={<ShoppingBag className="h-4 w-4" />} accent="gold" />
            <StatCard label="Total Pairs Purchased" value={stats.pairs.toLocaleString("en-IN")} hint="Pairs added to inventory" accent="blue" />
            <StatCard label="Paid to Suppliers" value={inr(stats.paid, 0)} hint="Settled purchase amount" accent="green" icon={<Wallet className="h-4 w-4" />} />
            <StatCard label="Outstanding Payable" value={inr(stats.due, 0)} hint="Balance payable to suppliers" accent={stats.due > 0 ? "red" : "green"} />
          </div>

          <div className="card mt-4 p-3">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <div className="relative md:col-span-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" placeholder="Search purchase no, supplier invoice no, or supplier" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <select className="select" value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
                <option value="all">All payment statuses</option>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partially Paid</option>
                <option value="paid">Paid</option>
              </select>
              <div className="flex gap-2">
                <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
                <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
                <button type="button" className="btn-outline btn-sm shrink-0" onClick={() => void exportHistoryExcel()}>
                  <FileDown className="h-3.5 w-3.5" /> Excel
                </button>
              </div>
            </div>
          </div>

          <section className="card mt-4">
            {loadError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-[13px] text-red-700 bg-red-50 rounded-md">
                <span>Could not load purchase history: {loadError}</span>
                <button type="button" className="btn-outline btn-sm" onClick={() => void refreshPurchases()}>
                  Retry
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag className="h-5 w-5" />}
                title="No purchases found"
                description="Record your first footwear purchase to automatically increase size-wise stock and update the supplier ledger."
                action={<button className="btn-primary btn-sm" onClick={() => setTab("entry")}><Plus className="h-3.5 w-3.5" /> New Purchase</button>}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Purchase No</th>
                      <th>Supplier Inv</th>
                      <th>Supplier</th>
                      <th>Date</th>
                      <th className="text-right">Pairs</th>
                      <th className="text-right">Amount</th>
                      <th className="text-right">Paid</th>
                      <th className="text-right">Due</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold text-ink-900">{p.purchase_number ?? "Draft"}</td>
                        <td>{p.supplier_invoice_no || "-"}</td>
                        <td className="max-w-[180px] truncate">{p.supplier_name}</td>
                        <td className="whitespace-nowrap">{formatDate(p.purchase_date)}</td>
                        <td className="text-right">{num(p.total_pairs)}</td>
                        <td className="text-right font-semibold">{inr(p.grand_total)}</td>
                        <td className="text-right text-emerald-700">{inr(p.paid_amount)}</td>
                        <td className={`text-right font-semibold ${num(p.balance_due) > 0 ? "text-red-700" : "text-emerald-700"}`}>{inr(p.balance_due)}</td>
                        <td>
                          <Badge tone={p.payment_status === "paid" ? "success" : p.payment_status === "partial" ? "warning" : "danger"}>
                            {p.payment_status === "partial" ? "Partially Paid" : p.payment_status}
                          </Badge>
                        </td>
                        <td>
                          <div className="flex justify-end gap-1">
                            <button className="btn-ghost btn-xs" onClick={() => loadPurchaseForViewOrEdit(p.id, "view")} title="View / Print"><Eye className="h-3.5 w-3.5" /></button>
                            {p.status !== "cancelled" ? (
                              <>
                                <button className="btn-ghost btn-xs" onClick={() => loadPurchaseForViewOrEdit(p.id, "edit")} title="Edit Purchase"><Pencil className="h-3.5 w-3.5" /></button>
                                <button className="btn-ghost btn-xs" onClick={() => loadPurchaseForViewOrEdit(p.id, "return")} title="Purchase Return"><RotateCcw className="h-3.5 w-3.5 text-amber-700" /></button>
                                {num(p.balance_due) > 0 && p.supplier_id ? (
                                  <button className="btn-outline btn-xs" onClick={() => { setPayPurchase(p); setPayAmt(String(p.balance_due)); }}>Pay</button>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_350px]">
          <div className="space-y-4">
            <section className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="card-title">{editId ? "Edit Purchase" : "Supplier & Invoice Details"}</h2>
                <button type="button" className="btn-outline btn-xs" onClick={() => setQuickSupOpen(true)}>
                  <Plus className="h-3 w-3" /> Quick Add Supplier
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="relative">
                  <label className="label">Supplier Name *</label>
                  <input
                    className="input"
                    placeholder="Search existing or type new supplier name..."
                    value={supplierName}
                    onFocus={() => setSupplierDropOpen(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSupplierName(val);
                      const exact = suppliers.find((s) => s.name.toLowerCase() === val.trim().toLowerCase());
                      if (exact) {
                        setSupplierId(exact.id);
                        setSupplierGstin(exact.gstin ?? "");
                        if (exact.state_code && supplyType !== "none") {
                          setSupplyType(exact.state_code === companyStateCode ? "intra" : "inter");
                        }
                      } else {
                        setSupplierId("");
                      }
                      setSupplierDropOpen(true);
                    }}
                  />
                  {supplierDropOpen ? (
                    <div className="absolute left-0 right-0 z-20 mt-1 max-h-48 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-lg">
                      {suppliers
                        .filter((s) => !supplierName.trim() || s.name.toLowerCase().includes(supplierName.trim().toLowerCase()))
                        .slice(0, 12)
                        .map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            className="flex w-full items-center justify-between border-b border-ink-100 px-3 py-1.5 text-left text-[12px] hover:bg-gold-50"
                            onClick={() => {
                              setSupplierId(s.id);
                              setSupplierName(s.name);
                              setSupplierGstin(s.gstin ?? "");
                              if (s.state_code && supplyType !== "none") {
                                setSupplyType(s.state_code === companyStateCode ? "intra" : "inter");
                              }
                              setSupplierDropOpen(false);
                            }}
                          >
                            <span className="font-medium text-ink-900">{s.name}</span>
                            <span className="text-[10.5px] text-ink-400">{s.gstin || "Unregistered"}</span>
                          </button>
                        ))}
                      {supplierName.trim() && !suppliers.some((s) => s.name.toLowerCase() === supplierName.trim().toLowerCase()) ? (
                        <div className="px-3 py-1.5 text-[11px] text-blue-700 bg-blue-50">
                          New supplier &ldquo;{supplierName.trim()}&rdquo; will be auto-created on Save.
                        </div>
                      ) : null}
                      <button
                        type="button"
                        className="w-full px-3 py-1 text-right text-[10.5px] text-ink-400 hover:bg-ink-50"
                        onClick={() => setSupplierDropOpen(false)}
                      >
                        Close
                      </button>
                    </div>
                  ) : null}
                </div>
                <div><label className="label">Supplier Invoice No. (Optional)</label><input className="input" value={supplierInvNo} onChange={(e) => setSupplierInvNo(e.target.value)} /></div>
                <div><label className="label">Purchase Date *</label><input type="date" className="input" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
              </div>
            </section>

            <section className="card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="card-title">Easy Size-Range Purchase Entry (e.g. 8*10)</h2>
                  <p className="text-[11px] text-ink-400">Search an existing article or enter Size 8*10, enter quantities per size, and add to purchase.</p>
                </div>
                <button type="button" className="btn-outline btn-xs" onClick={() => setQuickProdOpen(true)}>
                  <PackagePlus className="h-3.5 w-3.5" /> Add New Product
                </button>
              </div>

              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-700" />
                <input
                  className="input h-10 pl-9"
                  placeholder="Search article number, product name, or colour..."
                  value={prodQuery}
                  onChange={(e) => setProdQuery(e.target.value)}
                />
                {matchingGroups.length > 0 ? (
                  <div className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                    {matchingGroups.map((g) => (
                      <button
                        key={`${g.articleNumber}-${g.colour}`}
                        type="button"
                        className="flex w-full items-center justify-between border-b border-ink-100 px-3 py-2 text-left text-[12.5px] hover:bg-gold-50"
                        onClick={() => selectArticleGroup(g)}
                      >
                        <span className="font-semibold text-ink-900">{g.articleNumber} · {g.name} ({g.colour || "Default"})</span>
                        <span className="text-[11px] text-ink-400">{g.variants.length} sizes · HSN {g.hsn}</span>
                      </button>
                    ))}
                  </div>
                ) : prodQuery.trim() ? (
                  <div className="absolute left-0 right-0 z-20 mt-1 flex items-center justify-between rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[12px] shadow-xl">
                    <span className="text-ink-500">Product not found in master.</span>
                    <button
                      type="button"
                      className="btn-primary btn-xs"
                      onClick={() => {
                        setQuickProd((prev) => ({ ...prev, articleNumber: prodQuery.trim().toUpperCase(), name: prodQuery.trim() }));
                        setQuickProdOpen(true);
                      }}
                    >
                      <Plus className="h-3 w-3" /> Add New Product
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
                <div>
                  <label className="label">Article *</label>
                  <input
                    className="input uppercase"
                    placeholder="e.g. 1221"
                    value={selectedArticle}
                    onChange={(e) => {
                      const art = e.target.value.toUpperCase();
                      setSelectedArticle(art);
                      const matched = articleGroups.find(
                        (g) => g.articleNumber.trim().toLowerCase() === art.trim().toLowerCase(),
                      );
                      if (matched) {
                        setSelectedProductId(matched.productId);
                        setSelectedProductName(matched.name);
                      } else {
                        setSelectedProductId(null);
                      }
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Product Name *</label>
                  <input
                    className="input"
                    placeholder="e.g. Walkaro Slipper"
                    value={selectedProductName}
                    onChange={(e) => setSelectedProductName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Colour</label>
                  <input
                    className="input"
                    placeholder="Black"
                    value={selectedColour}
                    onChange={(e) => setSelectedColour(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Size Series (8*10)</label>
                  <input
                    className="input"
                    value={selectedSizeRange}
                    placeholder="e.g. 7*10 or 6*9"
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedSizeRange(val);
                      if (/^\d+\s*[*xX-]\s*\d+$/.test(val.trim()) || /^\d{1,3}$/.test(val.trim())) {
                        expandManualSizeRange(val);
                      }
                    }}
                    onBlur={(e) => { if (e.target.value.trim()) expandManualSizeRange(e.target.value); }}
                  />
                </div>
                <div><label className="label">HSN Code</label><input className="input" placeholder="6402" value={selectedHsn} onChange={(e) => setSelectedHsn(e.target.value)} /></div>
                <div><label className="label">Pur. Rate *</label><input type="number" min="0" step="0.01" className="input" value={selectedPurRate} onChange={(e) => setSelectedPurRate(e.target.value)} /></div>
                <div><label className="label">Selling Price *</label><input type="number" min="0" step="0.01" className="input" placeholder="e.g. 250" value={selectedSalesRate} onChange={(e) => setSelectedSalesRate(e.target.value)} /></div>
                <div>
                  <label className="label">Disc %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    className="input"
                    value={selectedDisc}
                    onChange={(e) => setSelectedDisc(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSizeGroupToPurchase();
                      }
                    }}
                  />
                </div>
              </div>

              {sizeQuantities.length > 0 ? (
                <div className="mt-3 rounded-md border border-gold-200 bg-gold-50/40 p-3">
                  <div className="mb-2 flex items-center justify-between text-[12px] font-semibold text-ink-800">
                    <span>Enter Pairs by Size ({sizeQuantities.reduce((s, x) => s + (Number(x.qty) || 0), 0)} pairs)</span>
                    <button type="button" className="btn-primary btn-xs" onClick={addSizeGroupToPurchase}>
                      <Plus className="h-3 w-3" /> Add to Purchase
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sizeQuantities.map((sq, i) => (
                      <div key={sq.size} className="w-24 rounded border border-ink-200 bg-white p-1.5">
                        <div className="text-[10.5px] font-semibold text-ink-500">Size {sq.size}</div>
                        <input
                          type="number"
                          min="0"
                          className="input mt-0.5 h-7 px-1.5 text-[12px]"
                          placeholder="0"
                          value={sq.qty}
                          onChange={(e) =>
                            setSizeQuantities((prev) => prev.map((x, idx) => (idx === i ? { ...x, qty: e.target.value } : x)))
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {lines.length > 0 ? (
                <div className="table-wrap mt-4">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Article / Product</th>
                        <th>Colour</th>
                        <th>Size</th>
                        <th className="text-right">Qty</th>
                        <th className="text-right">Pur. Rate</th>
                        <th className="text-right">Disc%</th>
                        <th className="text-right">GST%</th>
                        <th className="text-right">Total</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l, idx) => (
                        <tr key={l.key}>
                          <td>{idx + 1}</td>
                          <td><span className="font-semibold">{l.articleNumber}</span> · {l.productName}</td>
                          <td>{l.colour || "-"}</td>
                          <td>{l.size || "-"}</td>
                          <td className="text-right">{l.quantity}</td>
                          <td className="text-right">{plainINR(l.purchaseRate)}</td>
                          <td className="text-right">{l.discountPercent}%</td>
                          <td className="text-right">{l.gstRate}%</td>
                          <td className="text-right font-semibold">{plainINR(calc.items[idx]?.lineTotal ?? 0)}</td>
                          <td className="text-right">
                            <button type="button" className="text-[11px] text-red-600 hover:underline" onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          </div>

          <div className="space-y-4">
            <section className="card p-4">
              <h2 className="card-title mb-3">Purchase Summary</h2>
              <div className="space-y-1.5 text-[12.5px]">
                <div className="flex justify-between"><span className="text-ink-500">Total Pairs</span><span className="font-semibold">{calc.totalPairs}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">{supplyType === "none" ? "Subtotal" : "Taxable Amount"}</span><span>{inr(calc.totals.taxableTotal)}</span></div>
                {supplyType !== "none" ? (
                  <div className="flex justify-between"><span className="text-ink-500">GST Total</span><span>{inr(calc.totals.gstTotal)}</span></div>
                ) : null}
                <div className="flex justify-between"><span className="text-ink-500">Round Off</span><span>{inr(calc.totals.roundOff)}</span></div>
                <div className="flex justify-between border-t border-ink-200 pt-2 text-[14px] font-bold">
                  <span>Net Purchase</span><span>{inr(calc.totals.grandTotal)}</span>
                </div>
              </div>
              <div className="mt-3 space-y-2.5 border-t border-ink-100 pt-3">
                <div>
                  <label className="label">Payment Mode</label>
                  <select className="select" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
                    <option value="credit">Credit</option>
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="label">Paid Amount</label>
                  <input type="number" min="0" step="0.01" className="input" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
                </div>
                <div className="flex justify-between text-[12px] font-semibold">
                  <span>Supplier Balance</span>
                  <span className="text-red-700">{inr(Math.max(0, num(calc.totals.grandTotal) - num(paidAmount)))}</span>
                </div>
                <div><label className="label">Remarks</label><input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                <button type="button" className="btn-primary w-full" onClick={() => savePurchase("recorded")} disabled={busy}>
                  {busy ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />} Save Purchase &amp; Update Stock
                </button>
                <button type="button" className="btn-outline w-full" onClick={() => savePurchase("draft")} disabled={busy}>
                  Save as Draft
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Quick Product Modal */}
      <Modal
        open={quickProdOpen}
        onClose={() => setQuickProdOpen(false)}
        title="Quick Add Product (Size Range)"
        subtitle="Creates product + all size variants and selects them in this purchase."
        size="lg"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setQuickProdOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={createQuickProduct} disabled={busy}>
              {busy ? <Spinner /> : null} Create &amp; Use
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2"><label className="label">Product Name *</label><input className="input" value={quickProd.name} onChange={(e) => setQuickProd({ ...quickProd, name: e.target.value })} /></div>
          <div><label className="label">Article Number *</label><input className="input uppercase" value={quickProd.articleNumber} onChange={(e) => setQuickProd({ ...quickProd, articleNumber: e.target.value.toUpperCase() })} /></div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={quickProd.category} onChange={(e) => setQuickProd({ ...quickProd, category: e.target.value })}>
              {FOOTWEAR_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div><label className="label">Colour</label><input className="input" value={quickProd.colour} onChange={(e) => setQuickProd({ ...quickProd, colour: e.target.value })} /></div>
          <div><label className="label">Size (e.g. 8*10) *</label><input className="input" value={quickProd.sizeRange} onChange={(e) => setQuickProd({ ...quickProd, sizeRange: e.target.value })} /></div>
          <div><label className="label">HSN Code *</label><input className="input" value={quickProd.hsnCode} onChange={(e) => setQuickProd({ ...quickProd, hsnCode: e.target.value })} /></div>
          <div><label className="label">MRP</label><input type="number" className="input" value={quickProd.mrp} onChange={(e) => setQuickProd({ ...quickProd, mrp: e.target.value })} /></div>
          <div><label className="label">Purchase Rate</label><input type="number" className="input" value={quickProd.purchaseRate} onChange={(e) => setQuickProd({ ...quickProd, purchaseRate: e.target.value })} /></div>
          <div><label className="label">Sales Rate</label><input type="number" className="input" value={quickProd.wholesaleRate} onChange={(e) => setQuickProd({ ...quickProd, wholesaleRate: e.target.value })} /></div>
          <div><label className="label">GST %</label><input type="number" className="input" value={quickProd.gstRate} onChange={(e) => setQuickProd({ ...quickProd, gstRate: e.target.value })} /></div>
        </div>
      </Modal>

      {/* Quick Supplier Modal */}
      <Modal
        open={quickSupOpen}
        onClose={() => setQuickSupOpen(false)}
        title="Quick Add Supplier"
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setQuickSupOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={createQuickSupplier} disabled={busy}>{busy ? <Spinner /> : null} Save Supplier</button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label">Supplier Name *</label><input className="input" value={quickSup.name} onChange={(e) => setQuickSup({ ...quickSup, name: e.target.value })} /></div>
          <div><label className="label">GSTIN</label><input className="input uppercase" maxLength={15} value={quickSup.gstin} onChange={(e) => setQuickSup({ ...quickSup, gstin: e.target.value.toUpperCase() })} /></div>
          <div><label className="label">Phone</label><input className="input" value={quickSup.phone} onChange={(e) => setQuickSup({ ...quickSup, phone: e.target.value })} /></div>
          <div>
            <label className="label">State</label>
            <select className="select" value={quickSup.stateCode} onChange={(e) => setQuickSup({ ...quickSup, stateCode: e.target.value })}>
              {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </div>
          <div><label className="label">Address</label><input className="input" value={quickSup.address} onChange={(e) => setQuickSup({ ...quickSup, address: e.target.value })} /></div>
        </div>
      </Modal>

      {/* View / Print / PDF Purchase Modal */}
      <Modal
        open={Boolean(viewPurchase)}
        onClose={() => setViewPurchase(null)}
        title={`Purchase Record · ${viewPurchase?.purchase_number ?? ""}`}
        size="xl"
        footer={
          <>
            <button
              className="btn-outline btn-sm"
              onClick={async () => {
                if (!viewPurchase) return;
                const XLSX = await import("xlsx");
                const ws = XLSX.utils.json_to_sheet(
                  (viewPurchase.items ?? []).map((it: any, idx: number) => ({
                    "#": idx + 1,
                    Article: it.article_number,
                    Product: it.product_name,
                    Colour: it.colour || "-",
                    Size: it.size || "-",
                    Qty: num(it.quantity),
                    "Pur. Rate": num(it.purchase_rate),
                    "Selling Price": num(it.sales_rate),
                    "Disc %": num(it.discount_percent),
                    Total: num(it.line_total),
                  })),
                );
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Purchase");
                XLSX.writeFile(wb, `${viewPurchase.purchase_number || "purchase"}.xlsx`);
              }}
            >
              <FileDown className="h-3.5 w-3.5" /> Excel
            </button>
            <button className="btn-outline btn-sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</button>
            <button className="btn-primary btn-sm" onClick={() => viewPurchase && downloadPdf("purchase-doc-sheet", `${viewPurchase.purchase_number || "purchase"}.pdf`)}><FileDown className="h-3.5 w-3.5" /> Download PDF</button>
          </>
        }
      >
        {viewPurchase ? (
          <div id="purchase-doc-sheet" className="bg-white p-6 text-[12px] text-ink-900">
            <div className="flex justify-between border-b border-ink-300 pb-3">
              <div>
                <div className="text-[16px] font-bold">{companyName}</div>
                <div className="text-ink-500">Purchase Record · {viewPurchase.purchase_number}</div>
              </div>
              <div className="text-right">
                <div><strong>Date:</strong> {formatDate(viewPurchase.purchase_date)}</div>
                <div><strong>Supplier Inv:</strong> {viewPurchase.supplier_invoice_no || "-"}</div>
              </div>
            </div>
            <div className="my-3">
              <strong>Supplier:</strong> {viewPurchase.supplier_name}
            </div>
            <table className="data-table">
              <thead><tr><th>#</th><th>Article</th><th>Product</th><th>Colour</th><th>Size</th><th className="text-right">Qty</th><th className="text-right">Pur. Rate</th><th className="text-right">Selling Price</th><th className="text-right">Disc%</th><th className="text-right">Total</th></tr></thead>
              <tbody>
                {(viewPurchase.items ?? []).map((it: any, idx: number) => (
                  <tr key={it.id ?? idx}>
                    <td>{idx + 1}</td><td>{it.article_number}</td><td>{it.product_name}</td><td>{it.colour}</td><td>{it.size}</td>
                    <td className="text-right">{it.quantity}</td><td className="text-right">{plainINR(it.purchase_rate)}</td><td className="text-right">{plainINR(it.sales_rate)}</td><td className="text-right">{num(it.discount_percent)}%</td><td className="text-right">{plainINR(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex justify-end gap-6 text-[13px] font-bold">
              <span>Total Pairs: {viewPurchase.total_pairs}</span>
              <span>Net Purchase: {inr(viewPurchase.grand_total)}</span>
              <span>Paid: {inr(viewPurchase.paid_amount)}</span>
              <span>Due: {inr(viewPurchase.balance_due)}</span>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Purchase Return Modal */}
      <Modal
        open={Boolean(returnPurchase)}
        onClose={() => setReturnPurchase(null)}
        title={`Purchase Return · ${returnPurchase?.purchase_number ?? ""}`}
        subtitle="Select exact article, colour, and size quantities to return. Stock and supplier payable will be reduced."
        size="lg"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setReturnPurchase(null)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={submitPurchaseReturn} disabled={busy}>{busy ? <Spinner /> : null} Confirm Return</button>
          </>
        }
      >
        {returnPurchase ? (
          <div className="space-y-3 p-4">
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Article / Product</th><th>Colour</th><th>Size</th><th className="text-right">Purchased</th><th className="text-right">Return Qty</th></tr></thead>
                <tbody>
                  {(returnPurchase.items ?? []).map((it: any) => (
                    <tr key={it.id}>
                      <td>{it.article_number} · {it.product_name}</td>
                      <td>{it.colour || "-"}</td>
                      <td>{it.size || "-"}</td>
                      <td className="text-right">{it.quantity}</td>
                      <td className="text-right">
                        <input
                          type="number"
                          min="0"
                          max={it.quantity}
                          className="input h-8 w-20 text-right"
                          value={returnQtys[it.id] ?? ""}
                          onChange={(e) => setReturnQtys((prev) => ({ ...prev, [it.id]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div><label className="label">Return Reason / Debit Note Remarks</label><input className="input" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} /></div>
          </div>
        ) : null}
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payPurchase)}
        onClose={() => setPayPurchase(null)}
        title={`Record Payment · ${payPurchase?.purchase_number ?? ""}`}
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setPayPurchase(null)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={submitPurchasePayment} disabled={busy}>{busy ? <Spinner /> : null} Record Payment</button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div><label className="label">Amount *</label><input type="number" step="0.01" className="input" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} /></div>
          <div>
            <label className="label">Mode</label>
            <select className="select" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank Transfer</option><option value="cheque">Cheque</option>
            </select>
          </div>
          <div className="sm:col-span-2"><label className="label">Reference</label><input className="input" value={payRef} onChange={(e) => setPayRef(e.target.value)} /></div>
        </div>
      </Modal>
    </div>
  );
}
