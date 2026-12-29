"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  PackagePlus,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { FOOTWEAR_CATEGORIES, PAYMENT_METHODS } from "@/lib/constants";
import { todayIST } from "@/lib/dates";
import { calculateInvoiceTotals, calculateLine, d, inr, numberToIndianWords, plainINR } from "@/lib/money";
import { parseFootwearSizeRange } from "@/lib/size-range";
import {
  BillHistoryTab,
  DraftsQuotationsTab,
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
  outstanding?: number;
};

type TransporterOption = {
  id: string;
  name: string;
  transporter_id: string | null;
  gstin: string | null;
  phone: string | null;
  vehicles: string[];
};

export type SeriesSearchRow = {
  key: string;
  series_id?: string | null;
  product_id: string;
  article_number: string;
  name: string;
  colour: string;
  size_series: string;
  hsn_code?: string;
  selling_price: string;
  mrp: string;
  sizes: Array<{
    size: string;
    variant_id: string | null;
    stock_quantity: number;
  }>;
};

type SizeQty = {
  size: string;
  variantId: string | null;
  qty: string;
  stock: number;
};

type Line = {
  key: string;
  catalogueId: string;
  seriesKey: string;
  productId: string | null;
  variantId: string | null;
  name: string;
  article: string;
  colour: string;
  hsn: string;
  sizeSeries: string;
  sizeQuantities: SizeQty[];
  mrp: string;
  qty: string;
  rate: string;
  discount: string;
};

export type BillingInitialDraft = {
  id: string;
  idempotencyKey: string | null;
  invoiceDate: string;
  customer: {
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
  placeOfSupplyCode: string;
  paymentType: string;
  amountReceived: string;
  additionalCharges: string;
  additionalChargesLabel: string;
  notes: string;
  ewayPlan: string;
  transport: {
    transporterId: string;
    transporterName: string;
  };
  lines: Array<{
    key: string;
    productId: string | null;
    variantId: string | null;
    name: string;
    article: string;
    hsn?: string;
    size: string;
    colour: string;
    mrp: string;
    qty: string;
    rate: string;
    discount: string;
    sizeAllocations?: Array<{ variantId?: string | null; size: string; quantity: number }>;
  }>;
};

function safeUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function BillingWorkspace({
  companyName,
  companyStateCode,
  companyStateName,
  customers,
  transporters,
  nextNumber,
  draft,
  initialTab = "sales",
  initialCustomerId = null,
  initialSales = [],
  initialDrafts = [],
}: {
  companyName: string;
  companyStateCode: string;
  companyStateName: string;
  companyCity?: string | null;
  companyPin?: string | null;
  companyConfigured?: boolean;
  isAdmin?: boolean;
  isDemo?: boolean;
  units?: { box?: string; carton?: string };
  customers: CustomerOption[];
  transporters: TransporterOption[];
  nextNumber: { formatted: string; financialYear: string };
  draft: BillingInitialDraft | null;
  initialTab?: "sales" | "drafts" | "history";
  initialCustomerId?: string | null;
  initialSales?: BillingListRow[];
  initialDrafts?: BillingListRow[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"sales" | "drafts" | "history">(
    draft ? "sales" : initialTab,
  );
  const [salesHistory, setSalesHistory] = useState<BillingListRow[]>(initialSales);
  const [draftsList, setDraftsList] = useState<BillingListRow[]>(initialDrafts);

  const preselectedCust = initialCustomerId
    ? customers.find((c) => c.id === initialCustomerId)
    : null;

  const [invoiceDate, setInvoiceDate] = useState(draft?.invoiceDate ?? todayIST());
  const [customerId, setCustomerId] = useState<string | null>(
    draft?.customer.id ?? preselectedCust?.id ?? null,
  );
  const [customerName, setCustomerName] = useState(
    draft?.customer.name ?? preselectedCust?.name ?? "",
  );
  const [customerPhone, setCustomerPhone] = useState(
    draft?.customer.phone ?? preselectedCust?.phone ?? "",
  );
  const [billingAddress, setBillingAddress] = useState(
    draft?.customer.billingAddress ?? preselectedCust?.billing_address ?? "",
  );
  const [billingState, setBillingState] = useState(
    draft?.customer.state ?? preselectedCust?.state ?? companyStateName,
  );
  const [billingPin, setBillingPin] = useState(
    draft?.customer.pin ?? preselectedCust?.pin_code ?? "",
  );
  const [sameAsBilling, setSameAsBilling] = useState(true);
  const [consigneeName, setConsigneeName] = useState(
    draft?.customer.name ?? preselectedCust?.name ?? "",
  );
  const [shippingAddress, setShippingAddress] = useState(
    draft?.customer.shippingAddress ?? preselectedCust?.shipping_address ?? "",
  );
  const [showAddressDetails, setShowAddressDetails] = useState(false);
  const [previousBalance, setPreviousBalance] = useState<number>(
    Number(preselectedCust?.outstanding ?? 0),
  );
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerIdx, setCustomerIdx] = useState(0);

  const [transporterId, setTransporterId] = useState<string>(
    draft?.transport.transporterId ?? "",
  );
  const [transportName, setTransportName] = useState<string>(
    draft?.transport.transporterName ?? "",
  );
  const [vehicleNumber, setVehicleNumber] = useState<string>("");
  const [transportOpen, setTransportOpen] = useState(false);
  const [transportIdx, setTransportIdx] = useState(0);

  const [lines, setLines] = useState<Line[]>(() =>
    (draft?.lines ?? []).map((l) => {
      let sizeQuantities: SizeQty[] = [];
      if (Array.isArray(l.sizeAllocations) && l.sizeAllocations.length > 0) {
        sizeQuantities = l.sizeAllocations.map((sa) => ({
          size: String(sa.size),
          variantId: sa.variantId ?? null,
          qty: String(sa.quantity ?? 0),
          stock: 999,
        }));
      } else {
        const parsed = parseFootwearSizeRange(l.size || "").sizes;
        if (parsed.length > 1) {
          sizeQuantities = parsed.map((sz, idx) => ({
            size: sz,
            variantId: idx === 0 ? l.variantId : null,
            qty: idx === 0 ? l.qty : "0",
            stock: 999,
          }));
        } else {
          sizeQuantities = [
            {
              size: l.size || "STD",
              variantId: l.variantId,
              qty: l.qty,
              stock: 999,
            },
          ];
        }
      }
      const totalQty = sizeQuantities.reduce((s, sq) => s + (Number(sq.qty) || 0), 0);
      return {
        key: l.key,
        catalogueId: `${l.productId ?? ""}::${(l.colour || "").trim().toLowerCase()}::${(l.size || "STD").trim().toLowerCase()}`,
        seriesKey: `${l.productId}-${(l.colour || "").trim().toLowerCase()}-${(l.size || "STD").trim().toLowerCase()}`,
        productId: l.productId,
        variantId: l.variantId,
        name: l.name,
        article: l.article,
        hsn: l.hsn ?? "",
        colour: l.colour,
        sizeSeries: l.size || "STD",
        sizeQuantities,
        mrp: l.mrp,
        qty: String(totalQty > 0 ? totalQty : l.qty),
        rate: l.rate,
        discount: l.discount,
      };
    }),
  );

  const [paymentType, setPaymentType] = useState(draft?.paymentType ?? "cash");
  const [amountReceived, setAmountReceived] = useState(draft?.amountReceived ?? "0.00");
  const [splitAmounts, setSplitAmounts] = useState<{
    cash: string;
    card: string;
    upi: string;
    bank: string;
  }>({ cash: "", card: "", upi: "", bank: "" });
  const [additionalDiscount, setAdditionalDiscount] = useState(draft?.additionalCharges ?? "0");
  const [notes, setNotes] = useState(draft?.notes ?? "");

  // Series-wise product search state
  const [productQuery, setProductQuery] = useState("");
  const [seriesResults, setSeriesResults] = useState<SeriesSearchRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [newProductOpen, setNewProductOpen] = useState(false);

  const [idemKey, setIdemKey] = useState(() => draft?.idempotencyKey || safeUuid());
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);

  const customerInputRef = useRef<HTMLInputElement>(null);
  const transportInputRef = useRef<HTMLInputElement>(null);
  const vehicleInputRef = useRef<HTMLInputElement>(null);
  const productInputRef = useRef<HTMLInputElement>(null);
  const paymentModeRef = useRef<HTMLSelectElement>(null);
  const amountReceivedRef = useRef<HTMLInputElement>(null);
  const splitCashRef = useRef<HTMLInputElement>(null);
  const splitCardRef = useRef<HTMLInputElement>(null);
  const splitUpiRef = useRef<HTMLInputElement>(null);
  const splitBankRef = useRef<HTMLInputElement>(null);
  const completeBillBtnRef = useRef<HTMLButtonElement>(null);
  const savingGuardRef = useRef(false);
  const seriesCatalogRef = useRef<SeriesSearchRow[]>([]);
  const searchCacheRef = useRef<Map<string, SeriesSearchRow[]>>(new Map());
  const searchReqIdRef = useRef(0);
  const addingGuardRef = useRef(false);

  const sizeQtyRefs = useRef<Map<string, HTMLInputElement | null>>(new Map());
  const rateRefs = useRef<Map<string, HTMLInputElement | null>>(new Map());
  const discRefs = useRef<Map<string, HTMLInputElement | null>>(new Map());
  const pendingFocusKeyRef = useRef<string | null>(null);

  function focusAndSelect(el: HTMLInputElement | null | undefined) {
    if (!el) return;
    el.scrollIntoView({ block: "nearest", behavior: "auto" });
    el.focus();
    el.select();
  }

  // Preload lightweight series catalog once for <5ms local search
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/products/search?q=", { signal: controller.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.series)) {
          seriesCatalogRef.current = data.series;
          searchCacheRef.current.set("", data.series);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  // Fast series search with 150ms debounce, cache, 8s timeout & stale-response guard
  useEffect(() => {
    const q = productQuery.trim();
    const key = q.toLowerCase();
    const reqId = ++searchReqIdRef.current;
    setSearchError(null);

    const cached = searchCacheRef.current.get(key);
    if (cached) {
      setSeriesResults(cached);
      setActiveResult(0);
      setSearching(false);
      return;
    }

    let localMatches: SeriesSearchRow[] = [];
    if (q && seriesCatalogRef.current.length > 0) {
      localMatches = seriesCatalogRef.current
        .filter(
          (s) =>
            s.article_number.toLowerCase().includes(key) ||
            s.name.toLowerCase().includes(key) ||
            s.size_series.toLowerCase().includes(key) ||
            s.colour.toLowerCase().includes(key),
        )
        .slice(0, 30);
      if (localMatches.length > 0) {
        setSeriesResults(localMatches);
        setActiveResult(0);
      }
    } else if (!q) {
      setSeriesResults(seriesCatalogRef.current.slice(0, 30));
      setActiveResult(0);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timeoutId = window.setTimeout(() => {
      controller.abort();
      if (reqId === searchReqIdRef.current) {
        setSearching(false);
        if (localMatches.length === 0) setSearchError("Search timed out. Please retry.");
      }
    }, 8000);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/products/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (controller.signal.aborted || reqId !== searchReqIdRef.current) return;
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || !Array.isArray(data.series)) {
          if (localMatches.length === 0) {
            setSearchError(data?.error ?? "Could not load products.");
          }
          return;
        }
        const items = data.series as SeriesSearchRow[];
        searchCacheRef.current.set(key, items);
        if (items.length > 0 || localMatches.length === 0) {
          setSeriesResults(items);
          setActiveResult(0);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError" && reqId === searchReqIdRef.current) {
          if (localMatches.length === 0) setSearchError("Network error while searching products.");
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (reqId === searchReqIdRef.current) setSearching(false);
      }
    }, 150);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(timeoutId);
      setSearching(false);
    };
  }, [productQuery]);

  // Focus first size qty after adding a series row
  useEffect(() => {
    if (!pendingFocusKeyRef.current) return;
    const key = pendingFocusKeyRef.current;
    const firstSizeEl = sizeQtyRefs.current.get(`${key}:0`);
    if (firstSizeEl) {
      pendingFocusKeyRef.current = null;
      window.requestAnimationFrame(() => focusAndSelect(firstSizeEl));
    }
  }, [lines]);

  const filteredCustomers = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q) return customers.slice(0, 15);
    return customers
      .filter((c) => c.name.toLowerCase().includes(q) || (c.phone ?? "").toLowerCase().includes(q))
      .slice(0, 15);
  }, [customers, customerName]);

  const filteredTransporters = useMemo(() => {
    const q = transportName.trim().toLowerCase();
    if (!q) return transporters.slice(0, 15);
    return transporters.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 15);
  }, [transporters, transportName]);

  function addSeries(row: SeriesSearchRow) {
    if (addingGuardRef.current) return;
    addingGuardRef.current = true;
    window.setTimeout(() => {
      addingGuardRef.current = false;
    }, 100);

    const parsedSizes = parseFootwearSizeRange(row.size_series || "").sizes;
    const effectiveSizes =
      parsedSizes.length > 1
        ? parsedSizes.map((sz) => {
            const found = row.sizes.find((x) => x.size.trim().toLowerCase() === sz.trim().toLowerCase());
            return {
              size: sz,
              variant_id: found?.variant_id ?? null,
              stock_quantity: Number(found?.stock_quantity ?? 0),
            };
          })
        : row.sizes;

    const sizeQuantities: SizeQty[] = effectiveSizes.map((sz) => ({
      size: sz.size,
      variantId: sz.variant_id,
      qty: "1",
      stock: sz.stock_quantity,
    }));
    const defaultTotal = sizeQuantities.reduce((s, sq) => s + Number(sq.qty), 0);
    const parsedPrice = Number(row.selling_price ?? 0);
    const incomingRate = parsedPrice > 0 ? parsedPrice : 0;
    const catId =
      row.series_id ||
      `${row.product_id}::${(row.colour || "").trim().toLowerCase()}::${(row.size_series || "").trim().toLowerCase()}`;

    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => {
        const sameCatalogue =
          l.catalogueId === catId ||
          l.seriesKey === row.key ||
          (l.article.trim().toLowerCase() === row.article_number.trim().toLowerCase() &&
            l.colour.trim().toLowerCase() === (row.colour || "").trim().toLowerCase() &&
            l.sizeSeries.trim().toLowerCase() === (row.size_series || "").trim().toLowerCase());
        if (!sameCatalogue) return false;
        if (incomingRate === 0) return true;
        return Number(l.rate || 0) === incomingRate && Number(l.discount || 0) === 0;
      });
      if (existingIdx >= 0) {
        const target = prev[existingIdx];
        pendingFocusKeyRef.current = target.key;
        return prev.map((l, idx) => {
          if (idx !== existingIdx) return l;
          const nextSizes = l.sizeQuantities.map((sq) => {
            const addMatch = sizeQuantities.find((nsq) => nsq.size.toLowerCase() === sq.size.toLowerCase());
            const added = addMatch ? Math.max(0, Number(addMatch.qty) || 0) : 0;
            return { ...sq, qty: String((Number(sq.qty) || 0) + added) };
          });
          const total = nextSizes.reduce((s, sq) => s + Math.max(0, Number(sq.qty) || 0), 0);
          return { ...l, sizeQuantities: nextSizes, qty: String(total) };
        });
      }

      const key = `${row.key}-${Date.now()}`;
      pendingFocusKeyRef.current = key;
      const newLine: Line = {
        key,
        catalogueId: catId,
        seriesKey: row.key,
        productId: row.product_id,
        variantId: sizeQuantities[0]?.variantId ?? null,
        name: row.name,
        article: row.article_number,
        hsn: row.hsn_code || "",
        colour: row.colour,
        sizeSeries: row.size_series,
        sizeQuantities,
        mrp: String(row.mrp ?? 0),
        qty: String(defaultTotal),
        rate: parsedPrice > 0 ? String(parsedPrice) : "",
        discount: "0",
      };
      return [...prev, newLine];
    });
    setProductQuery("");
    setSeriesResults([]);
    setSearchOpen(false);
  }

  function updateSizeQty(lineKey: string, idx: number, val: string) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== lineKey) return l;
        const nextSizes = l.sizeQuantities.map((sq, i) => (i === idx ? { ...sq, qty: val } : sq));
        const total = nextSizes.reduce((s, sq) => s + Math.max(0, Number(sq.qty) || 0), 0);
        return { ...l, sizeQuantities: nextSizes, qty: String(total) };
      }),
    );
  }

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  const calculations = useMemo(
    () =>
      lines.map((line) => {
        const calc = calculateLine({
          quantity: line.qty,
          rate: line.rate,
          discountPercent: line.discount,
          gstRate: "0",
          supplyType: "intra",
          unitFactor: 1,
        });
        return { line, calc };
      }),
    [lines],
  );

  const totals = useMemo(
    () =>
      calculateInvoiceTotals({
        items: calculations.map((entry) => entry.calc),
        additionalCharges: 0,
      }),
    [calculations],
  );

  const netBillAmount = Math.max(0, Number(totals.grandTotal));
  const roundOffNum = Number(totals.roundOff ?? 0);
  const roundOffFormatted =
    roundOffNum > 0
      ? `+${plainINR(roundOffNum, 2)}`
      : roundOffNum < 0
        ? `-${plainINR(Math.abs(roundOffNum), 2)}`
        : plainINR(0, 2);

  const parseNonNeg = (val: string) => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const splitTotalReceived =
    Math.round(
      (parseNonNeg(splitAmounts.cash) +
        parseNonNeg(splitAmounts.card) +
        parseNonNeg(splitAmounts.upi) +
        parseNonNeg(splitAmounts.bank)) *
        100,
    ) / 100;

  const isFullPaymentMode = ["cash", "card", "upi", "bank"].includes(paymentType);
  const receivedNum =
    paymentType === "credit"
      ? 0
      : paymentType === "split"
        ? Math.min(netBillAmount, splitTotalReceived)
        : isFullPaymentMode
          ? netBillAmount
          : Math.min(netBillAmount, parseNonNeg(amountReceived));
  const splitOverpayment = paymentType === "split" && splitTotalReceived > netBillAmount + 0.005;
  const currentBillOutstanding = Math.max(0, Math.round((netBillAmount - receivedNum) * 100) / 100);
  const netOutstanding = previousBalance + currentBillOutstanding;
  const totalPairs = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);

  function handlePaymentModeChange(nextMode: string) {
    setPaymentType(nextMode);
    if (nextMode === "credit") {
      setAmountReceived("0.00");
      setSplitAmounts({ cash: "", card: "", upi: "", bank: "" });
    } else if (["cash", "card", "upi", "bank"].includes(nextMode)) {
      setAmountReceived(netBillAmount.toFixed(2));
      setSplitAmounts({ cash: "", card: "", upi: "", bank: "" });
    } else if (nextMode === "split") {
      setAmountReceived("0.00");
      setSplitAmounts({ cash: "", card: "", upi: "", bank: "" });
      window.requestAnimationFrame(() => focusAndSelect(splitCashRef.current));
    }
  }

  function updateSplitField(field: "cash" | "card" | "upi" | "bank", rawVal: string) {
    if (rawVal === "") {
      setSplitAmounts((prev) => ({ ...prev, [field]: "" }));
      return;
    }
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setSplitAmounts((prev) => {
      const otherTotal =
        (field === "cash" ? 0 : parseNonNeg(prev.cash)) +
        (field === "card" ? 0 : parseNonNeg(prev.card)) +
        (field === "upi" ? 0 : parseNonNeg(prev.upi)) +
        (field === "bank" ? 0 : parseNonNeg(prev.bank));
      const maxAllowed = Math.max(0, Math.round((netBillAmount - otherTotal) * 100) / 100);
      if (parsed > maxAllowed && netBillAmount > 0) {
        toast(`Amount capped at remaining balance ${inr(maxAllowed)} to prevent overpayment.`, "error");
        return { ...prev, [field]: maxAllowed.toFixed(2) };
      }
      return { ...prev, [field]: rawVal };
    });
  }

  useEffect(() => {
    if (paymentType === "credit") {
      setAmountReceived("0.00");
    } else if (["cash", "card", "upi", "bank"].includes(paymentType)) {
      setAmountReceived(netBillAmount.toFixed(2));
    } else if (paymentType === "split") {
      setAmountReceived(Math.min(netBillAmount, splitTotalReceived).toFixed(2));
    }
  }, [netBillAmount, paymentType, splitTotalReceived]);

  function selectCustomerOption(c: CustomerOption) {
    setCustomerId(c.id);
    setCustomerName(c.name);
    setCustomerPhone(c.phone ?? "");
    setBillingAddress(c.billing_address ?? "");
    setBillingState(c.state ?? companyStateName);
    setBillingPin(c.pin_code ?? "");
    setConsigneeName(c.name);
    setShippingAddress(c.shipping_address ?? c.billing_address ?? "");
    setPreviousBalance(Number(c.outstanding ?? 0));
    setCustomerOpen(false);
    focusAndSelect(transportInputRef.current);
  }

  function clearBill() {
    setDraftId(null);
    setCustomerId(null);
    setCustomerName("");
    setCustomerPhone("");
    setBillingAddress("");
    setBillingState(companyStateName);
    setBillingPin("");
    setSameAsBilling(true);
    setConsigneeName("");
    setShippingAddress("");
    setPreviousBalance(0);
    setTransporterId("");
    setTransportName("");
    setVehicleNumber("");
    setLines([]);
    setPaymentType("cash");
    setAmountReceived("0.00");
    setSplitAmounts({ cash: "", card: "", upi: "", bank: "" });
    setAdditionalDiscount("0");
    setNotes("");
    setProductQuery("");
    setIdemKey(safeUuid());
    focusAndSelect(customerInputRef.current);
  }

  async function refreshHistory() {
    try {
      const res = await fetch("/api/invoices?mode=list&status=all", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.rows)) {
        setSalesHistory(data.rows.filter((r: BillingListRow) => r.status !== "draft"));
        setDraftsList(data.rows.filter((r: BillingListRow) => r.status === "draft"));
      }
    } catch {
      /* ignore */
    }
  }

  async function save(status: "draft" | "issued", printAfter = false) {
    if (savingGuardRef.current || busy !== null) return;
    const finalCustomerName = customerName.trim() || "Walk-in Customer";
    if (!lines.length) {
      toast("Add at least one product series to the bill.", "error");
      return;
    }
    if (lines.some((line) => !(Number(line.qty) > 0))) {
      toast("Every product row must have total quantity greater than zero.", "error");
      return;
    }
    if (status === "issued" && paymentType === "split" && splitOverpayment) {
      toast("Total split payment cannot exceed the Grand Total.", "error");
      focusAndSelect(splitCashRef.current);
      return;
    }
    if (status === "issued") {
      for (const line of lines) {
        if (!(Number(line.rate) > 0)) {
          toast(
            `Selling Price Not Set for ${line.article} (${line.sizeSeries}). Enter a valid selling price before completing the bill.`,
            "error",
          );
          focusAndSelect(rateRefs.current.get(line.key));
          return;
        }
        for (const sq of line.sizeQuantities) {
          const qNum = Number(sq.qty) || 0;
          if (qNum <= 0) continue;
          if (!sq.variantId) {
            toast(
              `${line.article} Size ${sq.size} has no inventory variant mapped. Register or purchase this size first.`,
              "error",
            );
            return;
          }
        }
      }
    }
    if (
      status === "issued" &&
      (paymentType === "credit" || currentBillOutstanding > 0.01) &&
      (!customerId && finalCustomerName.toLowerCase() === "walk-in customer")
    ) {
      toast("Select a Customer for credit or partial-payment bills.", "error");
      focusAndSelect(customerInputRef.current);
      return;
    }

    savingGuardRef.current = true;
    setBusy(status);
    try {
      const payload = {
        id: draftId,
        status,
        billType: "sales_bill",
        idempotencyKey: idemKey,
        invoiceDate,
        customer: {
          id: customerId,
          name: finalCustomerName,
          gstin: "",
          phone: customerPhone.trim(),
          email: "",
          billingAddress: billingAddress.trim(),
          shippingAddress: (sameAsBilling ? billingAddress : shippingAddress).trim(),
          billingState: billingState.trim() || companyStateName,
          billingStateCode: companyStateCode,
          billingPin: billingPin.trim(),
          shippingState: billingState.trim() || companyStateName,
          shippingStateCode: companyStateCode,
          shippingPin: billingPin.trim(),
        },
        placeOfSupply: billingState.trim() || companyStateName,
        placeOfSupplyCode: companyStateCode,
        paymentType,
        amountReceived: receivedNum,
        splitPayments:
          paymentType === "split"
            ? (["cash", "card", "upi", "bank"] as const)
                .map((m) => ({ method: m, amount: parseNonNeg(splitAmounts[m]) }))
                .filter((sp) => sp.amount > 0)
            : [],
        additionalCharges: 0,
        additionalChargesLabel: "",
        notes,
        ewayPlan: "not_required",
        transport: {
          transporterId: transporterId || null,
          transporterName: transportName.trim(),
          vehicleNumber: vehicleNumber.trim(),
          deliveryLocation: (sameAsBilling ? finalCustomerName : consigneeName.trim() || finalCustomerName),
        },
        items: lines.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          description: line.name,
          hsnCode: line.hsn || "",
          articleNumber: line.article,
          size: line.sizeSeries,
          colour: line.colour,
          mrp: Number(line.mrp) || 0,
          quantity: Number(line.qty) || 0,
          unit: "pairs",
          rate: Number(line.rate) || 0,
          discountPercent: Number(line.discount) || 0,
          gstRate: 0,
          sizeAllocations: line.sizeQuantities
            .filter((sq) => Number(sq.qty) > 0)
            .map((sq) => ({
              variantId: sq.variantId || null,
              size: sq.size,
              quantity: Number(sq.qty),
            })),
        })),
      };

      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the bill.");

      if (status === "draft") {
        toast(data.duplicate ? "Quotation already generated." : `Quotation ${data.invoiceNumber ?? ""} generated (no stock/ledger impact).`);
        setDraftId(data.id);
        await refreshHistory();
        if (printAfter) router.push(`/invoices/${data.id}?print=1`);
        else router.refresh();
        return;
      }

      toast(`Bill ${data.invoiceNumber ?? ""} saved & inventory updated.`);
      await refreshHistory();
      router.refresh();
      if (printAfter) {
        router.push(`/invoices/${data.id}?print=1`);
      } else {
        clearBill();
        setActiveTab("history");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the bill.", "error");
    } finally {
      savingGuardRef.current = false;
      setBusy(null);
    }
  }

  // Global F-key shortcuts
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
      } else if (e.key === "F8") {
        e.preventDefault();
        setActiveTab("sales");
        paymentModeRef.current?.focus();
      } else if (e.key === "F9") {
        e.preventDefault();
        if (activeTab === "sales") void save("issued");
      } else if (e.key === "F10") {
        e.preventDefault();
        if (activeTab === "sales") void save("issued", true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setCustomerOpen(false);
        setTransportOpen(false);
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  });

  return (
    <div className="page-wrap">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Billing</h1>
          <p className="page-subtitle">
            {companyName} · Fast series-wise wholesale footwear billing (Enter navigates all fields)
          </p>
        </div>
        {activeTab === "sales" ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-outline btn-sm" onClick={clearBill} disabled={busy !== null}>
              Clear (F2)
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={() => save("draft", true)} disabled={busy !== null}>
              {busy === "draft" ? <Spinner /> : <Save className="h-3.5 w-3.5" />} Generate Quotation
            </button>
            <button type="button" className="btn-dark btn-sm" onClick={() => save("issued", true)} disabled={busy !== null}>
              {busy === "issued" ? <Spinner /> : <Printer className="h-3.5 w-3.5" />} Save &amp; Print (F10)
            </button>
            <button type="button" className="btn-primary btn-sm" onClick={() => save("issued")} disabled={busy !== null}>
              {busy === "issued" ? <Spinner /> : <CheckCircle2 className="h-3.5 w-3.5" />} Complete Bill (F9)
            </button>
          </div>
        ) : null}
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5 border-b border-ink-200 pb-2">
        {[
          { id: "sales" as const, label: "1. Billing" },
          { id: "drafts" as const, label: "2. Quotation History" },
          { id: "history" as const, label: `3. Bill History (${salesHistory.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              if (tab.id === "history") void refreshHistory();
            }}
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
          initialDrafts={draftsList}
          onEditDraft={(id) => router.push(`/billing?draft=${id}`)}
        />
      ) : null}
      {activeTab === "history" ? <BillHistoryTab initialBills={salesHistory} /> : null}

      {activeTab === "sales" ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_350px]">
          <div className="space-y-4">
            {/* Customer Name, Transport Name, Vehicle Number, and Bill Date */}
            <section className="card p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div className="relative">
                  <label className="label">Customer Name *</label>
                  <input
                    ref={customerInputRef}
                    className="input"
                    placeholder="Type or select customer..."
                    value={customerName}
                    onFocus={() => setCustomerOpen(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomerName(val);
                      const exact = customers.find((c) => c.name.toLowerCase() === val.trim().toLowerCase());
                      if (exact) {
                        setCustomerId(exact.id);
                        setCustomerPhone(exact.phone ?? "");
                        setBillingAddress(exact.billing_address ?? "");
                        setBillingState(exact.state ?? companyStateName);
                        setBillingPin(exact.pin_code ?? "");
                        setConsigneeName(exact.name);
                        setShippingAddress(exact.shipping_address ?? exact.billing_address ?? "");
                        setPreviousBalance(Number(exact.outstanding ?? 0));
                      } else {
                        setCustomerId(null);
                        setPreviousBalance(0);
                      }
                      setCustomerOpen(true);
                      setCustomerIdx(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setCustomerOpen(true);
                        setCustomerIdx((i) => Math.min(i + 1, Math.max(filteredCustomers.length - 1, 0)));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setCustomerIdx((i) => Math.max(i - 1, 0));
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        const pick = customerOpen ? filteredCustomers[customerIdx] : null;
                        if (pick) {
                          selectCustomerOption(pick);
                        } else {
                          setCustomerOpen(false);
                          focusAndSelect(transportInputRef.current);
                        }
                      } else if (e.key === "Escape") {
                        setCustomerOpen(false);
                      }
                    }}
                  />
                  {customerOpen && filteredCustomers.length > 0 ? (
                    <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                      {filteredCustomers.map((c, idx) => (
                        <button
                          key={c.id}
                          type="button"
                          ref={(el) => {
                            if (idx === customerIdx && el) el.scrollIntoView({ block: "nearest" });
                          }}
                          className={`flex w-full items-center justify-between border-b border-ink-100 px-3 py-2 text-left text-[12.5px] ${
                            idx === customerIdx ? "bg-gold-50" : "hover:bg-ink-50"
                          }`}
                          onClick={() => selectCustomerOption(c)}
                        >
                          <span className="font-semibold text-ink-900">{c.name}</span>
                          <span className="text-[11px] text-ink-500">
                            {Number(c.outstanding ?? 0) > 0 ? `Due ${inr(c.outstanding ?? 0)}` : "Settled"}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="relative">
                  <label className="label">Transport Name</label>
                  <input
                    ref={transportInputRef}
                    className="input"
                    placeholder="Type or select transport..."
                    value={transportName}
                    onFocus={() => setTransportOpen(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTransportName(val);
                      const exact = transporters.find((t) => t.name.toLowerCase() === val.trim().toLowerCase());
                      setTransporterId(exact ? exact.id : "");
                      if (exact && !vehicleNumber && exact.vehicles?.[0]) {
                        setVehicleNumber(exact.vehicles[0]);
                      }
                      setTransportOpen(true);
                      setTransportIdx(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setTransportOpen(true);
                        setTransportIdx((i) => Math.min(i + 1, Math.max(filteredTransporters.length - 1, 0)));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setTransportIdx((i) => Math.max(i - 1, 0));
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        const pick = transportOpen ? filteredTransporters[transportIdx] : null;
                        if (pick) {
                          setTransporterId(pick.id);
                          setTransportName(pick.name);
                          if (!vehicleNumber && pick.vehicles?.[0]) setVehicleNumber(pick.vehicles[0]);
                        }
                        setTransportOpen(false);
                        focusAndSelect(vehicleInputRef.current);
                      } else if (e.key === "Escape") {
                        setTransportOpen(false);
                      }
                    }}
                  />
                  {transportOpen && filteredTransporters.length > 0 ? (
                    <div className="absolute left-0 right-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                      {filteredTransporters.map((t, idx) => (
                        <button
                          key={t.id}
                          type="button"
                          ref={(el) => {
                            if (idx === transportIdx && el) el.scrollIntoView({ block: "nearest" });
                          }}
                          className={`flex w-full items-center justify-between border-b border-ink-100 px-3 py-2 text-left text-[12.5px] ${
                            idx === transportIdx ? "bg-gold-50" : "hover:bg-ink-50"
                          }`}
                          onClick={() => {
                            setTransporterId(t.id);
                            setTransportName(t.name);
                            if (!vehicleNumber && t.vehicles?.[0]) setVehicleNumber(t.vehicles[0]);
                            setTransportOpen(false);
                            focusAndSelect(vehicleInputRef.current);
                          }}
                        >
                          <span className="font-semibold text-ink-900">{t.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div>
                  <label className="label">Vehicle Number</label>
                  <input
                    ref={vehicleInputRef}
                    className="input uppercase"
                    placeholder="e.g. TN-01-AB-1234"
                    value={vehicleNumber}
                    onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        focusAndSelect(productInputRef.current);
                      }
                    }}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="label">Bill Date *</label>
                    <button
                      type="button"
                      className="mb-1 text-[10.5px] font-semibold text-[#155EEF] hover:underline"
                      onClick={() => setShowAddressDetails((v) => !v)}
                    >
                      {showAddressDetails ? "Hide Address" : "+ Address / Consignee"}
                    </button>
                  </div>
                  <input
                    type="date"
                    className="input"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                  />
                </div>
              </div>

              {showAddressDetails ? (
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-ink-100 pt-3 md:grid-cols-2">
                  <div className="space-y-2 rounded-md border border-ink-200 bg-ink-50/40 p-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-ink-700">
                      Receiver / Billed To (Optional)
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        className="input h-8 text-[12px] sm:col-span-2"
                        placeholder="Billing Address"
                        value={billingAddress}
                        onChange={(e) => setBillingAddress(e.target.value)}
                      />
                      <input
                        className="input h-8 text-[12px]"
                        placeholder="City / State"
                        value={billingState}
                        onChange={(e) => setBillingState(e.target.value)}
                      />
                      <input
                        className="input h-8 text-[12px]"
                        placeholder="Pincode"
                        value={billingPin}
                        onChange={(e) => setBillingPin(e.target.value)}
                      />
                      <input
                        className="input h-8 text-[12px] sm:col-span-2"
                        placeholder="Mobile Number"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-2 rounded-md border border-ink-200 bg-ink-50/40 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-ink-700">
                        Consignee / Delivered To
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-700">
                        <input
                          type="checkbox"
                          checked={sameAsBilling}
                          onChange={(e) => setSameAsBilling(e.target.checked)}
                        />
                        Same as Billing Address
                      </label>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      <input
                        className="input h-8 text-[12px]"
                        placeholder="Consignee Name"
                        disabled={sameAsBilling}
                        value={sameAsBilling ? customerName : consigneeName}
                        onChange={(e) => setConsigneeName(e.target.value)}
                      />
                      <input
                        className="input h-8 text-[12px]"
                        placeholder="Delivery Address"
                        disabled={sameAsBilling}
                        value={sameAsBilling ? billingAddress : shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Series-Wise Product Search & Entry Table */}
            <section className="card">
              <div className="relative border-b border-ink-100 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-700" />
                  <input
                    ref={productInputRef}
                    className="input h-11 pl-9"
                    placeholder="Search Article Number, Product Name, or Size Series (e.g. 1234) — Enter to select"
                    value={productQuery}
                    onChange={(e) => {
                      setProductQuery(e.target.value);
                      setSearchOpen(true);
                    }}
                    onFocus={() => setSearchOpen(true)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setSearchOpen(true);
                        setActiveResult((p) => Math.min(p + 1, Math.max(seriesResults.length - 1, 0)));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setActiveResult((p) => Math.max(p - 1, 0));
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        e.stopPropagation();
                        const row = seriesResults[activeResult];
                        if (row) addSeries(row);
                      } else if (e.key === "Escape") {
                        setSearchOpen(false);
                      }
                    }}
                  />
                  {searching ? <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" /> : null}
                </div>

                {searchOpen && productQuery.trim() ? (
                  <div className="absolute left-3 right-3 z-30 mt-1 max-h-80 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                    {seriesResults.length === 0 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-[12px] text-ink-500">
                        {searchError ? (
                          <span className="text-red-600">{searchError}</span>
                        ) : searching ? (
                          <span>Searching...</span>
                        ) : (
                          <>
                            <span>No matching product series found.</span>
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
                      seriesResults.map((row, index) => {
                        const totalStock = row.sizes.reduce((s, x) => s + x.stock_quantity, 0);
                        return (
                          <button
                            key={row.key}
                            type="button"
                            ref={(el) => {
                              if (index === activeResult && el) el.scrollIntoView({ block: "nearest" });
                            }}
                            className={`flex w-full items-center justify-between gap-3 border-b border-ink-100 px-3 py-2 text-left last:border-b-0 ${
                              index === activeResult ? "bg-gold-50" : "hover:bg-ink-50"
                            }`}
                            onMouseEnter={() => setActiveResult(index)}
                            onClick={() => addSeries(row)}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[12.5px] font-semibold text-ink-900">
                                {row.article_number} – {row.name} – {row.size_series}
                                {row.colour ? ` (${row.colour})` : ""}
                              </span>
                              <span className="block truncate text-[10.5px] text-ink-400">
                                Sizes: {row.sizes.map((s) => s.size).join(", ")}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-3 text-right">
                              {Number(row.selling_price) > 0 ? (
                                <span className="text-[12px] font-semibold text-ink-900">₹{plainINR(row.selling_price)}</span>
                              ) : (
                                <span className="text-[11px] font-semibold text-amber-700">Price Not Set</span>
                              )}
                              <span className={`text-[10.5px] font-semibold ${totalStock <= 0 ? "text-red-600" : "text-emerald-700"}`}>
                                {totalStock} pairs
                              </span>
                            </span>
                          </button>
                        );
                      })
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
                    Search article above and press Enter to add a registered size series.
                  </p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="w-full min-w-[820px] border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="bg-ink-50/70 text-[10px] uppercase tracking-wide text-ink-500">
                        <th className="border-b border-ink-200 px-2 py-2">#</th>
                        <th className="border-b border-ink-200 px-2 py-2">Article / Product / Series</th>
                        <th className="border-b border-ink-200 px-2 py-2">Size-Wise Qty (Pairs)</th>
                        <th className="border-b border-ink-200 px-1 py-2 text-right">Total Qty</th>
                        <th className="border-b border-ink-200 px-1 py-2">Selling Price</th>
                        <th className="border-b border-ink-200 px-1 py-2">Disc %</th>
                        <th className="border-b border-ink-200 px-2 py-2 text-right">Amount</th>
                        <th className="border-b border-ink-200 px-1 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {calculations.map(({ line, calc }, index) => (
                        <tr key={line.key} className="align-top">
                          <td className="border-b border-ink-100 px-2 py-2 text-ink-400">{index + 1}</td>
                          <td className="border-b border-ink-100 px-2 py-2">
                            <div className="font-semibold text-ink-900">
                              {line.article} – {line.name}
                            </div>
                            <div className="text-[10.5px] text-ink-500">
                              {line.colour || "Default"} · Series <strong>{line.sizeSeries}</strong>
                              {line.hsn ? ` · HSN ${line.hsn}` : ""}
                              {Number(line.mrp) > 0 ? ` · MRP ₹${plainINR(line.mrp)}` : ""}
                            </div>
                          </td>
                          <td className="border-b border-ink-100 px-2 py-2">
                            <div className="inline-flex flex-col rounded border border-ink-200 bg-ink-50/70 p-1.5">
                              <div className="flex items-center gap-1 border-b border-ink-200 pb-1">
                                <span className="w-8 shrink-0 text-[10px] font-bold uppercase text-ink-500 select-none">
                                  Size:
                                </span>
                                {line.sizeQuantities.map((sq) => (
                                  <span
                                    key={`${line.key}-lbl-${sq.size}`}
                                    className="w-12 shrink-0 text-center text-[11px] font-bold text-ink-800 select-none"
                                  >
                                    {sq.size}
                                  </span>
                                ))}
                              </div>
                              <div className="mt-1 flex items-center gap-1">
                                <span className="w-8 shrink-0 text-[10px] font-bold uppercase text-ink-500 select-none">
                                  Qty:
                                </span>
                                {line.sizeQuantities.map((sq, sIdx) => {
                                  const qNum = Number(sq.qty) || 0;
                                  const missingVar = !sq.variantId;
                                  const lowStock = qNum > sq.stock;
                                  return (
                                    <div key={`${line.key}-qty-${sq.size}`} className="flex flex-col items-center">
                                      <input
                                        ref={(el) => {
                                          sizeQtyRefs.current.set(`${line.key}:${sIdx}`, el);
                                        }}
                                        aria-label={`Size ${sq.size} quantity`}
                                        data-size={sq.size}
                                        type="number"
                                        min="0"
                                        title={
                                          missingVar
                                            ? `No inventory variant for Size ${sq.size}`
                                            : `Available stock: ${sq.stock} pairs`
                                        }
                                        className={`input h-7 w-12 shrink-0 bg-white px-1 text-center text-[11.5px] font-semibold ${
                                          (qNum > 0 && (missingVar || lowStock)) ? "border-red-500 text-red-700" : ""
                                        }`}
                                        value={sq.qty}
                                        onFocus={(e) => e.currentTarget.select()}
                                        onChange={(e) => updateSizeQty(line.key, sIdx, e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (sIdx + 1 < line.sizeQuantities.length) {
                                              focusAndSelect(sizeQtyRefs.current.get(`${line.key}:${sIdx + 1}`));
                                            } else {
                                              focusAndSelect(rateRefs.current.get(line.key));
                                            }
                                          }
                                        }}
                                      />
                                      {missingVar ? (
                                        <span className="mt-0.5 text-[9px] font-semibold text-amber-700">No var</span>
                                      ) : lowStock ? (
                                        <span className="mt-0.5 text-[9px] font-semibold text-red-600">Stk {sq.stock}</span>
                                      ) : sq.stock <= 0 ? (
                                        <span className="mt-0.5 text-[9px] font-medium text-ink-400">Stk 0</span>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="mt-1 text-[10.5px] font-semibold text-ink-600">
                                Total Quantity: <span className="text-ink-950">{line.qty}</span>
                              </div>
                            </div>
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2 text-right font-bold text-ink-900">
                            {line.qty}
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2">
                            <input
                              ref={(el) => {
                                rateRefs.current.set(line.key, el);
                              }}
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="0.00"
                              className={`input h-8 w-[84px] px-1.5 text-[11px] ${
                                !(Number(line.rate) > 0) ? "border-amber-500 bg-amber-50/40" : ""
                              }`}
                              value={line.rate}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => updateLine(line.key, { rate: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  focusAndSelect(discRefs.current.get(line.key));
                                }
                              }}
                            />
                            {!(Number(line.rate) > 0) ? (
                              <div className="mt-0.5 text-[9.5px] font-semibold text-amber-700">
                                Selling Price Not Set
                              </div>
                            ) : null}
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2">
                            <input
                              ref={(el) => {
                                discRefs.current.set(line.key, el);
                              }}
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              className="input h-8 w-[62px] px-1.5 text-[11px]"
                              value={line.discount}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => updateLine(line.key, { discount: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setProductQuery("");
                                  setSeriesResults([]);
                                  setSearchOpen(false);
                                  focusAndSelect(productInputRef.current);
                                }
                              }}
                            />
                          </td>
                          <td className="border-b border-ink-100 px-2 py-2 text-right font-semibold text-ink-900">
                            ₹{plainINR(calc.lineTotal)}
                          </td>
                          <td className="border-b border-ink-100 px-1 py-2 text-center">
                            <button type="button" className="btn-ghost btn-xs text-red-600" onClick={() => removeLine(line.key)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <aside className="space-y-3 xl:sticky xl:top-[82px] xl:self-start">
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Bill Summary</h2>
                <span className="rounded bg-ink-950 px-2 py-1 text-[10.5px] font-bold text-gold-300">
                  {draftId ? "Draft" : nextNumber.formatted.replace(/^INV/, "SB")}
                </span>
              </div>
              <div className="card-body space-y-3">
                <div className="space-y-1.5 text-[12.5px]">
                  <div className="flex justify-between">
                    <span className="text-ink-500">Total Quantity</span>
                    <span className="font-semibold text-ink-900">{totalPairs} pairs</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Total Amount</span>
                    <span className="font-semibold">{inr(totals.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Total Discount</span>
                    <span className="font-semibold">{inr(totals.discountTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Round Off</span>
                    <span className="font-semibold">{roundOffFormatted}</span>
                  </div>
                </div>

                <div className="rounded-md border border-gold-300 bg-gold-50 px-3 py-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-gold-800">Current Bill Amount</span>
                    <span className="text-[22px] font-bold leading-none text-ink-950">{inr(netBillAmount)}</span>
                  </div>
                  <div className="mt-1 text-[10.5px] text-gold-800">
                    {numberToIndianWords(netBillAmount)}
                  </div>
                </div>

                <div>
                  <label className="label">Payment Mode</label>
                  <select
                    ref={paymentModeRef}
                    data-enter-handled="true"
                    className="select h-9"
                    value={paymentType}
                    onChange={(e) => handlePaymentModeChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.stopPropagation();
                        if (paymentType === "split") {
                          focusAndSelect(splitCashRef.current);
                        } else {
                          completeBillBtnRef.current?.focus();
                        }
                      }
                    }}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </div>

                {paymentType === "split" ? (
                  <div className="space-y-2 rounded-md border border-ink-200 bg-ink-50/70 p-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-ink-600">
                      Split Payment Breakdown
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { key: "cash", label: "Cash", ref: splitCashRef, next: splitCardRef },
                          { key: "card", label: "Card", ref: splitCardRef, next: splitUpiRef },
                          { key: "upi", label: "UPI", ref: splitUpiRef, next: splitBankRef },
                          { key: "bank", label: "Bank Transfer", ref: splitBankRef, next: null },
                        ] as const
                      ).map((field) => (
                        <div key={field.key}>
                          <label className="mb-0.5 block text-[11px] font-semibold text-ink-700">
                            {field.label}
                          </label>
                          <input
                            ref={field.ref}
                            data-enter-handled="true"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            className="input h-8 bg-white text-[12px] font-semibold"
                            value={splitAmounts[field.key]}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => updateSplitField(field.key, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.stopPropagation();
                                if (field.next?.current) {
                                  focusAndSelect(field.next.current);
                                } else {
                                  completeBillBtnRef.current?.focus();
                                }
                              }
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between border-t border-ink-200 pt-1.5 text-[11.5px] font-semibold">
                      <span className="text-ink-600">Total Received</span>
                      <span className="text-emerald-700">{inr(receivedNum)}</span>
                    </div>
                    <div className="flex justify-between text-[11.5px] font-semibold">
                      <span className="text-ink-600">Credit Balance</span>
                      <span className={currentBillOutstanding > 0 ? "text-red-700" : "text-emerald-700"}>
                        {inr(currentBillOutstanding)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="label">Amount Received</label>
                      <span className="mb-1 text-[10px] font-semibold text-ink-500">
                        {paymentType === "credit" ? "Auto: Credit Bill" : "Auto: Full Payment"}
                      </span>
                    </div>
                    <input
                      ref={amountReceivedRef}
                      type="number"
                      min="0"
                      step="0.01"
                      readOnly
                      className="input h-9 bg-ink-50 font-semibold text-ink-900"
                      value={receivedNum.toFixed(2)}
                    />
                  </div>
                )}

                <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[12px] space-y-1">
                  <div className="flex justify-between text-ink-600">
                    <span>Current Bill Outstanding</span>
                    <span className={currentBillOutstanding > 0 ? "font-semibold text-red-700" : "font-semibold text-emerald-700"}>
                      {inr(currentBillOutstanding)}
                    </span>
                  </div>
                  <div className="flex justify-between text-ink-600">
                    <span>Previous Balance</span>
                    <span>{inr(previousBalance)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-ink-950 border-t border-ink-200 pt-1">
                    <span>Net Outstanding Balance</span>
                    <span className={netOutstanding > 0 ? "text-red-700" : "text-emerald-700"}>
                      {inr(Math.max(0, netOutstanding))}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="label">Notes (Optional)</label>
                  <input className="input h-8" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>

                <button
                  ref={completeBillBtnRef}
                  type="button"
                  className="btn-primary h-10 w-full"
                  onClick={() => save("issued")}
                  disabled={busy !== null}
                >
                  {busy === "issued" ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />} Complete Bill (F9)
                </button>
              </div>
            </section>
          </aside>
        </div>
      ) : null}

      <QuickSeriesModal
        open={newProductOpen}
        initialQuery={productQuery}
        onClose={() => setNewProductOpen(false)}
        onCreated={(createdSeries) => {
          setNewProductOpen(false);
          seriesCatalogRef.current = [createdSeries, ...seriesCatalogRef.current];
          searchCacheRef.current.clear();
          addSeries(createdSeries);
        }}
      />
    </div>
  );
}

function QuickSeriesModal({
  open,
  initialQuery,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialQuery: string;
  onClose: () => void;
  onCreated: (row: SeriesSearchRow) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    articleNumber: "",
    category: "Men",
    colour: "Black",
    sizeRange: "7*10",
    mrp: "",
    sellingPrice: "",
    openingStock: "0",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const q = initialQuery.trim();
    const looksLikeArt = /^[A-Za-z0-9-]+$/.test(q) && /\d/.test(q);
    setForm((p) => ({
      ...p,
      articleNumber: looksLikeArt ? q.toUpperCase() : p.articleNumber,
      name: looksLikeArt ? p.name : q,
    }));
  }, [open, initialQuery]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.articleNumber.trim()) {
      toast("Product name and article number are required.", "error");
      return;
    }
    const { sizes, error } = parseFootwearSizeRange(form.sizeRange);
    if (error || sizes.length === 0) {
      toast(error || "Enter a valid size series (e.g. 7*10).", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          articleNumber: form.articleNumber,
          category: form.category,
          colour: form.colour,
          sizeRange: form.sizeRange,
          hsnCode: "6402",
          mrp: Number(form.mrp) || 0,
          wholesaleRate: Number(form.sellingPrice) || 0,
          gstRate: 0,
          unit: "pairs",
          active: true,
          variants: sizes.map((sz) => ({
            size: sz,
            colour: form.colour,
            sku: `${form.articleNumber}-${form.colour.slice(0, 3).toUpperCase()}-${sz}`,
            openingStock: Number(form.openingStock) || 0,
            active: true,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create product.");

      const searchRes = await fetch(`/api/products/search?q=${encodeURIComponent(form.articleNumber)}`);
      const searchJson = await searchRes.json().catch(() => ({ series: [] }));
      const found = (searchJson.series ?? [])[0];
      if (found) {
        onCreated(found);
      } else {
        onClose();
      }
      toast("Product series created.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create product.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add New Product Series" size="md">
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <div>
          <label className="label">Article Number *</label>
          <input className="input uppercase" value={form.articleNumber} onChange={(e) => setForm({ ...form, articleNumber: e.target.value.toUpperCase() })} />
        </div>
        <div>
          <label className="label">Product Name *</label>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="label">Category</label>
          <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {FOOTWEAR_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Colour *</label>
          <input className="input" value={form.colour} onChange={(e) => setForm({ ...form, colour: e.target.value })} />
        </div>
        <div>
          <label className="label">Size Series (e.g. 7*10) *</label>
          <input className="input" value={form.sizeRange} onChange={(e) => setForm({ ...form, sizeRange: e.target.value })} />
        </div>
        <div>
          <label className="label">Selling Price (₹) *</label>
          <input type="number" className="input" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} />
        </div>
        <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
          <button type="button" className="btn-outline btn-sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary btn-sm" disabled={saving}>
            {saving ? <Spinner /> : null} Create &amp; Add
          </button>
        </div>
      </form>
    </Modal>
  );
}
