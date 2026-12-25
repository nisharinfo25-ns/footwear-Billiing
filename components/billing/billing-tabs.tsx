"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileCheck2,
  FileDown,
  FilePenLine,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { Badge, EmptyState, Spinner, StatCard } from "@/components/ui";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate, todayIST } from "@/lib/dates";
import { inr } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";

export type BillingListRow = {
  id: string;
  invoice_number: string | null;
  invoice_date: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  customer_gstin: string | null;
  supply_type: string;
  payment_type: string;
  payment_status: string;
  status: string;
  subtotal: string | number;
  gst_total?: string | number;
  tax_total?: string | number;
  grand_total: string | number;
  amount_received: string | number;
  balance_due: string | number;
  notes: string | null;
  created_at?: string;
};

export function GstInvoiceTab({
  initialSales,
}: {
  initialSales: BillingListRow[];
}) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<BillingListRow[]>(initialSales);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<BillingListRow | null>(initialSales[0] ?? null);

  async function searchSales(queryText: string) {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/invoices?mode=list&status=issued&q=${encodeURIComponent(queryText)}`,
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.rows)) {
        setRows(data.rows);
        if (data.rows.length > 0 && (!selected || !data.rows.some((r: BillingListRow) => r.id === selected.id))) {
          setSelected(data.rows[0]);
        }
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-[12px] text-blue-900">
        GST Invoices are generated directly from already-recorded Sales Bills without re-deducting stock or duplicating customer ledger entries (works even if current stock is zero).
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="card lg:col-span-7">
          <div className="card-header">
            <h2 className="card-title">Select Recorded Sale</h2>
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-400" />
              <input
                className="input h-8 pl-8 text-[12px]"
                placeholder="Bill no, customer, phone..."
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  void searchSales(e.target.value);
                }}
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8 text-ink-400">
                <Spinner />
              </div>
            ) : rows.length === 0 ? (
              <EmptyState title="No recorded sales found" description="Complete a Sales Bill first to generate a GST Invoice." />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Bill No</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th className="num">Amount</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setSelected(r)}
                      className={`cursor-pointer ${selected?.id === r.id ? "bg-blue-50/70" : ""}`}
                    >
                      <td className="font-semibold text-ink-900">{r.invoice_number}</td>
                      <td>{formatDate(r.invoice_date)}</td>
                      <td>
                        <div className="font-medium text-ink-900">{r.customer_name}</div>
                        <div className="text-[10.5px] text-ink-400">{r.customer_gstin || "Unregistered"}</div>
                      </td>
                      <td className="num font-semibold">{inr(r.grand_total)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(r);
                          }}
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="card lg:col-span-5">
          <div className="card-header">
            <h2 className="card-title">GST Tax Invoice Actions</h2>
          </div>
          <div className="card-body space-y-3">
            {selected ? (
              <>
                <div className="rounded-lg border border-ink-200 bg-ink-50 p-3 text-[12px] space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-ink-500">Invoice / Bill No</span>
                    <strong className="text-ink-900">{selected.invoice_number}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Date</span>
                    <span className="font-medium">{formatDate(selected.invoice_date)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Customer</span>
                    <span className="font-medium">{selected.customer_name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">GSTIN</span>
                    <span className="font-medium">{selected.customer_gstin || "Unregistered"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-500">Supply Type</span>
                    <span className="font-medium uppercase">{selected.supply_type}</span>
                  </div>
                  <div className="flex justify-between border-t border-ink-200 pt-1.5">
                    <span className="font-semibold text-ink-700">Net Invoice Total</span>
                    <strong className="text-ink-900">{inr(selected.grand_total)}</strong>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <Link href={`/invoices/${selected.id}`} className="btn-primary w-full">
                    <FileCheck2 className="h-4 w-4" /> Preview &amp; Download GST Invoice PDF
                  </Link>
                  <Link href={`/invoices/${selected.id}?print=1`} className="btn-outline w-full">
                    <Printer className="h-4 w-4" /> Print GST Tax Invoice (A4)
                  </Link>
                </div>
              </>
            ) : (
              <p className="text-[12.5px] text-ink-500">Select a recorded sale on the left to preview or print its GST Tax Invoice.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function DraftsQuotationsTab({
  initialDrafts,
  onEditDraft,
}: {
  initialDrafts: BillingListRow[];
  onEditDraft: (draftId: string) => void;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<BillingListRow[]>(initialDrafts);
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setRows(initialDrafts);
  }, [initialDrafts]);

  async function refresh() {
    const res = await fetch("/api/invoices?mode=list&status=draft");
    const data = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(data.rows)) setRows(data.rows);
  }

  async function deleteDraft(id: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/invoices/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not delete quotation.");
      toast("Quotation / Draft deleted.");
      await refresh();
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete quotation.", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function convertToSale(id: string) {
    setBusyId(id);
    try {
      const detailRes = await fetch(`/api/invoices?id=${id}`);
      const inv = await detailRes.json().catch(() => null);
      if (!detailRes.ok || !inv) throw new Error("Could not load quotation details.");
      if (inv.status !== "draft") throw new Error("This quotation has already been converted.");

      const payload = {
        draftId: inv.id,
        idempotencyKey: `convert-${inv.id}-${Date.now()}`,
        status: "issued",
        invoiceDate: todayIST(),
        customer: {
          id: inv.customer_id,
          name: inv.customer_name,
          gstin: inv.customer_gstin || "",
          phone: inv.customer_phone || "",
          email: inv.customer_email || "",
          billingAddress: inv.billing_address || "",
          shippingAddress: inv.shipping_address || "",
          billingState: inv.billing_state || "",
          billingStateCode: inv.billing_state_code || "",
          billingPin: inv.billing_pin_code || "",
          shippingState: inv.shipping_state || "",
          shippingStateCode: inv.shipping_state_code || "",
          shippingPin: inv.shipping_pin_code || "",
        },
        placeOfSupply: inv.place_of_supply || "Tamil Nadu",
        placeOfSupplyCode: inv.place_of_supply_code || "33",
        paymentType: inv.payment_type || "cash",
        amountReceived: Number(inv.amount_received ?? 0),
        additionalCharges: Number(inv.additional_charges ?? 0),
        additionalChargesLabel: inv.additional_charges_label || "Freight / Other Charges",
        notes: inv.notes || "",
        ewayPlan: "not_required",
        transport: inv.transport || {},
        items: (inv.items ?? []).map((item: any) => ({
          productId: item.product_id,
          variantId: item.variant_id,
          description: item.description,
          hsnCode: item.hsn_code,
          articleNumber: item.article_number,
          size: item.size,
          colour: item.colour,
          mrp: Number(item.mrp ?? 0),
          quantity: Number(item.quantity ?? 0),
          unit: item.unit || "pairs",
          rate: Number(item.rate ?? 0),
          discountPercent: Number(item.discount_percent ?? 0),
          gstRate: Number(item.gst_rate ?? 0),
        })),
      };

      const saveRes = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const saved = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok) throw new Error(saved.error ?? "Could not convert quotation to sale.");
      toast(`Converted to Sale ${saved.invoiceNumber ?? ""}!`);
      await refresh();
      router.push(`/invoices/${saved.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not convert quotation.", "error");
    } finally {
      setBusyId(null);
    }
  }

  const filteredRows = rows.filter((r) => {
    if (from && r.invoice_date < from) return false;
    if (to && r.invoice_date > to) return false;
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return (
      (r.invoice_number ?? "").toLowerCase().includes(term) ||
      r.customer_name.toLowerCase().includes(term) ||
      (r.customer_phone ?? "").toLowerCase().includes(term)
    );
  });

  const totalQuotAmount = filteredRows.reduce((s, r) => s + Number(r.grand_total ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Total Quotations" value={filteredRows.length.toLocaleString("en-IN")} hint="Non-posting estimates" accent="blue" />
        <StatCard label="Quotation Value" value={inr(totalQuotAmount, 0)} hint="Filtered quotation total" accent="gold" />
        <StatCard label="Stock Impact" value="0 Pairs" hint="Quotations never deduct stock" accent="green" />
      </div>

      <div className="card p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input
              className="input pl-8"
              placeholder="Search quotation no. or customer..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="flex gap-2 md:col-span-2">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
            <button
              type="button"
              className="btn-outline btn-sm shrink-0"
              onClick={() => void downloadPdf("quotation-history-table", `quotations-${todayIST()}.pdf`)}
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
            <button
              type="button"
              className="btn-outline btn-sm shrink-0"
              onClick={async () => {
                const XLSX = await import("xlsx");
                const ws = XLSX.utils.json_to_sheet(
                  filteredRows.map((r) => ({
                    "Quotation No": r.invoice_number || `QT-${r.id.slice(0, 6).toUpperCase()}`,
                    Date: formatDate(r.invoice_date),
                    Customer: r.customer_name,
                    "Total Amount": Number(r.grand_total ?? 0),
                    Status: "Quotation",
                  })),
                );
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Quotations");
                XLSX.writeFile(wb, `quotations-${todayIST()}.xlsx`);
              }}
            >
              <FileDown className="h-3.5 w-3.5" /> Excel
            </button>
            <button type="button" className="btn-outline btn-sm shrink-0" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Quotation History</h2>
            <p className="text-[11.5px] text-ink-400">
              Non-posting estimates — stock and customer ledger are updated only when converted to a bill.
            </p>
          </div>
          <button type="button" className="btn-outline btn-sm" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
        {filteredRows.length === 0 ? (
          <EmptyState
            title="No quotations found"
            description="Click Generate Quotation in Billing to create a non-posting quotation."
          />
        ) : (
          <div id="quotation-history-table" className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Quotation No</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th className="text-right">Quotation Amount</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap font-semibold text-ink-900">
                      {r.invoice_number || `QT-${r.id.slice(0, 6).toUpperCase()}`}
                    </td>
                    <td className="whitespace-nowrap">{formatDate(r.invoice_date)}</td>
                    <td className="max-w-[220px]">
                      <div className="truncate font-medium text-ink-900">{r.customer_name}</div>
                    </td>
                    <td className="whitespace-nowrap text-right font-semibold">{inr(r.grand_total)}</td>
                    <td>
                      <Badge tone="neutral">Quotation</Badge>
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          className="btn-outline btn-xs"
                          onClick={() => onEditDraft(r.id)}
                          title="Edit Quotation"
                        >
                          <FilePenLine className="h-3.5 w-3.5" /> Edit
                        </button>
                        <Link href={`/invoices/${r.id}?print=1`} className="btn-outline btn-xs" title="View / Print Quotation PDF">
                          <Printer className="h-3.5 w-3.5" /> PDF
                        </Link>
                        <button
                          type="button"
                          className="btn-primary btn-xs"
                          onClick={() => onEditDraft(r.id)}
                          title="Convert Quotation to Sales Bill"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Convert
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-xs text-red-700"
                          disabled={busyId === r.id}
                          onClick={() => void deleteDraft(r.id)}
                          title="Delete Quotation"
                          aria-label="Delete Quotation"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function BillHistoryTab({
  initialBills,
}: {
  initialBills: BillingListRow[];
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [payFilter, setPayFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<BillingListRow[]>(initialBills);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [returnTarget, setReturnTarget] = useState<any | null>(null);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, { qty: string; damaged: boolean }>>({});
  const [returnReason, setReturnReason] = useState("");
  const [returnBusy, setReturnBusy] = useState(false);

  const [payTarget, setPayTarget] = useState<BillingListRow | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payNotes, setPayNotes] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  async function submitBillPayment() {
    if (!payTarget || !payTarget.customer_id) return;
    const amt = Number(payAmount);
    if (!(amt > 0)) {
      toast("Enter payment amount greater than zero.", "error");
      return;
    }
    setPayBusy(true);
    try {
      const res = await fetch("/api/accounts/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: payTarget.id,
          customerId: payTarget.customer_id,
          amount: amt,
          method: payMethod,
          paidAt: todayIST(),
          notes: payNotes || `Payment for ${payTarget.invoice_number ?? "Bill"}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record payment.");
      toast("Payment received & ledger updated.");
      setPayTarget(null);
      await searchBills(q);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record payment.", "error");
    } finally {
      setPayBusy(false);
    }
  }

  async function searchBills(queryText: string) {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/invoices?mode=list&status=all&q=${encodeURIComponent(queryText)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(data.error ?? "Could not load bill history.");
        return;
      }
      if (Array.isArray(data.rows)) {
        setRows(data.rows.filter((r: BillingListRow) => r.status !== "draft"));
      }
    } catch {
      setLoadError("Network error while loading bill history.");
    } finally {
      setLoading(false);
    }
  }

  async function exportBillsExcel() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(
      rows.map((r) => ({
        "Bill No": r.invoice_number ?? "-",
        Date: formatDate(r.invoice_date),
        Customer: r.customer_name,
        Mode: r.payment_type,
        "Bill Amount": Number(r.grand_total ?? 0),
        Received: Number(r.amount_received ?? 0),
        Balance: Number(r.balance_due ?? 0),
        Status: r.status === "cancelled" ? "Cancelled" : PAYMENT_STATUS_LABELS[r.payment_status] ?? r.payment_status,
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Bill History");
    XLSX.writeFile(wb, `bill-history-${todayIST()}.xlsx`);
  }

  async function openReturnModal(id: string) {
    try {
      const res = await fetch(`/api/invoices?id=${id}`);
      const inv = await res.json().catch(() => null);
      if (!res.ok || !inv) throw new Error("Could not load bill details.");
      setReturnTarget(inv);
      const map: Record<string, { qty: string; damaged: boolean }> = {};
      for (const item of inv.items ?? []) {
        map[item.id] = { qty: "", damaged: false };
      }
      setReturnQtyMap(map);
      setReturnReason("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not open return modal.", "error");
    }
  }

  async function submitReturn() {
    if (!returnTarget) return;
    const items = (returnTarget.items ?? [])
      .map((item: any) => {
        const entry = returnQtyMap[item.id];
        const qty = Number(entry?.qty ?? 0);
        if (!(qty > 0)) return null;
        return {
          invoiceItemId: item.id,
          variantId: item.variant_id,
          articleNumber: item.article_number,
          productName: item.description,
          colour: item.colour,
          size: item.size,
          quantity: qty,
          isDamaged: Boolean(entry?.damaged),
          rate: Number(item.rate ?? 0),
          gstRate: Number(item.gst_rate ?? 0),
        };
      })
      .filter(Boolean);

    if (items.length === 0) {
      toast("Enter at least one return quantity.", "error");
      return;
    }
    setReturnBusy(true);
    try {
      const res = await fetch("/api/invoices/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: returnTarget.id,
          returnDate: todayIST(),
          reason: returnReason || "Customer return",
          idempotencyKey: `sret-${returnTarget.id}-${Date.now()}`,
          items,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record sales return.");
      toast("Sales return recorded & inventory/ledger updated.");
      setReturnTarget(null);
      void searchBills(q);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record sales return.", "error");
    } finally {
      setReturnBusy(false);
    }
  }

  useEffect(() => {
    setRows(initialBills);
  }, [initialBills]);

  const filteredRows = rows.filter((r) => {
    if (payFilter !== "all" && r.payment_status !== payFilter) return false;
    if (from && r.invoice_date < from) return false;
    if (to && r.invoice_date > to) return false;
    return true;
  });

  const billStats = filteredRows.reduce(
    (acc, r) => {
      if (r.status === "issued") {
        acc.total += Number(r.grand_total ?? 0);
        acc.received += Number(r.amount_received ?? 0);
        acc.due += Number(r.balance_due ?? 0);
      }
      return acc;
    },
    { total: 0, received: 0, due: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Total Bills" value={filteredRows.length.toLocaleString("en-IN")} hint="Completed sales bills" accent="blue" />
        <StatCard label="Bill Amount" value={inr(billStats.total, 0)} hint="Total billed value" accent="gold" />
        <StatCard label="Received Amount" value={inr(billStats.received, 0)} hint="Payments collected" accent="green" />
        <StatCard label="Outstanding" value={inr(billStats.due, 0)} hint="Customer balance due" accent={billStats.due > 0 ? "red" : "green"} />
      </div>

      <div className="card p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input
              className="input pl-8"
              placeholder="Search bill no, customer, phone..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                void searchBills(e.target.value);
              }}
            />
          </div>
          <select className="select" value={payFilter} onChange={(e) => setPayFilter(e.target.value)} aria-label="Payment status">
            <option value="all">All payment statuses</option>
            <option value="paid">Paid</option>
            <option value="partial">Partially Paid</option>
            <option value="unpaid">Unpaid</option>
          </select>
          <div className="flex gap-2 md:col-span-2">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
            <button
              type="button"
              className="btn-outline btn-sm shrink-0"
              onClick={() => void downloadPdf("bill-history-table", `bill-history-${todayIST()}.pdf`)}
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
            <button type="button" className="btn-outline btn-sm shrink-0" onClick={() => void exportBillsExcel()}>
              <FileDown className="h-3.5 w-3.5" /> Excel
            </button>
            <button type="button" className="btn-outline btn-sm shrink-0" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">Sales Bill History</h2>
          <button type="button" className="btn-outline btn-sm" onClick={() => void searchBills(q)}>
            Refresh
          </button>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-ink-400">
            <Spinner />
          </div>
        ) : loadError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50 p-4 text-[13px] text-red-700">
            <span>Could not load bill history: {loadError}</span>
            <button type="button" className="btn-outline btn-sm" onClick={() => void searchBills(q)}>
              Retry
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <EmptyState title="No sales bills found" description="Completed sales bills will appear here." />
        ) : (
          <div id="bill-history-table" className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bill No</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Mode</th>
                  <th className="text-right">Bill Amount</th>
                  <th className="text-right">Received</th>
                  <th className="text-right">Outstanding</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap font-semibold text-ink-900">{r.invoice_number}</td>
                    <td className="whitespace-nowrap">{formatDate(r.invoice_date)}</td>
                    <td className="max-w-[200px]">
                      <div className="truncate font-medium text-ink-900">{r.customer_name}</div>
                    </td>
                    <td className="whitespace-nowrap uppercase text-[11px]">{r.payment_type}</td>
                    <td className="whitespace-nowrap text-right font-semibold">{inr(r.grand_total)}</td>
                    <td className="whitespace-nowrap text-right text-emerald-700">{inr(r.amount_received)}</td>
                    <td className="whitespace-nowrap text-right font-semibold text-red-700">{inr(r.balance_due)}</td>
                    <td className="whitespace-nowrap">
                      <Badge tone={r.status === "cancelled" ? "danger" : r.payment_status === "paid" ? "success" : "warning"}>
                        {r.status === "cancelled" ? "Cancelled" : PAYMENT_STATUS_LABELS[r.payment_status] ?? r.payment_status}
                      </Badge>
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <Link href={`/invoices/${r.id}`} className="btn-outline btn-xs" title="View / Print Bill">
                          <Printer className="h-3.5 w-3.5" /> View
                        </Link>
                        {r.status === "issued" && Number(r.balance_due) > 0 && r.customer_id ? (
                          <button
                            type="button"
                            className="btn-primary btn-xs"
                            onClick={() => {
                              setPayTarget(r);
                              setPayAmount(String(Number(r.balance_due).toFixed(2)));
                              setPayMethod("cash");
                              setPayNotes("");
                            }}
                            title="Receive Payment"
                          >
                            Pay
                          </button>
                        ) : null}
                        {r.status === "issued" ? (
                          <button
                            type="button"
                            className="btn-outline btn-xs"
                            onClick={() => void openReturnModal(r.id)}
                            title="Sales Return"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Return
                          </button>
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

      <Modal
        open={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title="Sales Return"
        subtitle={returnTarget ? `${returnTarget.invoice_number} · ${returnTarget.customer_name}` : ""}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setReturnTarget(null)}>
              Cancel
            </button>
            <button type="button" className="btn-primary btn-sm" onClick={() => void submitReturn()} disabled={returnBusy}>
              {returnBusy ? <Spinner /> : <RotateCcw className="h-3.5 w-3.5" />} Confirm Return
            </button>
          </>
        }
      >
        {returnTarget ? (
          <div className="space-y-3 p-4">
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Size / Colour</th>
                    <th className="num">Billed Qty</th>
                    <th className="num">Return Qty</th>
                    <th>Damaged?</th>
                  </tr>
                </thead>
                <tbody>
                  {(returnTarget.items ?? []).map((item: any) => {
                    const entry = returnQtyMap[item.id] ?? { qty: "", damaged: false };
                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="font-medium text-ink-900">{item.description}</div>
                          <div className="text-[10.5px] text-ink-400">{item.article_number}</div>
                        </td>
                        <td>
                          {item.size || "-"} / {item.colour || "-"}
                        </td>
                        <td className="num">{item.quantity}</td>
                        <td className="num">
                          <input
                            type="number"
                            min="0"
                            max={item.quantity}
                            className="input h-8 w-20 text-right"
                            value={entry.qty}
                            onChange={(e) =>
                              setReturnQtyMap((prev) => ({
                                ...prev,
                                [item.id]: { ...entry, qty: e.target.value },
                              }))
                            }
                          />
                        </td>
                        <td>
                          <label className="inline-flex items-center gap-1.5 text-[12px]">
                            <input
                              type="checkbox"
                              checked={entry.damaged}
                              onChange={(e) =>
                                setReturnQtyMap((prev) => ({
                                  ...prev,
                                  [item.id]: { ...entry, damaged: e.target.checked },
                                }))
                              }
                            />
                            Damaged
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <label className="label">Reason / Notes</label>
              <input
                className="input"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Size mismatch / customer return / damaged item"
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Receive Payment · ${payTarget?.invoice_number ?? ""}`}
        subtitle={payTarget ? `${payTarget.customer_name} · Balance Due: ${inr(payTarget.balance_due)}` : ""}
        size="md"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setPayTarget(null)}>Cancel</button>
            <button type="button" className="btn-primary btn-sm" onClick={() => void submitBillPayment()} disabled={payBusy}>
              {payBusy ? <Spinner /> : null} Save Payment
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div>
            <label className="label">Amount (₹) *</label>
            <input type="number" min="0.01" step="0.01" className="input" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </div>
          <div>
            <label className="label">Payment Mode</label>
            <select className="select" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank">Bank Transfer</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Notes (Optional)</label>
            <input className="input" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
