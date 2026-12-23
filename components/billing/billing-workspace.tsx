"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  PackagePlus,
  Plus,
  Printer,
  ReceiptText,
  Save,
  Search,
  Trash2,
  Truck,
  UserPlus,
  X,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { INDIAN_STATES, PAYMENT_METHODS, TRANSPORT_MODES } from "@/lib/constants";
import { todayIST } from "@/lib/dates";
import { calculateInvoiceTotals, calculateLine, d, inr, numberToIndianWords, plainINR } from "@/lib/money";
import type { ProductSearchRow } from "@/lib/types";
import {
  BillHistoryTab,
  DraftsQuotationsTab,
  GstInvoiceTab,
  type BillingListRow,
} from "@/components/billing/billing-tabs";

type CustomerOption = {
  id: string;
  name: string;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  billing_address: string | null;
  shipping_address: string | null;
  state: string | null;
  state_code: string | null;
  pin_code: string | null;
};

type TransporterOption = {
  id: string;
  name: string;
  transporter_id: string | null;
  gstin: string | null;
  phone: string | null;
  vehicles: string[];
};

type Line = {
  key: string;
  productId: string | null;
  variantId: string | null;
  name: string;
  article: string;
  hsn: string;
  size: string;
  colour: string;
  mrp: string;
  qty: string;
  unit: string;
  rate: string;
  discount: string;
  gst: string;
  stock: number | null;
};

type CustomerForm = {
  id: string | null;
  name: string;
  gstin: string;
  phone: string;
  email: string;
  billingAddress: string;
  shippingAddress: string;
  state: string;
  stateCode: string;
  pin: string;
};

type TransportForm = {
  transporterId: string;
  transporterName: string;
  transporterGstin: string;
  transporterCode: string;
  transportMode: string;
  vehicleNumber: string;
  vehicleType: string;
  distanceKm: string;
  lrNumber: string;
  transportDocumentNo: string;
  transportDocumentDate: string;
  dispatchLocation: string;
  deliveryLocation: string;
  originPinCode: string;
  destinationPinCode: string;
};

export type BillingInitialDraft = {
  id: string;
  idempotencyKey: string | null;
  invoiceDate: string;
  customer: CustomerForm;
  placeOfSupplyCode: string;
  paymentType: string;
  amountReceived: string;
  additionalCharges: string;
  additionalChargesLabel: string;
  notes: string;
  ewayPlan: string;
  transport: TransportForm;
  lines: Line[];
};

const emptyCustomer = (stateName = "Tamil Nadu", stateCode = "33"): CustomerForm => ({
  id: null,
  name: "",
  gstin: "",
  phone: "",
  email: "",
  billingAddress: "",
  shippingAddress: "",
  state: stateName,
  stateCode,
  pin: "",
});

const emptyTransport: TransportForm = {
  transporterId: "",
  transporterName: "",
  transporterGstin: "",
  transporterCode: "",
  transportMode: "Road",
  vehicleNumber: "",
  vehicleType: "",
  distanceKm: "",
  lrNumber: "",
  transportDocumentNo: "",
  transportDocumentDate: "",
  dispatchLocation: "",
  deliveryLocation: "",
  originPinCode: "",
  destinationPinCode: "",
};

function lineFromProduct(row: ProductSearchRow, unit: string): Line {
  return {
    key: `${row.variant_id}-${Date.now()}`,
    productId: row.product_id,
    variantId: row.variant_id,
    name: row.name,
    article: row.article_number,
    hsn: row.hsn_code,
    size: row.size,
    colour: row.colour,
    mrp: String(row.mrp ?? 0),
    qty: "1",
    unit: unit || row.unit || "pairs",
    rate: String(row.wholesale_rate ?? 0),
    discount: "0",
    gst: String(row.gst_rate ?? 0),
    stock: Number(row.stock_quantity ?? 0),
  };
}

export function BillingWorkspace({
  companyName,
  companyStateCode,
  companyStateName,
  companyCity,
  companyPin,
  companyConfigured = true,
  isAdmin = false,
  isDemo = false,
  units,
  customers,
  transporters,
  nextNumber,
  draft,
  initialTab = "sales",
  initialSales = [],
  initialDrafts = [],
}: {
  companyName: string;
  companyStateCode: string;
  companyStateName: string;
  companyCity: string | null;
  companyPin: string | null;
  companyConfigured?: boolean;
  isAdmin?: boolean;
  isDemo?: boolean;
  units: { box?: string; carton?: string };
  customers: CustomerOption[];
  transporters: TransporterOption[];
  nextNumber: { formatted: string; financialYear: string };
  draft: BillingInitialDraft | null;
  initialTab?: "sales" | "gst" | "drafts" | "history";
  initialSales?: BillingListRow[];
  initialDrafts?: BillingListRow[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"sales" | "gst" | "drafts" | "history">(
    draft ? "sales" : initialTab,
  );
  const isGstMode = activeTab === "gst";
  const isBillEntry = activeTab === "sales" || activeTab === "gst";
  const [linkedSalesId, setLinkedSalesId] = useState<string | null>(null);
  const unitOptions = Array.from(new Set(["pairs", units.box || "box", units.carton || "carton"]));

  const [invoiceDate, setInvoiceDate] = useState(draft?.invoiceDate ?? todayIST());
  const [customer, setCustomer] = useState<CustomerForm>(
    draft?.customer ?? emptyCustomer(companyStateName, companyStateCode),
  );
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerOpen, setCustomerOpen] = useState(false);
  const customerBoxRef = useRef<HTMLDivElement>(null);

  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(
    draft?.placeOfSupplyCode || companyStateCode,
  );
  const [lines, setLines] = useState<Line[]>(draft?.lines ?? []);
  const [paymentType, setPaymentType] = useState(draft?.paymentType ?? "cash");
  const [amountReceived, setAmountReceived] = useState(draft?.amountReceived ?? "0");
  const [receivedTouched, setReceivedTouched] = useState(Boolean(draft));
  const [additionalCharges, setAdditionalCharges] = useState(draft?.additionalCharges ?? "0");
  const [additionalChargesLabel, setAdditionalChargesLabel] = useState(
    draft?.additionalChargesLabel ?? "Freight / Other Charges",
  );
  const [notes, setNotes] = useState(draft?.notes ?? "");
  const [transport, setTransport] = useState<TransportForm>(draft?.transport ?? emptyTransport);
  const [transportOpen, setTransportOpen] = useState(false);

  const [productQuery, setProductQuery] = useState("");
  const [results, setResults] = useState<ProductSearchRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const productInputRef = useRef<HTMLInputElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);
  const amountReceivedRef = useRef<HTMLInputElement>(null);
  const catalogRef = useRef<ProductSearchRow[]>([]);
  const searchCacheRef = useRef<Map<string, ProductSearchRow[]>>(new Map());
  const searchReqIdRef = useRef(0);
  const lineRefs = useRef<Map<string, { qty?: HTMLInputElement | null; rate?: HTMLInputElement | null; discount?: HTMLInputElement | null }>>(new Map());
  const pendingFocusKeyRef = useRef<string | null>(null);
  const addingGuardRef = useRef(false);

  function focusAndSelect(el: HTMLInputElement | null | undefined) {
    if (!el) return;
    el.scrollIntoView({ block: "nearest", behavior: "auto" });
    el.focus();
    el.select();
  }

  function setLineRef(key: string, field: "qty" | "rate" | "discount", el: HTMLInputElement | null) {
    const entry = lineRefs.current.get(key) ?? {};
    entry[field] = el;
    lineRefs.current.set(key, entry);
  }

  const [idemKey] = useState(() => draft?.idempotencyKey || safeUuid());
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newProductOpen, setNewProductOpen] = useState(false);
  const recoveryKey = `fw_unsaved_invoice_${draft?.id ?? "new"}`;

  // Restore unsaved lines if interrupted by temporary network/browser hiccup
  useEffect(() => {
    if (draft) return;
    try {
      const raw = window.sessionStorage.getItem(recoveryKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (Array.isArray(saved?.lines) && saved.lines.length > 0 && lines.length === 0) {
        setLines(saved.lines);
        if (saved.customer?.name) setCustomer(saved.customer);
        if (saved.notes) setNotes(saved.notes);
      }
    } catch {
      /* ignore storage errors */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      if (lines.length > 0 || customer.name.trim()) {
        window.sessionStorage.setItem(recoveryKey, JSON.stringify({ lines, customer, notes }));
      } else {
        window.sessionStorage.removeItem(recoveryKey);
      }
    } catch {
      /* ignore storage errors */
    }
  }, [lines, customer, notes, recoveryKey]);

  const supplyType = placeOfSupplyCode === companyStateCode ? "intra" : "inter";

  const calculations = useMemo(
    () =>
      lines.map((line) => {
        const calc = calculateLine({
          quantity: line.qty,
          rate: line.rate,
          discountPercent: line.discount,
          gstRate: isGstMode ? line.gst : "0",
          supplyType,
          unitFactor: line.unit === (units.box || "box") ? 12 : line.unit === (units.carton || "carton") ? 120 : 1,
        });
        return { line, calc };
      }),
    [lines, supplyType, isGstMode, units.box, units.carton],
  );

  const totals = useMemo(
    () =>
      calculateInvoiceTotals({
        items: calculations.map((entry) => entry.calc),
        additionalCharges: additionalCharges || 0,
      }),
    [calculations, additionalCharges],
  );

  useEffect(() => {
    if (!receivedTouched) {
      setAmountReceived(paymentType === "credit" ? "0" : totals.grandTotal);
    }
  }, [totals.grandTotal, paymentType, receivedTouched]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (customerBoxRef.current && !customerBoxRef.current.contains(event.target as Node)) {
        setCustomerOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  // Preload active product catalog once for instant (<5ms) local search
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/products/search?q=", { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.items)) {
          catalogRef.current = data.items;
          searchCacheRef.current.set("", data.items);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const q = productQuery.trim();
    const key = q.toLowerCase();
    const reqId = ++searchReqIdRef.current;
    setSearchError(null);

    // 1. Instant cached match
    const cached = searchCacheRef.current.get(key);
    if (cached) {
      setResults(cached);
      setActiveResult(0);
      setSearching(false);
      return;
    }

    // 2. Instant local catalog match (kept visible while remote search verifies)
    let localMatches: ProductSearchRow[] = [];
    if (q && catalogRef.current.length > 0) {
      localMatches = catalogRef.current
        .filter(
          (item) =>
            item.name.toLowerCase().includes(key) ||
            item.article_number.toLowerCase().includes(key) ||
            (item.sku ?? "").toLowerCase().includes(key) ||
            (item.brand ?? "").toLowerCase().includes(key) ||
            (item.category ?? "").toLowerCase().includes(key) ||
            item.size.toLowerCase().includes(key) ||
            item.colour.toLowerCase().includes(key),
        )
        .slice(0, 40);
      if (localMatches.length > 0) {
        setResults(localMatches);
        setActiveResult(0);
      }
    } else if (!q) {
      setResults(catalogRef.current.slice(0, 40));
      setActiveResult(0);
      setSearching(false);
      return;
    }

    // 3. Debounced remote search with AbortController, 8s timeout & sequence guard
    const controller = new AbortController();
    setSearching(true);
    const timeoutId = window.setTimeout(() => {
      controller.abort();
      if (reqId === searchReqIdRef.current) {
        setSearching(false);
        if (localMatches.length === 0) {
          setSearchError("Search timed out. Please retry.");
        }
      }
    }, 8000);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/products/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || reqId !== searchReqIdRef.current) return;
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || !Array.isArray(data.items)) {
          if (localMatches.length === 0) {
            setSearchError(data?.error ?? "Could not load products. Check your connection.");
          }
          return;
        }
        const items = data.items as ProductSearchRow[];
        searchCacheRef.current.set(key, items);
        if (items.length > 0 || localMatches.length === 0) {
          setResults(items);
          setActiveResult(0);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError" && reqId === searchReqIdRef.current) {
          if (localMatches.length === 0) {
            setSearchError("Network error while searching products.");
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (reqId === searchReqIdRef.current) {
          setSearching(false);
        }
      }
    }, 150);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(timeoutId);
      setSearching(false);
    };
  }, [productQuery]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers.slice(0, 20);
    return customers
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.phone ?? "").toLowerCase().includes(q) ||
          (item.gstin ?? "").toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [customers, customerQuery]);

  useEffect(() => {
    if (!pendingFocusKeyRef.current) return;
    const key = pendingFocusKeyRef.current;
    const qtyEl = lineRefs.current.get(key)?.qty;
    if (qtyEl) {
      pendingFocusKeyRef.current = null;
      window.requestAnimationFrame(() => focusAndSelect(qtyEl));
    }
  }, [lines]);

  const displayedResults = useMemo(() => {
    if (!isGstMode) return results;
    const byProduct = new Map<string, ProductSearchRow>();
    for (const r of results) {
      const existing = byProduct.get(r.product_id);
      if (!existing) {
        byProduct.set(r.product_id, { ...r, stock_quantity: Number(r.stock_quantity ?? 0) });
      } else {
        existing.stock_quantity = Number(existing.stock_quantity ?? 0) + Number(r.stock_quantity ?? 0);
      }
    }
    return Array.from(byProduct.values());
  }, [results, isGstMode]);

  function addProduct(row: ProductSearchRow) {
    if (addingGuardRef.current) return;
    addingGuardRef.current = true;
    window.setTimeout(() => {
      addingGuardRef.current = false;
    }, 100);

    const unit = row.unit || "pairs";
    const existing = isGstMode
      ? lines.find((line) => line.productId === row.product_id && !line.variantId)
      : lines.find((line) => line.variantId === row.variant_id);
    if (existing) {
      pendingFocusKeyRef.current = existing.key;
      setLines((prev) =>
        prev.map((line) =>
          line.key === existing.key ? { ...line, qty: String(d(line.qty).plus(1).toNumber()) } : line,
        ),
      );
    } else {
      const baseLine = lineFromProduct(row, unit);
      const nextLine: Line = isGstMode
        ? { ...baseLine, variantId: null, size: "", colour: "" }
        : baseLine;
      pendingFocusKeyRef.current = nextLine.key;
      setLines((prev) => [...prev, nextLine]);
    }
    setProductQuery("");
    setResults([]);
    setSearchOpen(false);
  }

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((line) => line.key !== key));
  }

  function selectCustomer(item: CustomerOption) {
    setCustomer({
      id: item.id,
      name: item.name,
      gstin: item.gstin ?? "",
      phone: item.phone ?? "",
      email: item.email ?? "",
      billingAddress: item.billing_address ?? "",
      shippingAddress: item.shipping_address ?? item.billing_address ?? "",
      state: item.state ?? "",
      stateCode: item.state_code ?? "",
      pin: item.pin_code ?? "",
    });
    if (item.state_code) setPlaceOfSupplyCode(item.state_code);
    setCustomerQuery("");
    setCustomerOpen(false);
  }

  function selectTransporter(item: TransporterOption) {
    setTransport((prev) => ({
      ...prev,
      transporterId: item.id,
      transporterName: item.name,
      transporterGstin: item.gstin ?? "",
      transporterCode: item.transporter_id ?? "",
      vehicleNumber: prev.vehicleNumber || item.vehicles?.[0] || "",
    }));
    toast(`Transporter ${item.name} selected.`);
  }

  function buildPayload(status: "draft" | "issued") {
    return {
      id: draftId,
      status,
      billType: isGstMode ? "gst_invoice" : "sales_bill",
      linkedSalesId: isGstMode ? linkedSalesId : null,
      idempotencyKey: idemKey,
      invoiceDate,
      customer: {
        id: customer.id,
        name: customer.name,
        gstin: customer.gstin,
        phone: customer.phone,
        email: customer.email,
        billingAddress: customer.billingAddress,
        shippingAddress: customer.shippingAddress || customer.billingAddress,
        billingState: customer.state,
        billingStateCode: customer.stateCode,
        billingPin: customer.pin,
        shippingState: customer.state,
        shippingStateCode: customer.stateCode,
        shippingPin: customer.pin,
      },
      placeOfSupply:
        INDIAN_STATES.find((state) => state.code === placeOfSupplyCode)?.name || companyStateName,
      placeOfSupplyCode,
      paymentType,
      amountReceived: Number(amountReceived) || 0,
      additionalCharges: Number(additionalCharges) || 0,
      additionalChargesLabel,
      notes,
      ewayPlan: "not_required",
      transport: {
        transporterId: transport.transporterId || null,
        transporterName: transport.transporterName,
        transporterGstin: transport.transporterGstin,
        transporterCode: transport.transporterCode,
        transportMode: transport.transportMode,
        vehicleNumber: transport.vehicleNumber,
        vehicleType: transport.vehicleType,
        distanceKm: Number(transport.distanceKm) || 0,
        lrNumber: transport.lrNumber,
        transportDocumentNo: transport.transportDocumentNo,
        transportDocumentDate: transport.transportDocumentDate,
        dispatchLocation: transport.dispatchLocation || companyCity || "",
        deliveryLocation: transport.deliveryLocation || customer.shippingAddress,
        originPinCode: transport.originPinCode || companyPin || "",
        destinationPinCode: transport.destinationPinCode || customer.pin,
      },
      items: lines.map((line) => ({
        productId: line.productId,
        variantId: line.variantId,
        description: line.name,
        hsnCode: line.hsn,
        articleNumber: line.article,
        size: line.size,
        colour: line.colour,
        mrp: Number(line.mrp) || 0,
        quantity: Number(line.qty) || 0,
        unit: line.unit,
        rate: Number(line.rate) || 0,
        discountPercent: Number(line.discount) || 0,
        gstRate: isGstMode ? Number(line.gst) || 0 : 0,
      })),
    };
  }

  function clearBill() {
    setDraftId(null);
    setCustomer(emptyCustomer(companyStateName, companyStateCode));
    setCustomerQuery("");
    setLines([]);
    setPaymentType("cash");
    setAmountReceived("0");
    setReceivedTouched(false);
    setAdditionalCharges("0");
    setNotes("");
    setTransport(emptyTransport);
    setProductQuery("");
    try {
      window.sessionStorage.removeItem(recoveryKey);
    } catch {
      /* ignore */
    }
    focusAndSelect(productInputRef.current);
  }

  async function save(status: "draft" | "issued", printAfter = false) {
    if (!customer.name.trim()) {
      toast("Enter or select a customer name (or click Walk-in).", "error");
      return;
    }
    if (!lines.length) {
      toast("Add at least one product to the invoice.", "error");
      return;
    }
    if (lines.some((line) => !(Number(line.qty) > 0))) {
      toast("Every line must have a quantity greater than zero.", "error");
      return;
    }
    if (
      status === "issued" &&
      d(totals.grandTotal).minus(d(amountReceived)).greaterThan(0.01) &&
      customer.name.trim().toLowerCase() === "walk-in customer" &&
      !customer.phone.trim() &&
      !customer.id
    ) {
      toast("Credit or partial-payment sales require an identified customer (name & phone or saved customer).", "error");
      customerInputRef.current?.focus();
      return;
    }
    setBusy(status);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(status)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the invoice.");
      if (status === "draft") {
        toast(data.duplicate ? "Quotation / Draft already saved." : "Quotation / Draft saved.");
        setDraftId(data.id);
        if (printAfter) {
          router.push(`/invoices/${data.id}?print=1`);
        } else {
          router.replace(`/billing?draft=${data.id}`);
          router.refresh();
        }
        return;
      }
      toast(`Invoice ${data.invoiceNumber ?? ""} issued.`);
      try {
        window.sessionStorage.removeItem(recoveryKey);
      } catch {
        /* ignore */
      }
      const id = data.id as string;
      router.push(printAfter ? `/invoices/${id}?print=1` : `/invoices/${id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the invoice.", "error");
    } finally {
      setBusy(null);
    }
  }

  function onProductKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSearchOpen(true);
      setActiveResult((prev) => Math.min(prev + 1, Math.max(displayedResults.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveResult((prev) => Math.max(prev - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (!searchOpen && productQuery.trim()) {
        setSearchOpen(true);
        return;
      }
      const row = displayedResults[activeResult];
      if (row) addProduct(row);
    } else if (event.key === "Escape") {
      setSearchOpen(false);
    }
  }

  const received = d(amountReceived);
  const balance = d(totals.grandTotal).minus(received);

  useEffect(() => {
    function onGlobalKeyDown(e: KeyboardEvent) {
      if (e.key === "F2") {
        e.preventDefault();
        setActiveTab("sales");
        clearBill();
      } else if (e.key === "F3") {
        e.preventDefault();
        setActiveTab("sales");
        focusAndSelect(productInputRef.current);
      } else if (e.key === "F4") {
        e.preventDefault();
        setActiveTab("sales");
        focusAndSelect(customerInputRef.current);
      } else if (e.key === "F6") {
        e.preventDefault();
        setActiveTab("drafts");
      } else if (e.key === "F7") {
        e.preventDefault();
        if (isBillEntry) void save("draft", true);
      } else if (e.key === "F8") {
        e.preventDefault();
        if (!isBillEntry) setActiveTab("sales");
        focusAndSelect(amountReceivedRef.current);
      } else if (e.key === "F9") {
        e.preventDefault();
        if (isBillEntry) void save("issued");
      } else if (e.key === "F10") {
        e.preventDefault();
        if (isBillEntry) void save("issued", true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setCustomerOpen(false);
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  });

  return (
    <div className="page-wrap">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="page-title">Billing</h1>
            {draftId ? <span className="badge border-amber-300 bg-amber-50 text-amber-800">Draft / Quotation</span> : null}
          </div>
          <p className="page-subtitle">
            {companyName} · Keyboard-first: F2 New · F3 Product · F4 Customer · F7 Quotation PDF · F9 Complete · F10 Print
          </p>
        </div>
        {isBillEntry ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-outline btn-sm" onClick={clearBill} disabled={busy !== null}>
              Clear Bill (F2)
            </button>
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={() => save("draft")}
              disabled={busy !== null}
            >
              {busy === "draft" ? <Spinner /> : <Save className="h-3.5 w-3.5" />} Save Draft
            </button>
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={() => save("draft", true)}
              disabled={busy !== null}
            >
              <Printer className="h-3.5 w-3.5" /> Quotation PDF (F7)
            </button>
            <button
              type="button"
              className="btn-dark btn-sm"
              onClick={() => save("issued", true)}
              disabled={busy !== null}
            >
              {busy === "issued" ? <Spinner /> : <Printer className="h-3.5 w-3.5" />} Save &amp; Print (F10)
            </button>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => save("issued")}
              disabled={busy !== null}
            >
              {busy === "issued" ? <Spinner /> : <CheckCircle2 className="h-3.5 w-3.5" />} Complete Sale (F9)
            </button>
          </div>
        ) : null}
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5 border-b border-ink-200 pb-2">
        {[
          { id: "sales" as const, label: "1. Sales Bill" },
          { id: "gst" as const, label: "2. GST Invoice" },
          { id: "drafts" as const, label: "3. Drafts & Quotations" },
          { id: "history" as const, label: "4. Bill History" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
              activeTab === tab.id
                ? "bg-[#155EEF] text-white shadow-sm"
                : "bg-white text-ink-600 border border-ink-200 hover:bg-ink-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "drafts" ? (
        <DraftsQuotationsTab
          initialDrafts={initialDrafts}
          onEditDraft={(id) => {
            router.push(`/billing?draft=${id}`);
          }}
        />
      ) : null}
      {activeTab === "history" ? <BillHistoryTab initialBills={initialSales} /> : null}
      {isBillEntry ? (
        <>
          {isGstMode ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-2 text-[12px] text-blue-950">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">GST Invoice (Product-wise):</span>
                <span>Enter product total quantity without mandatory size selection, or link an existing Sales Bill:</span>
              </div>
              <select
                className="select h-8 w-64 text-[12px]"
                value={linkedSalesId ?? ""}
                onChange={async (e) => {
                  const sid = e.target.value;
                  if (!sid) {
                    setLinkedSalesId(null);
                    return;
                  }
                  const res = await fetch(`/api/invoices?id=${sid}`);
                  const inv = await res.json().catch(() => null);
                  if (!res.ok || !inv) {
                    toast("Could not load selected Sales Bill.", "error");
                    return;
                  }
                  setLinkedSalesId(sid);
                  setCustomer({
                    id: inv.customer_id,
                    name: inv.customer_name || "",
                    gstin: inv.customer_gstin || "",
                    phone: inv.customer_phone || "",
                    email: inv.customer_email || "",
                    billingAddress: inv.billing_address || "",
                    shippingAddress: inv.shipping_address || "",
                    state: inv.billing_state || "",
                    stateCode: inv.billing_state_code || "",
                    pin: inv.billing_pin_code || "",
                  });
                  if (inv.place_of_supply_code) setPlaceOfSupplyCode(inv.place_of_supply_code);
                  setLines(
                    (inv.items ?? []).map((item: any, idx: number) => ({
                      key: `linked-${idx}-${Date.now()}`,
                      productId: item.product_id,
                      variantId: item.variant_id,
                      name: item.description,
                      article: item.article_number || "",
                      hsn: item.hsn_code || "6402",
                      size: item.size || "",
                      colour: item.colour || "",
                      mrp: String(item.mrp ?? 0),
                      qty: String(item.quantity ?? 0),
                      unit: item.unit || "pairs",
                      rate: String(item.rate ?? 0),
                      discount: String(item.discount_percent ?? 0),
                      gst: String(item.gst_rate || 12),
                      stock: null,
                    })),
                  );
                  toast(`Linked Sales Bill ${inv.invoice_number} (no duplicate stock deduction).`);
                }}
              >
                <option value="">New GST Invoice (standalone)</option>
                {initialSales
                  .filter((s) => s.status === "issued")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Link {s.invoice_number} · {s.customer_name} ({inr(s.grand_total)})
                    </option>
                  ))}
              </select>
            </div>
          ) : null}

      {!companyConfigured && !isDemo ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-900">
          <span>
            Business Name or GSTIN is not configured yet. You can create products, customers, and save invoice drafts;
            configure Business Settings before issuing a real GST tax invoice.
          </span>
          {isAdmin ? (
            <Link href="/settings" className="btn-dark btn-sm shrink-0">
              Open Business Settings
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <section className="card">
            <div className="card-header">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-gold-700" />
                <h2 className="card-title">Customer &amp; invoice details</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-outline btn-xs"
                  onClick={() => {
                    setCustomer({
                      ...emptyCustomer(companyStateName, companyStateCode),
                      name: "Walk-in Customer",
                    });
                    setCustomerQuery("Walk-in Customer");
                    setCustomerOpen(false);
                  }}
                >
                  Walk-in
                </button>
                <button type="button" className="btn-outline btn-xs" onClick={() => setNewCustomerOpen(true)}>
                  <Plus className="h-3 w-3" /> New customer
                </button>
              </div>
            </div>
            <div className="card-body">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="md:col-span-2" ref={customerBoxRef}>
                  <label className="label">Find customer (F4)</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                    <input
                      ref={customerInputRef}
                      className="input pl-8"
                      placeholder="Search by name, phone or GSTIN, or type a new name"
                      value={customerQuery || customer.name}
                      onChange={(event) => {
                        setCustomerQuery(event.target.value);
                        setCustomer((prev) => ({
                          ...prev,
                          id: null,
                          name: event.target.value,
                        }));
                        setCustomerOpen(true);
                      }}
                      onFocus={() => {
                        setCustomerOpen(true);
                        if (!customerQuery) setCustomerQuery(customer.name);
                      }}
                    />
                    {customerOpen ? (
                      <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                        {filteredCustomers.length === 0 ? (
                          <div className="px-3 py-3 text-[12px] text-ink-500">
                            No matching customer.
                            <button
                              type="button"
                              className="ml-2 font-semibold text-gold-700 hover:underline"
                              onClick={() => {
                                setNewCustomerOpen(true);
                                setCustomerOpen(false);
                              }}
                            >
                              Create new
                            </button>
                          </div>
                        ) : (
                          filteredCustomers.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="flex w-full items-start justify-between gap-3 border-b border-ink-100 px-3 py-2 text-left last:border-b-0 hover:bg-gold-50/60"
                              onClick={() => selectCustomer(item)}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[12.5px] font-semibold text-ink-800">
                                  {item.name}
                                </span>
                                <span className="block truncate text-[10.5px] text-ink-400">
                                  {[item.phone, item.gstin || "Unregistered", item.state].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                              <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-300" />
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div>
                  <label className="label">Invoice date *</label>
                  <input
                    type="date"
                    className="input"
                    value={invoiceDate}
                    onChange={(event) => setInvoiceDate(event.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Customer name *</label>
                  <input
                    className="input"
                    value={customer.name}
                    onChange={(event) => setCustomer({ ...customer, name: event.target.value })}
                    placeholder="Customer / firm name"
                  />
                </div>
                <div>
                  <label className="label">Phone</label>
                  <input
                    className="input"
                    value={customer.phone}
                    onChange={(event) => setCustomer({ ...customer, phone: event.target.value })}
                  />
                </div>
                {isGstMode ? (
                  <div>
                    <label className="label">GSTIN</label>
                    <input
                      className="input uppercase"
                      maxLength={15}
                      value={customer.gstin}
                      onChange={(event) => setCustomer({ ...customer, gstin: event.target.value.toUpperCase() })}
                      placeholder="Unregistered (B2C) if blank"
                    />
                  </div>
                ) : null}
                <div>
                  <label className="label">State</label>
                  <select
                    className="select"
                    value={customer.stateCode || ""}
                    onChange={(event) => {
                      const state = INDIAN_STATES.find((s) => s.code === event.target.value);
                      setCustomer({
                        ...customer,
                        stateCode: event.target.value,
                        state: state?.name ?? "",
                      });
                    }}
                  >
                    <option value="">Select state</option>
                    {INDIAN_STATES.map((state) => (
                      <option key={state.code} value={state.code}>
                        {state.name} ({state.code})
                      </option>
                    ))}
                  </select>
                </div>
                {isGstMode ? (
                  <div>
                    <label className="label">Place of supply *</label>
                    <select
                      className="select"
                      value={placeOfSupplyCode}
                      onChange={(event) => setPlaceOfSupplyCode(event.target.value)}
                    >
                      {INDIAN_STATES.map((state) => (
                        <option key={state.code} value={state.code}>
                          {state.name} ({state.code})
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-[10.5px] text-ink-400">
                      {supplyType === "intra"
                        ? "Intra-state supply: CGST + SGST will be applied."
                        : "Inter-state supply: IGST will be applied."}
                    </div>
                  </div>
                ) : null}
                <div>
                  <label className="label">Billing address</label>
                  <textarea
                    className="textarea min-h-[60px]"
                    rows={2}
                    value={customer.billingAddress}
                    onChange={(event) => setCustomer({ ...customer, billingAddress: event.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Shipping address</label>
                  <textarea
                    className="textarea min-h-[60px]"
                    rows={2}
                    value={customer.shippingAddress}
                    onChange={(event) => setCustomer({ ...customer, shippingAddress: event.target.value })}
                    placeholder="Defaults to billing address"
                  />
                </div>
                <div>
                  <label className="label">PIN code</label>
                  <input
                    className="input"
                    maxLength={6}
                    value={customer.pin}
                    onChange={(event) =>
                      setCustomer({ ...customer, pin: event.target.value.replace(/\D/g, "") })
                    }
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div className="flex items-center gap-2">
                <PackagePlus className="h-4 w-4 text-gold-700" />
                <h2 className="card-title">Items</h2>
                <span className="badge border-ink-200 bg-ink-50 text-ink-600">{lines.length} line{lines.length === 1 ? "" : "s"}</span>
              </div>
              <button type="button" className="btn-outline btn-xs" onClick={() => setNewProductOpen(true)}>
                <Plus className="h-3 w-3" /> Quick add product
              </button>
            </div>

            <div className="relative border-b border-ink-100 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-700" />
                <input
                  ref={productInputRef}
                  className="input h-11 pl-9"
                  placeholder="Search product name, article, SKU, category, size or colour — press Enter to add"
                  value={productQuery}
                  onChange={(event) => {
                    setProductQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onKeyDown={onProductKeyDown}
                />
                {searching ? <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" /> : null}
              </div>
              {searchOpen && productQuery.trim() ? (
                <div className="absolute left-3 right-3 z-30 mt-1 max-h-80 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                  {displayedResults.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-[12px] text-ink-500">
                      {searchError ? (
                        <span className="text-red-600">{searchError}</span>
                      ) : searching ? (
                        <span>Searching...</span>
                      ) : (
                        <>
                          <span>No matching active product variant.</span>
                          <button
                            type="button"
                            className="btn-primary btn-xs"
                            onClick={() => {
                              setSearchOpen(false);
                              setNewProductOpen(true);
                            }}
                          >
                            <Plus className="h-3 w-3" /> Add New Product
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    displayedResults.map((row, index) => (
                      <button
                        key={isGstMode ? row.product_id : row.variant_id}
                        type="button"
                        className={`flex w-full items-center justify-between gap-3 border-b border-ink-100 px-3 py-2 text-left last:border-b-0 ${
                          index === activeResult ? "bg-gold-50" : "hover:bg-ink-50"
                        }`}
                        onMouseEnter={() => setActiveResult(index)}
                        onClick={() => addProduct(row)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] font-semibold text-ink-800">
                            {row.name} <span className="font-normal text-ink-400">· {row.article_number}</span>
                          </span>
                          <span className="block truncate text-[10.5px] text-ink-400">
                            {isGstMode
                              ? `Product-wise · HSN ${row.hsn_code} · GST ${Number(row.gst_rate)}%`
                              : `Size ${row.size || "-"} · ${row.colour || "-"}`}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-3 text-right">
                          <span className="text-[12px] font-semibold text-ink-800">₹{plainINR(row.wholesale_rate)}</span>
                          <span
                            className={`text-[10.5px] font-semibold ${
                              Number(row.stock_quantity) <= 0 ? "text-red-600" : "text-emerald-700"
                            }`}
                          >
                            {Number(row.stock_quantity).toFixed(0)} in stock
                          </span>
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            {lines.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gold-50 text-gold-700">
                  <PackagePlus className="h-5 w-5" />
                </div>
                <p className="mt-2 text-[13px] font-semibold text-ink-700">No items added yet</p>
                <p className="mt-0.5 text-[11.5px] text-ink-400">
                  Search above and press Enter, or click a variant to add it to this invoice.
                </p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="w-full min-w-[940px] border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="bg-ink-50/70 text-[10px] uppercase tracking-wide text-ink-500">
                      <th className="border-b border-ink-200 px-2 py-2">#</th>
                      <th className="border-b border-ink-200 px-2 py-2">Item</th>
                      {isGstMode ? <th className="border-b border-ink-200 px-1 py-2">HSN</th> : null}
                      <th className="border-b border-ink-200 px-1 py-2">Qty</th>
                      <th className="border-b border-ink-200 px-1 py-2">Unit</th>
                      <th className="border-b border-ink-200 px-1 py-2">Rate</th>
                      <th className="border-b border-ink-200 px-1 py-2">Disc %</th>
                      {isGstMode ? <th className="border-b border-ink-200 px-1 py-2">GST %</th> : null}
                      <th className="border-b border-ink-200 px-2 py-2 text-right">Amount</th>
                      <th className="border-b border-ink-200 px-1 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {calculations.map(({ line, calc }, index) => {
                      const overStock = line.stock !== null && Number(line.qty) > line.stock;
                      return (
                        <tr key={line.key} className="align-top">
                          <td className="border-b border-ink-100 px-2 py-2 text-ink-400">{index + 1}</td>
                          <td className="border-b border-ink-100 px-2 py-2">
                            <div className="max-w-[240px] truncate font-semibold text-ink-800">{line.name}</div>
                            <div className="text-[10px] text-ink-400">
                              {line.article}
                              {!isGstMode ? ` · ${line.size || "-"} / ${line.colour || "-"}` : " · Product-wise"}
                              {` · MRP ₹${plainINR(line.mrp)}`}
                            </div>
                            {overStock ? (
                              <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                                <AlertTriangle className="h-3 w-3" /> Only {line.stock} in stock
                              </div>
                            ) : null}
                          </td>
                          {isGstMode ? (
                            <td className="border-b border-ink-100 px-1 py-2">
                              <input
                                className="input h-8 w-[64px] px-1.5 text-[11px]"
                                value={line.hsn}
                                onChange={(event) => updateLine(line.key, { hsn: event.target.value })}
                              />
                            </td>
                          ) : null}
                          <td className="border-b border-ink-100 px-1 py-2">
                            <input
                              ref={(el) => setLineRef(line.key, "qty", el)}
                              type="number"
                              min="0.001"
                              step="0.001"
                              className="input h-8 w-[68px] px-1.5 text-[11px]"
                              value={line.qty}
                              onChange={(event) => updateLine(line.key, { qty: event.target.value })}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  if (!(Number(line.qty) > 0)) {
                                    toast("Enter a quantity greater than zero.", "error");
                                    focusAndSelect(event.currentTarget);
                                    return;
                                  }
                                  focusAndSelect(lineRefs.current.get(line.key)?.rate);
                                }
                              }}
                            />
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2">
                            <select
                              className="select h-8 w-[74px] px-1.5 text-[11px]"
                              value={line.unit}
                              onChange={(event) => updateLine(line.key, { unit: event.target.value })}
                            >
                              {unitOptions.map((unit) => (
                                <option key={unit} value={unit}>
                                  {unit}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2">
                            <input
                              ref={(el) => setLineRef(line.key, "rate", el)}
                              type="number"
                              min="0"
                              step="0.01"
                              className="input h-8 w-[78px] px-1.5 text-[11px]"
                              value={line.rate}
                              onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  focusAndSelect(lineRefs.current.get(line.key)?.discount);
                                }
                              }}
                            />
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2">
                            <input
                              ref={(el) => setLineRef(line.key, "discount", el)}
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              className="input h-8 w-[62px] px-1.5 text-[11px]"
                              value={line.discount}
                              onChange={(event) => updateLine(line.key, { discount: event.target.value })}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  setProductQuery("");
                                  setResults([]);
                                  setSearchOpen(false);
                                  focusAndSelect(productInputRef.current);
                                }
                              }}
                            />
                          </td>
                          {isGstMode ? (
                            <td className="border-b border-ink-100 px-1 py-2">
                              <input
                                type="number"
                                min="0"
                                max="50"
                                step="0.01"
                                className="input h-8 w-[62px] px-1.5 text-[11px]"
                                value={line.gst}
                                onChange={(event) => updateLine(line.key, { gst: event.target.value })}
                              />
                            </td>
                          ) : null}
                          <td className="border-b border-ink-100 px-2 py-2 text-right">
                            <div className="font-semibold text-ink-800">₹{plainINR(calc.lineTotal)}</div>
                            {isGstMode ? (
                              <div className="text-[9.5px] text-ink-400">
                                Tax ₹{plainINR(calc.gstAmount)}
                              </div>
                            ) : null}
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2 text-center">
                            <button
                              type="button"
                              className="rounded p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600"
                              onClick={() => removeLine(line.key)}
                              aria-label="Remove item"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-gold-700" />
                <h2 className="card-title">Transport &amp; notes</h2>
                <span className="badge border-amber-200 bg-amber-50 text-amber-800">E-Way: demo only</span>
              </div>
              <button type="button" className="btn-ghost btn-xs" onClick={() => setTransportOpen((v) => !v)}>
                {transportOpen ? "Hide" : "Show"} transport details
              </button>
            </div>
            <div className="card-body space-y-3">
              {transportOpen ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="label">Saved transporter</label>
                      <select
                        className="select"
                        value={transport.transporterId}
                        onChange={(event) => {
                          const item = transporters.find((t) => t.id === event.target.value);
                          if (item) selectTransporter(item);
                          else setTransport({ ...transport, transporterId: "" });
                        }}
                      >
                        <option value="">Select or type below</option>
                        {transporters.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label">Transporter name</label>
                      <input
                        className="input"
                        value={transport.transporterName}
                        onChange={(event) => setTransport({ ...transport, transporterName: event.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label">Transporter GSTIN</label>
                      <input
                        className="input uppercase"
                        maxLength={15}
                        value={transport.transporterGstin}
                        onChange={(event) => setTransport({ ...transport, transporterGstin: event.target.value.toUpperCase() })}
                      />
                    </div>
                    <div>
                      <label className="label">Transport mode</label>
                      <select
                        className="select"
                        value={transport.transportMode}
                        onChange={(event) => setTransport({ ...transport, transportMode: event.target.value })}
                      >
                        {TRANSPORT_MODES.map((mode) => (
                          <option key={mode} value={mode}>
                            {mode}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label">Vehicle number</label>
                      <input
                        className="input uppercase"
                        value={transport.vehicleNumber}
                        onChange={(event) => setTransport({ ...transport, vehicleNumber: event.target.value.toUpperCase() })}
                      />
                    </div>
                    <div>
                      <label className="label">Vehicle type</label>
                      <input
                        className="input"
                        value={transport.vehicleType}
                        onChange={(event) => setTransport({ ...transport, vehicleType: event.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label">Distance (km)</label>
                      <input
                        type="number"
                        min="0"
                        className="input"
                        value={transport.distanceKm}
                        onChange={(event) => setTransport({ ...transport, distanceKm: event.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label">LR number</label>
                      <input
                        className="input"
                        value={transport.lrNumber}
                        onChange={(event) => setTransport({ ...transport, lrNumber: event.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label">Dispatch location</label>
                      <input
                        className="input"
                        value={transport.dispatchLocation}
                        onChange={(event) => setTransport({ ...transport, dispatchLocation: event.target.value })}
                        placeholder={companyCity ?? ""}
                      />
                    </div>
                    <div>
                      <label className="label">Delivery location</label>
                      <input
                        className="input"
                        value={transport.deliveryLocation}
                        onChange={(event) => setTransport({ ...transport, deliveryLocation: event.target.value })}
                      />
                    </div>
                    <div>
                      <label className="label">Origin PIN</label>
                      <input
                        className="input"
                        maxLength={6}
                        value={transport.originPinCode}
                        onChange={(event) =>
                          setTransport({ ...transport, originPinCode: event.target.value.replace(/\D/g, "") })
                        }
                        placeholder={companyPin ?? ""}
                      />
                    </div>
                    <div>
                      <label className="label">Destination PIN</label>
                      <input
                        className="input"
                        maxLength={6}
                        value={transport.destinationPinCode}
                        onChange={(event) =>
                        setTransport({ ...transport, destinationPinCode: event.target.value.replace(/\D/g, "") })
                      }
                    />
                  </div>
                </div>
              </>
            ) : (
                <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-500">
                  <span>
                    {transport.transporterName
                      ? `Transporter: ${transport.transporterName}${transport.vehicleNumber ? ` · ${transport.vehicleNumber}` : ""}`
                      : "No transport details entered."}
                  </span>
                  <span className="badge border-ink-200 bg-ink-50 text-ink-500">Optional</span>
                </div>
              )}
              <div>
                <label className="label">Invoice notes</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional note printed on the invoice"
                />
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-3 xl:sticky xl:top-[82px] xl:self-start">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Invoice summary</h2>
              <span className="rounded bg-ink-950 px-2 py-1 text-[10.5px] font-bold text-gold-300">
                {draftId ? "Draft" : nextNumber.formatted}
              </span>
            </div>
            <div className="card-body space-y-3">
              <div className="space-y-1.5 text-[12.5px]">
                <Row
                  label="Total pairs"
                  value={lines.reduce((s, l) => s + Number(l.qty || 0), 0).toLocaleString("en-IN")}
                />
                <Row label="Subtotal" value={inr(totals.subtotal)} />
                <Row label="Discount" value={inr(totals.discountTotal)} />
                {isGstMode ? (
                  <>
                    <Row label="Taxable value" value={inr(totals.taxableTotal)} />
                    {supplyType === "intra" ? (
                      <>
                        <Row label="CGST" value={inr(totals.cgstTotal)} />
                        <Row label="SGST" value={inr(totals.sgstTotal)} />
                      </>
                    ) : (
                      <Row label="IGST" value={inr(totals.igstTotal)} />
                    )}
                  </>
                ) : null}
                <Row label="Round off" value={inr(totals.roundOff)} />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">Additional charges</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="input h-9"
                    value={additionalCharges}
                    onChange={(event) => setAdditionalCharges(event.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Charge label</label>
                  <input
                    className="input h-9"
                    value={additionalChargesLabel}
                    onChange={(event) => setAdditionalChargesLabel(event.target.value)}
                  />
                </div>
              </div>

              <div className="rounded-md border border-gold-300 bg-gold-50 px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-gold-800">Grand total</span>
                  <span className="text-[24px] font-bold leading-none text-ink-950">{inr(totals.grandTotal)}</span>
                </div>
                <div className="mt-1 text-[10.5px] leading-snug text-gold-800">
                  {numberToIndianWords(totals.grandTotal)}
                </div>
              </div>

              <div>
                <label className="label">Payment type</label>
                <select
                  className="select h-9"
                  value={paymentType}
                  onChange={(event) => setPaymentType(event.target.value)}
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="label">Amount received</label>
                  <button
                    type="button"
                    className="mb-1 text-[10px] font-semibold text-gold-700 hover:underline"
                    onClick={() => {
                      setAmountReceived(totals.grandTotal);
                      setReceivedTouched(true);
                    }}
                  >
                    Full amount
                  </button>
                </div>
                <input
                  ref={amountReceivedRef}
                  type="number"
                  min="0"
                  step="0.01"
                  className="input h-9"
                  value={amountReceived}
                  onChange={(event) => {
                    setAmountReceived(event.target.value);
                    setReceivedTouched(true);
                  }}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[12px]">
                <span className="font-semibold text-ink-600">Balance due</span>
                <span className={`font-bold ${balance.greaterThan(0) ? "text-red-700" : "text-emerald-700"}`}>
                  {inr(balance.greaterThan(0) ? balance : 0)}
                </span>
              </div>

              <button
                type="button"
                className="btn-primary h-10 w-full"
                onClick={() => save("issued")}
                disabled={busy !== null}
              >
                {busy === "issued" ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />}
                Issue invoice &amp; allocate number
              </button>
              <button
                type="button"
                className="btn-outline w-full"
                onClick={() => save("draft")}
                disabled={busy !== null}
              >
                {busy === "draft" ? <Spinner /> : <Save className="h-4 w-4" />} Save as draft
              </button>
              <p className="text-center text-[10px] leading-relaxed text-ink-400">
                Invoice numbers are allocated only when issued. Stock is deducted at issue and restored
                if the invoice is cancelled.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Quick reference</h2>
            </div>
            <div className="card-body space-y-2 text-[11.5px] text-ink-500">
              <div className="flex items-center justify-between">
                <span>GST treatment</span>
                <span className="font-semibold text-ink-800">
                  {supplyType === "intra" ? "CGST + SGST" : "IGST"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Invoice series</span>
                <span className="font-semibold text-ink-800">{nextNumber.formatted}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Financial year</span>
                <span className="font-semibold text-ink-800">{nextNumber.financialYear}</span>
              </div>
            </div>
          </section>
        </aside>
      </div>
        </>
      ) : null}

      <NewCustomerModal
        open={newCustomerOpen}
        onClose={() => setNewCustomerOpen(false)}
        defaults={{ state: companyStateName, stateCode: companyStateCode }}
        onCreated={(created) => {
          setCustomer(created.form);
          if (created.stateCode) setPlaceOfSupplyCode(created.stateCode);
          setCustomerQuery("");
          setCustomerOpen(false);
          setNewCustomerOpen(false);
        }}
      />
      <QuickProductModal
        open={newProductOpen}
        initialQuery={productQuery}
        onClose={() => setNewProductOpen(false)}
        onCreated={async (article) => {
          setNewProductOpen(false);
          try {
            const res = await fetch(`/api/products/search?q=${encodeURIComponent(article)}`);
            const data = await res.json().catch(() => ({ items: [] }));
            const items = Array.isArray(data.items) ? (data.items as ProductSearchRow[]) : [];
            const row = items.find((item) => item.article_number.toLowerCase() === article.toLowerCase()) ?? items[0];
            if (row) {
              catalogRef.current = [row, ...catalogRef.current.filter((x) => x.variant_id !== row.variant_id)];
              searchCacheRef.current.clear();
              addProduct(row);
              toast("Product created and added to the invoice.");
            } else {
              toast("Product created. Search for it to add a variant.");
            }
          } catch {
            toast("Product created. Search for it to add a variant.", "info");
          }
        }}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-500">{label}</span>
      <span className="font-semibold text-ink-800">{value}</span>
    </div>
  );
}

function NewCustomerModal({
  open,
  onClose,
  defaults,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  defaults: { state: string; stateCode: string };
  onCreated: (created: { form: CustomerForm; stateCode: string }) => void;
}) {
  const [form, setForm] = useState({ name: "", gstin: "", phone: "", email: "", address: "", pin: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm({ name: "", gstin: "", phone: "", email: "", address: "", pin: "" });
  }, [open]);

  async function submit() {
    if (!form.name.trim()) {
      toast("Enter the customer name.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          gstin: form.gstin,
          phone: form.phone,
          email: form.email,
          billingAddress: form.address,
          shippingAddress: form.address,
          state: defaults.state,
          stateCode: defaults.stateCode,
          pinCode: form.pin,
          openingBalance: 0,
          active: true,
          addresses: [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create the customer.");
      toast("Customer created.");
      onCreated({
        form: {
          id: data.id,
          name: form.name,
          gstin: form.gstin,
          phone: form.phone,
          email: form.email,
          billingAddress: form.address,
          shippingAddress: form.address,
          state: defaults.state,
          stateCode: defaults.stateCode,
          pin: form.pin,
        },
        stateCode: defaults.stateCode,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create the customer.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quick add customer"
      subtitle="Creates a customer master record without leaving billing."
      size="md"
      footer={
        <>
          <button type="button" className="btn-outline btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={submit} disabled={saving}>
            {saving ? <Spinner /> : <UserPlus className="h-3.5 w-3.5" />} Create customer
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Customer / firm name *</label>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="label">Phone</label>
          <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </div>
        <div>
          <label className="label">GSTIN</label>
          <input
            className="input uppercase"
            maxLength={15}
            value={form.gstin}
            onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Email</label>
          <input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Address</label>
          <textarea className="textarea" rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </div>
        <div>
          <label className="label">State</label>
          <input className="input" value={defaults.state} readOnly />
        </div>
        <div>
          <label className="label">PIN code</label>
          <input
            className="input"
            maxLength={6}
            value={form.pin}
            onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, "") })}
          />
        </div>
      </div>
    </Modal>
  );
}

function QuickProductModal({
  open,
  initialQuery = "",
  onClose,
  onCreated,
}: {
  open: boolean;
  initialQuery?: string;
  onClose: () => void;
  onCreated: (article: string) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    article: "",
    category: "",
    hsn: "6403",
    mrp: "",
    rate: "",
    gst: "5",
    size: "",
    colour: "",
    stock: "0",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      const q = initialQuery.trim();
      const looksLikeArticle = /^[A-Za-z0-9\-_/]{2,16}$/.test(q) && !q.includes(" ");
      setForm({
        name: looksLikeArticle ? "" : q,
        article: looksLikeArticle ? q.toUpperCase() : "",
        category: "",
        hsn: "6403",
        mrp: "",
        rate: "",
        gst: "5",
        size: "",
        colour: "",
        stock: "0",
      });
    }
  }, [open, initialQuery]);

  async function submit() {
    if (!form.name.trim() || !form.article.trim()) {
      toast("Product name and article number are required.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          articleNumber: form.article,
          category: form.category,
          hsnCode: form.hsn,
          mrp: Number(form.mrp) || 0,
          wholesaleRate: Number(form.rate) || 0,
          gstRate: Number(form.gst) || 0,
          unit: "pairs",
          active: true,
          variants: [
            {
              size: form.size,
              colour: form.colour,
              sku: form.size ? `${form.article}-${form.size}` : form.article,
              mrp: null,
              wholesaleRate: null,
              gstRate: null,
              openingStock: Number(form.stock) || 0,
              active: true,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create the product.");
      toast("Product created.");
      onCreated(form.article);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create the product.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quick add product"
      subtitle="Creates one sellable size/colour variant and adds it to billing."
      size="md"
      footer={
        <>
          <button type="button" className="btn-outline btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={submit} disabled={saving}>
            {saving ? <Spinner /> : <PackagePlus className="h-3.5 w-3.5" />} Create &amp; add
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label">Product name *</label>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="label">Article number *</label>
          <input className="input" value={form.article} onChange={(e) => setForm({ ...form, article: e.target.value })} />
        </div>
        <div>
          <label className="label">Category</label>
          <input className="input" placeholder="e.g. Men's Footwear" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
        </div>
        <div>
          <label className="label">HSN code *</label>
          <input className="input" value={form.hsn} onChange={(e) => setForm({ ...form, hsn: e.target.value })} />
        </div>
        <div>
          <label className="label">MRP</label>
          <input type="number" min="0" className="input" value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} />
        </div>
        <div>
          <label className="label">Wholesale rate</label>
          <input type="number" min="0" className="input" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} />
        </div>
        <div>
          <label className="label">GST rate %</label>
          <input type="number" min="0" max="50" className="input" value={form.gst} onChange={(e) => setForm({ ...form, gst: e.target.value })} />
        </div>
        <div>
          <label className="label">Opening stock</label>
          <input type="number" min="0" className="input" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
        </div>
        <div>
          <label className="label">Size</label>
          <input className="input" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="e.g. 8" />
        </div>
        <div>
          <label className="label">Colour</label>
          <input className="input" value={form.colour} onChange={(e) => setForm({ ...form, colour: e.target.value })} placeholder="e.g. Black" />
        </div>
      </div>
    </Modal>
  );
}

function safeUuid() {
  try {
    return crypto.randomUUID();
  } catch {
    return `bill-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}
