"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Building2, IndianRupee, Pencil, Plus, Search, Wallet } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, PageHeader, Spinner, StatCard } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { INDIAN_STATES } from "@/lib/constants";
import { formatDate, todayIST } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";

export type SupplierRow = {
  id: string;
  name: string;
  supplier_code: string | null;
  gstin: string | null;
  pan: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  state: string | null;
  state_code: string | null;
  opening_balance: string | number;
  payment_terms: string | null;
  bank_name: string | null;
  bank_account_no: string | null;
  ifsc_code: string | null;
  notes: string | null;
  active: boolean;
  total_purchases: number;
  total_paid: number;
  total_returns: number;
  outstanding_payable: number;
  last_tx_date: string | null;
};

export type SupplierLedgerEntry = {
  id: string;
  supplier_id: string;
  entry_date: string;
  entry_type: string;
  reference_id?: string | null;
  reference_no: string | null;
  description: string | null;
  payable_increase: string | number;
  payable_reduction: string | number;
  created_at: string;
};

export function SuppliersManager({
  suppliers,
  ledgerEntries,
}: {
  suppliers: SupplierRow[];
  ledgerEntries: SupplierLedgerEntry[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [ledgerSupplier, setLedgerSupplier] = useState<SupplierRow | null>(null);
  const [viewPurchase, setViewPurchase] = useState<any | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    id: "" as string,
    name: "",
    supplierCode: "",
    gstin: "",
    pan: "",
    contactPerson: "",
    phone: "",
    email: "",
    address: "",
    stateCode: "33",
    openingBalance: "0",
    paymentTerms: "",
    bankName: "",
    bankAccountNo: "",
    ifscCode: "",
    notes: "",
    active: true,
  });

  const [payForm, setPayForm] = useState({
    supplierId: "",
    amount: "",
    method: "cash",
    reference: "",
    paidAt: todayIST(),
    notes: "",
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone ?? "").toLowerCase().includes(q) ||
        (s.gstin ?? "").toLowerCase().includes(q) ||
        (s.supplier_code ?? "").toLowerCase().includes(q),
    );
  }, [suppliers, query]);

  const totals = useMemo(() => {
    return suppliers.reduce(
      (acc, s) => {
        acc.purchases += s.total_purchases;
        acc.paid += s.total_paid;
        acc.payable += s.outstanding_payable;
        return acc;
      },
      { purchases: 0, paid: 0, payable: 0 },
    );
  }, [suppliers]);

  const activeLedger = useMemo(() => {
    if (!ledgerSupplier) return [];
    let running = Number(ledgerSupplier.opening_balance ?? 0);
    const rows = ledgerEntries
      .filter((e) => e.supplier_id === ledgerSupplier.id)
      .map((e) => {
        running += num(e.payable_increase) - num(e.payable_reduction);
        return { ...e, running };
      });
    return rows.reverse();
  }, [ledgerSupplier, ledgerEntries]);

  async function openPurchaseFromLedger(purchaseId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/purchases?id=${encodeURIComponent(purchaseId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error ?? "Could not load purchase.");
      setViewPurchase(data);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not load purchase.", "error");
    } finally {
      setBusy(false);
    }
  }

  function openNew() {
    setForm({
      id: "",
      name: "",
      supplierCode: "",
      gstin: "",
      pan: "",
      contactPerson: "",
      phone: "",
      email: "",
      address: "",
      stateCode: "33",
      openingBalance: "0",
      paymentTerms: "",
      bankName: "",
      bankAccountNo: "",
      ifscCode: "",
      notes: "",
      active: true,
    });
    setModalOpen(true);
  }

  function openEdit(s: SupplierRow) {
    setForm({
      id: s.id,
      name: s.name,
      supplierCode: s.supplier_code ?? "",
      gstin: s.gstin ?? "",
      pan: s.pan ?? "",
      contactPerson: s.contact_person ?? "",
      phone: s.phone ?? "",
      email: s.email ?? "",
      address: s.address ?? "",
      stateCode: s.state_code ?? "33",
      openingBalance: String(s.opening_balance ?? 0),
      paymentTerms: s.payment_terms ?? "",
      bankName: s.bank_name ?? "",
      bankAccountNo: s.bank_account_no ?? "",
      ifscCode: s.ifsc_code ?? "",
      notes: s.notes ?? "",
      active: s.active,
    });
    setModalOpen(true);
  }

  async function saveSupplier() {
    if (!form.name.trim()) {
      toast("Supplier name is required.", "error");
      return;
    }
    setBusy(true);
    try {
      const stateName = INDIAN_STATES.find((st) => st.code === form.stateCode)?.name ?? "Tamil Nadu";
      const res = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: form.id || null,
          name: form.name,
          supplierCode: form.supplierCode,
          gstin: form.gstin,
          pan: form.pan,
          contactPerson: form.contactPerson,
          phone: form.phone,
          email: form.email,
          address: form.address,
          state: stateName,
          stateCode: form.stateCode,
          openingBalance: Number(form.openingBalance) || 0,
          paymentTerms: form.paymentTerms,
          bankName: form.bankName,
          bankAccountNo: form.bankAccountNo,
          ifscCode: form.ifscCode,
          notes: form.notes,
          active: form.active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save supplier.");
      toast(form.id ? "Supplier updated." : "Supplier created.");
      setModalOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save supplier.", "error");
    } finally {
      setBusy(false);
    }
  }

  function openPayment(s: SupplierRow) {
    setPayForm({
      supplierId: s.id,
      amount: s.outstanding_payable > 0 ? s.outstanding_payable.toFixed(2) : "",
      method: "cash",
      reference: "",
      paidAt: todayIST(),
      notes: "",
    });
    setPayOpen(true);
  }

  async function submitPayment() {
    if (!(Number(payForm.amount) > 0)) {
      toast("Enter a valid payment amount.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/suppliers/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payForm,
          amount: Number(payForm.amount),
          idempotencyKey: `spay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record payment.");
      toast("Supplier payment recorded.");
      setPayOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record payment.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-wrap">
      <PageHeader
        title="Suppliers & Ledger"
        subtitle="Manage footwear distributors, purchase payables, supplier payments, and running ledgers."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={() => void downloadPdf("suppliers-list-table", `suppliers-${todayIST()}.pdf`)}
            >
              PDF
            </button>
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={async () => {
                const XLSX = await import("xlsx");
                const ws = XLSX.utils.json_to_sheet(
                  filtered.map((s) => ({
                    Name: s.name,
                    Phone: s.phone || "-",
                    "Total Purchases": s.total_purchases,
                    "Total Paid": s.total_paid,
                    "Total Returns": s.total_returns,
                    "Outstanding Payable": s.outstanding_payable,
                  })),
                );
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Suppliers");
                XLSX.writeFile(wb, `suppliers-${todayIST()}.xlsx`);
              }}
            >
              Excel
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={() => window.print()}>
              Print
            </button>
            <button className="btn-primary" onClick={openNew}>
              <Plus className="h-4 w-4" /> New Supplier
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Suppliers" value={suppliers.length} hint="Active footwear distributors" icon={<Building2 className="h-4 w-4" />} />
        <StatCard label="Total Purchases" value={inr(totals.purchases, 0)} hint="Cumulative recorded purchases" accent="blue" />
        <StatCard label="Total Paid" value={inr(totals.paid, 0)} hint="Payments made to suppliers" accent="green" icon={<Wallet className="h-4 w-4" />} />
        <StatCard label="Outstanding Payable" value={inr(totals.payable, 0)} hint="Net supplier balance due" accent={totals.payable > 0 ? "red" : "green"} icon={<IndianRupee className="h-4 w-4" />} />
      </div>

      <div className="card mt-4 p-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input className="input pl-8" placeholder="Search supplier name, GSTIN, code or phone" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      <section className="card mt-4">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            title="No suppliers found"
            description="Add a footwear distributor or supplier to record purchases and track payables."
            action={<button className="btn-primary btn-sm" onClick={openNew}><Plus className="h-3.5 w-3.5" /> New Supplier</button>}
          />
        ) : (
          <div id="suppliers-list-table" className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>GSTIN / Contact</th>
                  <th className="text-right">Purchases</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Returns</th>
                  <th className="text-right">Payable Balance</th>
                  <th>Last Tx</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="font-semibold text-ink-900">{s.name}</div>
                      <div className="text-[10.5px] text-ink-400">{[s.supplier_code, s.state].filter(Boolean).join(" · ") || "Distributor"}</div>
                    </td>
                    <td>
                      <div className="text-[12px]">{s.gstin || "Unregistered"}</div>
                      <div className="text-[10.5px] text-ink-400">{s.phone || s.contact_person || "-"}</div>
                    </td>
                    <td className="text-right">{inr(s.total_purchases, 0)}</td>
                    <td className="text-right text-emerald-700">{inr(s.total_paid, 0)}</td>
                    <td className="text-right">{inr(s.total_returns, 0)}</td>
                    <td className={`text-right font-semibold ${s.outstanding_payable > 0 ? "text-red-700" : "text-emerald-700"}`}>
                      {inr(s.outstanding_payable)}
                    </td>
                    <td className="text-[11.5px] text-ink-500">{s.last_tx_date ? formatDate(s.last_tx_date) : "-"}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button className="btn-outline btn-xs" onClick={() => setLedgerSupplier(s)} title="View Ledger">
                          <BookOpen className="h-3 w-3" /> Ledger
                        </button>
                        <button className="btn-primary btn-xs" onClick={() => openPayment(s)}>
                          Pay
                        </button>
                        <button className="btn-ghost btn-xs" onClick={() => openEdit(s)} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? "Edit Supplier" : "New Supplier"}
        subtitle="Supplier details are reused automatically in future purchases."
        size="lg"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveSupplier} disabled={busy}>
              {busy ? <Spinner /> : null} Save Supplier
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2"><label className="label">Supplier Name *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label className="label">Supplier ID / Code</label><input className="input" value={form.supplierCode} onChange={(e) => setForm({ ...form, supplierCode: e.target.value })} /></div>
          <div><label className="label">GSTIN</label><input className="input uppercase" maxLength={15} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} /></div>
          <div><label className="label">PAN</label><input className="input uppercase" maxLength={10} value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })} /></div>
          <div><label className="label">Contact Person</label><input className="input" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} /></div>
          <div><label className="label">Mobile Number</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div><label className="label">Email</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div>
            <label className="label">State</label>
            <select className="select" value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value })}>
              {INDIAN_STATES.map((st) => <option key={st.code} value={st.code}>{st.name} ({st.code})</option>)}
            </select>
          </div>
          <div className="sm:col-span-2"><label className="label">Address</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div><label className="label">Opening Balance</label><input type="number" step="0.01" className="input" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></div>
          <div><label className="label">Payment Terms</label><input className="input" value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} placeholder="e.g. 30 Days" /></div>
          <div><label className="label">Bank Name</label><input className="input" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></div>
          <div><label className="label">Account Number</label><input className="input" value={form.bankAccountNo} onChange={(e) => setForm({ ...form, bankAccountNo: e.target.value })} /></div>
          <div><label className="label">IFSC Code</label><input className="input uppercase" value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })} /></div>
          <div className="sm:col-span-2"><label className="label">Remarks</label><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal
        open={Boolean(ledgerSupplier)}
        onClose={() => setLedgerSupplier(null)}
        title={`Supplier Ledger · ${ledgerSupplier?.name ?? ""}`}
        subtitle={`Outstanding Payable: ${inr(ledgerSupplier?.outstanding_payable ?? 0)}`}
        size="xl"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setLedgerSupplier(null)}>Close</button>
            {ledgerSupplier ? (
              <>
                <button
                  className="btn-outline btn-sm"
                  onClick={async () => {
                    const XLSX = await import("xlsx");
                    const ws = XLSX.utils.json_to_sheet(
                      activeLedger.map((e) => ({
                        Date: formatDate(e.entry_date),
                        Type: e.entry_type,
                        Reference: e.reference_no || "-",
                        Description: e.description || "-",
                        Payable_Increase: num(e.payable_increase),
                        Payable_Reduction: num(e.payable_reduction),
                        Balance: e.running,
                      })),
                    );
                    const wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, ws, "Supplier Ledger");
                    XLSX.writeFile(wb, `supplier-ledger-${ledgerSupplier.name.replace(/\s+/g, "-")}.xlsx`);
                  }}
                >
                  Excel
                </button>
                <button
                  className="btn-outline btn-sm"
                  onClick={() =>
                    void downloadPdf(
                      "supplier-ledger-print",
                      `supplier-ledger-${ledgerSupplier.name.replace(/\s+/g, "-")}.pdf`,
                    )
                  }
                >
                  PDF
                </button>
                <button className="btn-primary btn-sm" onClick={() => { const s = ledgerSupplier; setLedgerSupplier(null); openPayment(s); }}>
                  Make Payment
                </button>
              </>
            ) : null}
          </>
        }
      >
        <div id="supplier-ledger-print" className="p-4">
          {activeLedger.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-ink-400">No ledger transactions recorded yet for this supplier.</div>
          ) : (
            <div id="suppliers-list-table" className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Reference</th>
                    <th>Description</th>
                    <th className="text-right">Payable (+)</th>
                    <th className="text-right">Payment / Return (-)</th>
                    <th className="text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLedger.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap">{formatDate(e.entry_date)}</td>
                      <td><Badge tone={e.entry_type === "purchase" ? "warning" : "success"}>{e.entry_type.replace("_", " ")}</Badge></td>
                      <td className="font-semibold">
                        {e.entry_type === "purchase" && e.reference_id ? (
                          <button
                            type="button"
                            className="text-blue-700 hover:underline"
                            onClick={() => void openPurchaseFromLedger(e.reference_id!)}
                          >
                            {e.reference_no || "View Purchase"}
                          </button>
                        ) : (
                          e.reference_no || "-"
                        )}
                      </td>
                      <td>{e.description || "-"}</td>
                      <td className="text-right">{num(e.payable_increase) > 0 ? inr(e.payable_increase) : "-"}</td>
                      <td className="text-right text-emerald-700">{num(e.payable_reduction) > 0 ? inr(e.payable_reduction) : "-"}</td>
                      <td className="text-right font-semibold">{inr(e.running)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Make Supplier Payment"
        subtitle="Updates supplier ledger and outstanding payable without modifying inventory."
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setPayOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={submitPayment} disabled={busy}>
              {busy ? <Spinner /> : null} Record Payment
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div><label className="label">Amount *</label><input type="number" min="0.01" step="0.01" className="input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></div>
          <div><label className="label">Date *</label><input type="date" className="input" value={payForm.paidAt} onChange={(e) => setPayForm({ ...payForm, paidAt: e.target.value })} /></div>
          <div>
            <label className="label">Payment Mode</label>
            <select className="select" value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank">Bank Transfer</option>
              <option value="cheque">Cheque</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </div>
          <div><label className="label">Reference No.</label><input className="input" value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">Remarks</label><input className="input" value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} /></div>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewPurchase)}
        onClose={() => setViewPurchase(null)}
        title={`Purchase Details · ${viewPurchase?.purchase_number ?? ""}`}
        size="xl"
      >
        {viewPurchase ? (
          <div className="p-4 text-[12px]">
            <div className="mb-3 flex flex-wrap justify-between gap-2 border-b border-ink-200 pb-2">
              <div><strong>Supplier:</strong> {viewPurchase.supplier_name}</div>
              <div><strong>Date:</strong> {formatDate(viewPurchase.purchase_date)}</div>
              <div><strong>Total:</strong> {inr(viewPurchase.grand_total)} · <strong>Paid:</strong> {inr(viewPurchase.paid_amount)} · <strong>Due:</strong> {inr(viewPurchase.balance_due)}</div>
            </div>
            <div id="suppliers-list-table" className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>#</th><th>Article</th><th>Product</th><th>Colour</th><th>Size</th><th className="text-right">Qty</th><th className="text-right">Pur. Rate</th><th className="text-right">Selling Price</th><th className="text-right">Total</th></tr>
                </thead>
                <tbody>
                  {(viewPurchase.items ?? []).map((it: any, idx: number) => (
                    <tr key={it.id ?? idx}>
                      <td>{idx + 1}</td>
                      <td>{it.article_number}</td>
                      <td>{it.product_name}</td>
                      <td>{it.colour || "-"}</td>
                      <td>{it.size || "-"}</td>
                      <td className="text-right">{it.quantity}</td>
                      <td className="text-right">{inr(it.purchase_rate)}</td>
                      <td className="text-right">{inr(it.sales_rate)}</td>
                      <td className="text-right font-semibold">{inr(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
