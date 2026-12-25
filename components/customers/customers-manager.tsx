"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BookOpen, Pencil, Plus, Power, Search, UserPlus, Users } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { INDIAN_STATES } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";

export type CustomerLedgerItem = {
  id: string;
  customer_id: string;
  date: string;
  type: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
};

export type CustomerRow = {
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
  opening_balance: string | number;
  credit_limit: string | number | null;
  notes: string | null;
  active: boolean;
  outstanding: string | number;
  invoice_count: number;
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
  pinCode: string;
  openingBalance: string;
  creditLimit: string;
  notes: string;
  active: boolean;
};

function toForm(row: CustomerRow | null): CustomerForm {
  return {
    id: row?.id ?? null,
    name: row?.name ?? "",
    gstin: row?.gstin ?? "",
    phone: row?.phone ?? "",
    email: row?.email ?? "",
    billingAddress: row?.billing_address ?? "",
    shippingAddress: row?.shipping_address ?? "",
    state: row?.state ?? "Tamil Nadu",
    stateCode: row?.state_code ?? "33",
    pinCode: row?.pin_code ?? "",
    openingBalance: String(row?.opening_balance ?? 0),
    creditLimit: row?.credit_limit === null || row?.credit_limit === undefined ? "" : String(row.credit_limit),
    notes: row?.notes ?? "",
    active: row?.active ?? true,
  };
}

export function CustomersManager({
  customers,
  ledgerEntries = [],
}: {
  customers: CustomerRow[];
  ledgerEntries?: CustomerLedgerItem[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [open, setOpen] = useState(false);
  const [ledgerCustomer, setLedgerCustomer] = useState<CustomerRow | null>(null);
  const [form, setForm] = useState<CustomerForm>(() => toForm(null));
  const [busy, setBusy] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash", paidAt: new Date().toISOString().slice(0, 10), notes: "" });

  async function submitInlinePayment() {
    if (!ledgerCustomer) return;
    const amt = Number(payForm.amount);
    if (!(amt > 0)) {
      toast("Enter payment amount greater than zero.", "error");
      return;
    }
    setBusy("pay");
    try {
      const res = await fetch("/api/accounts/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: ledgerCustomer.id,
          amount: amt,
          method: payForm.method,
          paidAt: payForm.paidAt,
          notes: payForm.notes || `Payment from ${ledgerCustomer.name}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record payment.");
      toast("Payment recorded & Cash/Bank updated.");
      setPayOpen(false);
      setPayForm({ amount: "", method: "cash", paidAt: new Date().toISOString().slice(0, 10), notes: "" });
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record payment.", "error");
    } finally {
      setBusy(null);
    }
  }

  const activeLedger = useMemo(() => {
    if (!ledgerCustomer) return [];
    let running = num(ledgerCustomer.opening_balance ?? 0);
    const rows: Array<CustomerLedgerItem & { running: number }> = [];
    if (running !== 0) {
      rows.push({
        id: "opening",
        customer_id: ledgerCustomer.id,
        date: "",
        type: "Opening",
        reference: "OPENING",
        description: "Opening Balance",
        debit: running > 0 ? running : 0,
        credit: running < 0 ? Math.abs(running) : 0,
        running,
      });
    }
    for (const e of ledgerEntries) {
      if (e.customer_id !== ledgerCustomer.id) continue;
      running += e.debit - e.credit;
      rows.push({ ...e, running });
    }
    return rows.reverse();
  }, [ledgerCustomer, ledgerEntries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((row) => {
      if (status === "active" && !row.active) return false;
      if (status === "inactive" && row.active) return false;
      if (status === "due" && num(row.outstanding) <= 0) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        (row.phone ?? "").toLowerCase().includes(q) ||
        (row.gstin ?? "").toLowerCase().includes(q) ||
        (row.email ?? "").toLowerCase().includes(q) ||
        (row.billing_address ?? "").toLowerCase().includes(q)
      );
    });
  }, [customers, query, status]);

  const totals = useMemo(() => {
    const outstanding = customers.reduce((sum, row) => sum + num(row.outstanding), 0);
    const credit = customers.reduce((sum, row) => sum + num(row.credit_limit), 0);
    return { outstanding, credit, withDue: customers.filter((row) => num(row.outstanding) > 0).length };
  }, [customers]);

  function openNew() {
    setForm(toForm(null));
    setOpen(true);
  }

  async function save() {
    if (!form.name.trim()) {
      toast("Customer name is required.", "error");
      return;
    }
    setBusy("save");
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: form.id,
          name: form.name,
          gstin: form.gstin,
          phone: form.phone,
          email: form.email,
          billingAddress: form.billingAddress,
          shippingAddress: form.shippingAddress,
          state: form.state,
          stateCode: form.stateCode,
          pinCode: form.pinCode,
          openingBalance: Number(form.openingBalance) || 0,
          creditLimit: form.creditLimit === "" ? null : Number(form.creditLimit),
          notes: form.notes,
          active: form.active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the customer.");
      toast(form.id ? "Customer updated." : "Customer created.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the customer.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function toggle(row: CustomerRow) {
    setBusy(row.id);
    try {
      const res = await fetch(`/api/customers/${row.id}/active`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !row.active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not update the customer.");
      toast(row.active ? "Customer deactivated." : "Customer activated.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update the customer.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page-wrap">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Customers</h1>
          <p className="page-subtitle">Wholesale buyers, GSTINs, credit limits and outstanding balances.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => void downloadPdf("customers-list-table", `customers-${new Date().toISOString().slice(0, 10)}.pdf`)}
          >
            PDF
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={async () => {
              const XLSX = await import("xlsx");
              const ws = XLSX.utils.json_to_sheet(
                filtered.map((c) => ({
                  Name: c.name,
                  Phone: c.phone || "-",
                  State: c.state || "-",
                  "Opening Balance": Number(c.opening_balance ?? 0),
                  "Total Bills": Number(c.invoice_count ?? 0),
                  "Outstanding Balance": Number(c.outstanding ?? 0),
                })),
              );
              const wb = XLSX.utils.book_new();
              XLSX.utils.book_append_sheet(wb, ws, "Customers");
              XLSX.writeFile(wb, `customers-${new Date().toISOString().slice(0, 10)}.xlsx`);
            }}
          >
            Excel
          </button>
          <button type="button" className="btn-outline btn-sm" onClick={() => window.print()}>
            Print
          </button>
          <Link href="/billing" className="btn-outline btn-sm"><UserPlus className="h-3.5 w-3.5" /> Bill a customer</Link>
          <button className="btn-primary btn-sm" onClick={openNew}><Plus className="h-3.5 w-3.5" /> New Customer</button>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="stat-card"><div className="stat-label">Customers</div><div className="stat-value">{customers.length}</div><div className="mt-1 text-[11px] text-ink-400">{customers.filter((row) => row.active).length} active</div></div>
        <div className="stat-card"><div className="stat-label">With Outstanding</div><div className="stat-value text-red-700">{totals.withDue}</div><div className="mt-1 text-[11px] text-ink-400">Balance due on issued invoices</div></div>
        <div className="stat-card"><div className="stat-label">Total Receivable</div><div className="stat-value">{inr(totals.outstanding, 0)}</div><div className="mt-1 text-[11px] text-ink-400">Across all customers</div></div>
        <div className="stat-card"><div className="stat-label">Credit Limits</div><div className="stat-value">{inr(totals.credit, 0)}</div><div className="mt-1 text-[11px] text-ink-400">Sum of configured limits</div></div>
      </div>

      <div className="card mb-3 p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input className="input pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, GSTIN, email or address" />
          </div>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="due">With outstanding</option>
            <option value="all">All customers</option>
          </select>
        </div>
      </div>

      <section className="card">
        {filtered.length === 0 ? (
          <EmptyState icon={<Users className="h-5 w-5" />} title="No customers found" description="Add a wholesale customer to start billing with GST details and credit tracking." action={<button className="btn-primary btn-sm" onClick={openNew}><Plus className="h-3.5 w-3.5" /> New Customer</button>} />
        ) : (
          <div id="customers-list-table" className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th>State</th>
                  <th className="text-center">Invoices</th>
                  <th className="text-right">Outstanding</th>
                  <th className="text-right">Credit limit</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} className="cursor-pointer hover:bg-ink-50/70" onClick={() => setLedgerCustomer(row)}>
                    <td className="max-w-[260px]">
                      <div className="font-semibold text-ink-900">{row.name}</div>
                      <div className="truncate text-[10.5px] text-ink-400">{row.gstin || "Unregistered"}{row.billing_address ? ` · ${row.billing_address}` : ""}</div>
                    </td>
                    <td className="text-[12px]">
                      <div>{row.phone || "-"}</div>
                      <div className="truncate text-[10.5px] text-ink-400">{row.email || ""}</div>
                    </td>
                    <td className="whitespace-nowrap">{row.state || "-"}{row.state_code ? ` (${row.state_code})` : ""}</td>
                    <td className="text-center">{row.invoice_count}</td>
                    <td className={`text-right font-semibold ${num(row.outstanding) > 0 ? "text-red-700" : "text-emerald-700"}`}>{inr(row.outstanding)}</td>
                    <td className="text-right">{row.credit_limit === null ? "-" : inr(row.credit_limit, 0)}</td>
                    <td><Badge tone={row.active ? "success" : "neutral"}>{row.active ? "Active" : "Inactive"}</Badge></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        <Link href={`/billing?customerId=${row.id}`} className="btn-primary btn-xs">
                          Bill
                        </Link>
                        <button className="btn-outline btn-xs" onClick={() => setLedgerCustomer(row)} title="View Account">
                          <BookOpen className="h-3 w-3" /> Account
                        </button>
                        <button className="btn-ghost btn-xs" onClick={() => { setForm(toForm(row)); setOpen(true); }} title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                        <button className="btn-ghost btn-xs" onClick={() => toggle(row)} disabled={busy === row.id} title={row.active ? "Deactivate" : "Activate"}>
                          {busy === row.id ? <Spinner /> : <Power className={`h-3.5 w-3.5 ${row.active ? "text-red-500" : "text-emerald-600"}`} />}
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
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Edit customer" : "New customer"}
        subtitle="GSTIN is optional for unregistered buyers; state drives CGST/SGST vs IGST."
        size="lg"
        footer={<><button className="btn-outline btn-sm" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary btn-sm" onClick={save} disabled={busy === "save"}>{busy === "save" ? <Spinner /> : null} Save customer</button></>}
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2"><label className="label">Customer / firm name *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label className="label">GSTIN</label><input className="input uppercase" maxLength={15} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="Unregistered if blank" /></div>
          <div><label className="label">Phone</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div><label className="label">Email</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div><label className="label">State</label><select className="select" value={form.stateCode} onChange={(e) => { const state = INDIAN_STATES.find((s) => s.code === e.target.value); setForm({ ...form, stateCode: e.target.value, state: state?.name ?? "" }); }}>{INDIAN_STATES.map((state) => <option key={state.code} value={state.code}>{state.name} ({state.code})</option>)}</select></div>
          <div className="sm:col-span-2"><label className="label">Billing address</label><textarea className="textarea min-h-[64px]" rows={2} value={form.billingAddress} onChange={(e) => setForm({ ...form, billingAddress: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">Shipping address</label><textarea className="textarea min-h-[64px]" rows={2} value={form.shippingAddress} onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })} placeholder="Defaults to billing address if blank" /></div>
          <div><label className="label">PIN code</label><input className="input" maxLength={6} value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value.replace(/\D/g, "") })} /></div>
          <div><label className="label">Opening balance</label><input type="number" step="0.01" className="input" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></div>
          <div><label className="label">Credit limit</label><input type="number" min="0" step="0.01" className="input" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} placeholder="Optional" /></div>
          <div className="sm:col-span-2 lg:col-span-3"><label className="label">Notes</label><textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-[13px] font-medium text-ink-700"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active customer</label>
        </div>
      </Modal>

      <Modal
        open={Boolean(ledgerCustomer)}
        onClose={() => setLedgerCustomer(null)}
        title={`Customer Ledger · ${ledgerCustomer?.name ?? ""}`}
        subtitle={`Outstanding Balance: ${inr(ledgerCustomer?.outstanding ?? 0)}`}
        size="xl"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setLedgerCustomer(null)}>Close</button>
            {ledgerCustomer ? (
              <>
                <button
                  className="btn-outline btn-sm"
                  onClick={async () => {
                    const XLSX = await import("xlsx");
                    const ws = XLSX.utils.json_to_sheet(
                      activeLedger.map((e) => ({
                        Date: formatDate(e.date),
                        Type: e.type,
                        Reference: e.reference || "-",
                        Description: e.description || "-",
                        Debit: num(e.debit),
                        Credit: num(e.credit),
                        Balance: e.running,
                      })),
                    );
                    const wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, ws, "Customer Ledger");
                    XLSX.writeFile(wb, `customer-ledger-${ledgerCustomer.name.replace(/\s+/g, "-")}.xlsx`);
                  }}
                >
                  Excel
                </button>
                <button
                  className="btn-outline btn-sm"
                  onClick={() =>
                    void downloadPdf(
                      "customer-ledger-print",
                      `customer-ledger-${ledgerCustomer.name.replace(/\s+/g, "-")}.pdf`,
                    )
                  }
                >
                  PDF
                </button>
              </>
            ) : null}
            {ledgerCustomer ? (
              <>
                <Link href={`/billing?customerId=${ledgerCustomer.id}`} className="btn-dark btn-sm">
                  Bill
                </Link>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => {
                    setPayForm((p) => ({
                      ...p,
                      amount: num(ledgerCustomer.outstanding) > 0 ? String(num(ledgerCustomer.outstanding)) : "",
                    }));
                    setPayOpen(true);
                  }}
                >
                  Receive Payment
                </button>
              </>
            ) : null}
          </>
        }
      >
        <div id="customer-ledger-print" className="p-4">
          {activeLedger.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-ink-400">No ledger transactions recorded yet for this customer.</div>
          ) : (
            <div id="customers-list-table" className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Invoice / Ref No</th>
                    <th>Description</th>
                    <th className="text-right">Debit</th>
                    <th className="text-right">Credit</th>
                    <th className="text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLedger.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap">{e.date ? formatDate(e.date) : "-"}</td>
                      <td><Badge tone={e.debit > 0 ? "warning" : "success"}>{e.type}</Badge></td>
                      <td className="font-semibold">{e.reference}</td>
                      <td>{e.description}</td>
                      <td className="text-right">{e.debit > 0 ? inr(e.debit) : "-"}</td>
                      <td className="text-right text-emerald-700">{e.credit > 0 ? inr(e.credit) : "-"}</td>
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
        title={`Receive Payment · ${ledgerCustomer?.name ?? ""}`}
        subtitle="Updates customer ledger and Cash & Bank immediately."
        size="sm"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setPayOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary btn-sm" onClick={() => void submitInlinePayment()} disabled={busy === "pay"}>
              {busy === "pay" ? <Spinner /> : null} Save Payment
            </button>
          </>
        }
      >
        <div className="space-y-3 p-4">
          <div>
            <label className="label">Amount Received (₹) *</label>
            <input type="number" min="0.01" step="0.01" className="input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
          </div>
          <div>
            <label className="label">Payment Mode</label>
            <select className="select" value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank">Bank Transfer</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div>
            <label className="label">Date</label>
            <input type="date" className="input" value={payForm.paidAt} onChange={(e) => setPayForm({ ...payForm, paidAt: e.target.value })} />
          </div>
          <div>
            <label className="label">Remarks</label>
            <input className="input" value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
