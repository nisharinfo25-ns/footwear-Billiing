"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Banknote,
  CalendarRange,
  CircleDollarSign,
  CreditCard,
  IndianRupee,
  Plus,
  ReceiptText,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner, StatCard } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { PAYMENT_STATUS_LABELS, PAYMENT_TYPE_LABELS } from "@/lib/constants";
import { formatDate, toISODateInput } from "@/lib/dates";
import { d, inr, num } from "@/lib/money";

export type PaymentRow = {
  id: string;
  amount: string | number;
  method: string;
  reference: string | null;
  paid_at: string;
  source: string;
  notes: string | null;
  invoice_number: string | null;
  customer_name: string | null;
  created_by_name: string | null;
};

export type ExpenseRow = {
  id: string;
  expense_date: string;
  category: string;
  description: string;
  amount: string | number;
  method: string;
  reference: string | null;
  notes: string | null;
  created_by_name: string | null;
};

export type OutstandingInvoice = {
  id: string;
  invoice_number: string | null;
  invoice_date: string;
  customer_name: string;
  customer_phone: string | null;
  grand_total: string | number;
  amount_received: string | number;
  balance_due: string | number;
  payment_status: string;
  payment_type: string;
};

export type AccountCustomer = {
  id: string;
  name: string;
  phone: string | null;
  outstanding: string | number;
};

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "adjustment", label: "Adjustment" },
];

const EXPENSE_CATEGORIES = [
  "Rent",
  "Salaries",
  "Electricity",
  "Transport",
  "Packing material",
  "Office expense",
  "Maintenance",
  "Marketing",
  "Bank charges",
  "General",
];

export type SupplierPaymentRow = {
  id: string;
  amount: string | number;
  method: string;
  paid_at: string;
  reference: string | null;
  notes: string | null;
  supplier_name: string | null;
};

export function AccountsManager({
  payments,
  expenses,
  supplierPayments = [],
  outstanding,
  customers,
  from,
  to,
  stats,
}: {
  payments: PaymentRow[];
  expenses: ExpenseRow[];
  supplierPayments?: SupplierPaymentRow[];
  outstanding: OutstandingInvoice[];
  customers: AccountCustomer[];
  from: string;
  to: string;
  stats: {
    received: string;
    receipts: number;
    paidInvoices: number;
    expenses: string;
    expenseCount: number;
    outstanding: string;
    dueInvoices: number;
    issued: string;
  };
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"outstanding" | "receipts" | "expenses" | "closing" | "cashbook">("outstanding");
  const [openingCash, setOpeningCash] = useState("0");
  const [closingDate, setClosingDate] = useState(toISODateInput());
  const [query, setQuery] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = toISODateInput();

  const [payForm, setPayForm] = useState({
    invoiceId: "",
    customerId: "",
    amount: "",
    method: "cash",
    paidAt: today,
    reference: "",
    notes: "",
  });
  const [expForm, setExpForm] = useState({
    expenseDate: today,
    category: "General",
    description: "",
    amount: "",
    method: "cash",
    reference: "",
    notes: "",
  });

  const net = d(stats.received).minus(d(stats.expenses));

  const filteredOutstanding = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return outstanding;
    return outstanding.filter(
      (row) =>
        row.customer_name.toLowerCase().includes(q) ||
        (row.invoice_number ?? "").toLowerCase().includes(q) ||
        (row.customer_phone ?? "").toLowerCase().includes(q),
    );
  }, [outstanding, query]);

  const filteredPayments = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter(
      (row) =>
        (row.customer_name ?? "").toLowerCase().includes(q) ||
        (row.invoice_number ?? "").toLowerCase().includes(q) ||
        (row.reference ?? "").toLowerCase().includes(q),
    );
  }, [payments, query]);

  const filteredExpenses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return expenses;
    return expenses.filter(
      (row) =>
        row.category.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        (row.reference ?? "").toLowerCase().includes(q),
    );
  }, [expenses, query]);

  function openPayment(invoice?: OutstandingInvoice) {
    setPayForm({
      invoiceId: invoice?.id ?? "",
      customerId: "",
      amount: invoice ? num(invoice.balance_due).toFixed(2) : "",
      method: "cash",
      paidAt: today,
      reference: invoice?.invoice_number ? `Against ${invoice.invoice_number}` : "",
      notes: "",
    });
    setPayOpen(true);
  }

  function changeInvoice(invoiceId: string) {
    const invoice = outstanding.find((row) => row.id === invoiceId);
    setPayForm((form) => ({
      ...form,
      invoiceId,
      customerId: invoice ? "" : form.customerId,
      amount: invoice ? num(invoice.balance_due).toFixed(2) : form.amount,
      reference: invoice?.invoice_number ? `Against ${invoice.invoice_number}` : form.reference,
    }));
  }

  function openExpense() {
    setExpForm({
      expenseDate: today,
      category: "General",
      description: "",
      amount: "",
      method: "cash",
      reference: "",
      notes: "",
    });
    setExpOpen(true);
  }

  async function savePayment() {
    const amount = Number(payForm.amount);
    if (!(amount > 0)) {
      toast("Enter a payment amount greater than zero.", "error");
      return;
    }
    if (!payForm.invoiceId && !payForm.customerId) {
      toast("Select an invoice or a customer for this receipt.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/accounts/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: payForm.invoiceId || null,
          customerId: payForm.invoiceId ? null : payForm.customerId || null,
          amount,
          method: payForm.method,
          paidAt: payForm.paidAt,
          reference: payForm.reference,
          notes: payForm.notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not record the payment.");
      toast("Payment recorded.");
      setPayOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record the payment.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveExpense() {
    const amount = Number(expForm.amount);
    if (!(amount > 0)) {
      toast("Enter an expense amount greater than zero.", "error");
      return;
    }
    if (!expForm.description.trim()) {
      toast("Enter an expense description.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/accounts/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...expForm, amount }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the expense.");
      toast("Expense recorded.");
      setExpOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the expense.", "error");
    } finally {
      setBusy(false);
    }
  }

  const periodLabel = from || to ? `${from ? formatDate(from) : "Beginning"} to ${to ? formatDate(to) : "Today"}` : "All time";

  return (
    <div className="page-wrap">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Accounts</h1>
          <p className="page-subtitle">Receipts, expenses, customer outstanding and the net cash position.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-outline" onClick={openExpense}>
            <TrendingDown className="h-4 w-4" /> Add Expense
          </button>
          <button className="btn-primary" onClick={() => openPayment()}>
            <Plus className="h-4 w-4" /> Record Payment
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Received"
          value={inr(stats.received, 0)}
          hint={`${stats.receipts} receipt${stats.receipts === 1 ? "" : "s"} · ${periodLabel}`}
          accent="green"
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <StatCard
          label="Expenses"
          value={inr(stats.expenses, 0)}
          hint={`${stats.expenseCount} entr${stats.expenseCount === 1 ? "y" : "ies"} · ${periodLabel}`}
          accent="red"
          icon={<TrendingDown className="h-4 w-4" />}
        />
        <StatCard
          label="Net Position"
          value={inr(net, 0)}
          hint="Receipts minus expenses for the period"
          accent={net.isNegative() ? "red" : "blue"}
          icon={<Wallet className="h-4 w-4" />}
        />
        <StatCard
          label="Customer Outstanding"
          value={inr(stats.outstanding, 0)}
          hint={`${stats.dueInvoices} issued invoice${stats.dueInvoices === 1 ? "" : "s"} with a balance`}
          accent={num(stats.outstanding) > 0 ? "gold" : "green"}
          icon={<CircleDollarSign className="h-4 w-4" />}
        />
      </div>

      <form method="get" className="card mt-4 flex flex-wrap items-end gap-2 p-3">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-ink-500">
          <CalendarRange className="h-4 w-4 text-gold-600" /> Period
        </div>
        <div>
          <label className="label">From</label>
          <input type="date" name="from" defaultValue={from} className="input" />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" name="to" defaultValue={to} className="input" />
        </div>
        <button type="submit" className="btn-dark btn-sm">Apply</button>
        <Link href="/accounts" className="btn-ghost btn-sm">All time</Link>
        <div className="relative ml-auto min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input
            className="input pl-8"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter the lists below"
          />
        </div>
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
        <button className={`btn-sm rounded-md ${tab === "outstanding" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("outstanding")}>
          <ReceiptText className="h-3.5 w-3.5" /> Outstanding <span className="ml-1 text-[10.5px] opacity-70">{outstanding.length}</span>
        </button>
        <button className={`btn-sm rounded-md ${tab === "receipts" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("receipts")}>
          <Banknote className="h-3.5 w-3.5" /> Receipts <span className="ml-1 text-[10.5px] opacity-70">{payments.length}</span>
        </button>
        <button className={`btn-sm rounded-md ${tab === "expenses" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("expenses")}>
          <CreditCard className="h-3.5 w-3.5" /> Expenses <span className="ml-1 text-[10.5px] opacity-70">{expenses.length}</span>
        </button>
        <button className={`btn-sm rounded-md ${tab === "closing" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("closing")}>
          <IndianRupee className="h-3.5 w-3.5" /> Daily Closing
        </button>
        <button className={`btn-sm rounded-md ${tab === "cashbook" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("cashbook")}>
          <Wallet className="h-3.5 w-3.5" /> Cash Book
        </button>
      </div>

      {tab === "outstanding" ? (
        <section className="card mt-3">
          <div className="card-header">
            <h2 className="card-title">Unpaid &amp; partial invoices</h2>
            <Badge tone={num(stats.outstanding) > 0 ? "warning" : "success"}>{inr(stats.outstanding, 0)} due</Badge>
          </div>
          {filteredOutstanding.length === 0 ? (
            <EmptyState
              icon={<ReceiptText className="h-5 w-5" />}
              title="Nothing outstanding"
              description="Every issued invoice is fully paid, or there are no invoices yet."
              action={<Link href="/billing" className="btn-primary btn-sm">New Billing</Link>}
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th className="text-right">Invoice total</th>
                    <th className="text-right">Received</th>
                    <th className="text-right">Balance due</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOutstanding.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/invoices/${row.id}`} className="font-semibold text-gold-700 hover:underline">
                          {row.invoice_number ?? "Draft"}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap">{formatDate(row.invoice_date)}</td>
                      <td className="max-w-[230px]">
                        <div className="truncate font-medium text-ink-800">{row.customer_name}</div>
                        <div className="text-[10.5px] text-ink-400">{row.customer_phone || "No phone"}</div>
                      </td>
                      <td className="text-right">{inr(row.grand_total)}</td>
                      <td className="text-right text-ink-500">{inr(row.amount_received)}</td>
                      <td className="text-right font-bold text-red-700">{inr(row.balance_due)}</td>
                      <td>
                        <Badge tone={row.payment_status === "partial" ? "warning" : "danger"}>
                          {PAYMENT_STATUS_LABELS[row.payment_status] ?? row.payment_status}
                        </Badge>
                      </td>
                      <td className="text-right">
                        <button className="btn-outline btn-xs" onClick={() => openPayment(row)}>
                          <IndianRupee className="h-3 w-3" /> Receive
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === "closing" ? (() => {
        const dayPayments = payments.filter((p) => String(p.paid_at).slice(0, 10) === closingDate);
        const dayExpenses = expenses.filter((e) => String(e.expense_date).slice(0, 10) === closingDate);
        const daySupPays = supplierPayments.filter((s) => String(s.paid_at).slice(0, 10) === closingDate);

        const cashIn = dayPayments.filter((p) => p.method === "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const digitalIn = dayPayments.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const cashSupOut = daySupPays.filter((p) => p.method === "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const cashExpOut = dayExpenses.filter((e) => e.method === "cash").reduce((s, e) => s + Number(e.amount ?? 0), 0);
        const digitalOut =
          daySupPays.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0) +
          dayExpenses.filter((e) => e.method !== "cash").reduce((s, e) => s + Number(e.amount ?? 0), 0);
        const openVal = Number(openingCash || 0);
        const closingCash = openVal + cashIn - cashSupOut - cashExpOut;

        return (
          <section className="card mt-3">
            <div className="card-header">
              <div>
                <h2 className="card-title">Daily Cash Closing &amp; Drawer Reconciliation</h2>
                <p className="text-[11.5px] text-ink-400">
                  Physical Cash = Opening Cash + Cash Receipts - Cash Supplier Payments - Cash Expenses (UPI/Bank/Card excluded).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input type="date" className="input h-8 w-40" value={closingDate} onChange={(e) => setClosingDate(e.target.value)} />
                <input
                  type="number"
                  className="input h-8 w-36"
                  placeholder="Opening Cash ₹"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                />
              </div>
            </div>
            <div className="card-body grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-ink-200 bg-ink-50/70 p-4 space-y-2 text-[13px]">
                <div className="font-semibold text-ink-900 border-b border-ink-200 pb-1.5">Physical Cash Drawer</div>
                <div className="flex justify-between"><span>Opening Cash</span><strong>{inr(openVal)}</strong></div>
                <div className="flex justify-between text-emerald-700"><span>+ Cash Sales &amp; Collections</span><strong>{inr(cashIn)}</strong></div>
                <div className="flex justify-between text-red-700"><span>- Cash Supplier Payments</span><strong>{inr(cashSupOut)}</strong></div>
                <div className="flex justify-between text-red-700"><span>- Cash Expenses</span><strong>{inr(cashExpOut)}</strong></div>
                <div className="flex justify-between border-t border-ink-300 pt-2 text-[15px] font-bold text-ink-950">
                  <span>Expected Closing Cash</span>
                  <span>{inr(closingCash)}</span>
                </div>
              </div>
              <div className="rounded-lg border border-ink-200 bg-white p-4 space-y-2 text-[13px]">
                <div className="font-semibold text-ink-900 border-b border-ink-200 pb-1.5">UPI / Bank / Card Summary</div>
                <div className="flex justify-between text-emerald-700"><span>Digital Receipts (UPI/Bank/Card)</span><strong>{inr(digitalIn)}</strong></div>
                <div className="flex justify-between text-red-700"><span>Digital Outflows (Supplier/Expenses)</span><strong>{inr(digitalOut)}</strong></div>
                <div className="flex justify-between border-t border-ink-200 pt-2 font-bold text-ink-900">
                  <span>Net Digital Flow</span>
                  <span>{inr(digitalIn - digitalOut)}</span>
                </div>
              </div>
            </div>
          </section>
        );
      })() : null}

      {tab === "cashbook" ? (() => {
        const entries = [
          ...payments.map((p) => ({
            id: `pay-${p.id}`,
            date: String(p.paid_at).slice(0, 10),
            type: p.source === "invoice" ? "Sales Receipt" : "Credit Collection",
            party: p.customer_name || "-",
            mode: p.method,
            inAmt: Number(p.amount ?? 0),
            outAmt: 0,
            ref: p.invoice_number || p.reference || "-",
          })),
          ...supplierPayments.map((s) => ({
            id: `sup-${s.id}`,
            date: String(s.paid_at).slice(0, 10),
            type: "Supplier Payment",
            party: s.supplier_name || "-",
            mode: s.method,
            inAmt: 0,
            outAmt: Number(s.amount ?? 0),
            ref: s.reference || "-",
          })),
          ...expenses.map((e) => ({
            id: `exp-${e.id}`,
            date: String(e.expense_date).slice(0, 10),
            type: `Expense (${e.category})`,
            party: e.description,
            mode: e.method,
            inAmt: 0,
            outAmt: Number(e.amount ?? 0),
            ref: e.reference || "-",
          })),
        ].sort((a, b) => b.date.localeCompare(a.date));

        return (
          <section className="card mt-3">
            <div className="card-header">
              <h2 className="card-title">Cash &amp; Bank Book</h2>
              <span className="text-[11.5px] text-ink-400">{entries.length} entries</span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Party / Description</th>
                    <th>Mode</th>
                    <th>Reference</th>
                    <th className="text-right">In (+)</th>
                    <th className="text-right">Out (-)</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDate(row.date)}</td>
                      <td><Badge tone={row.inAmt > 0 ? "success" : "danger"}>{row.type}</Badge></td>
                      <td className="font-medium text-ink-900">{row.party}</td>
                      <td className="uppercase text-[11px]">{row.mode}</td>
                      <td className="text-[11.5px] text-ink-500">{row.ref}</td>
                      <td className="text-right font-semibold text-emerald-700">{row.inAmt > 0 ? inr(row.inAmt) : "-"}</td>
                      <td className="text-right font-semibold text-red-700">{row.outAmt > 0 ? inr(row.outAmt) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })() : null}

      {tab === "receipts" ? (
        <section className="card mt-3">
          <div className="card-header">
            <h2 className="card-title">Payment receipts</h2>
            <Badge tone="neutral">{inr(stats.received, 0)} · {periodLabel}</Badge>
          </div>
          {filteredPayments.length === 0 ? (
            <EmptyState
              icon={<Banknote className="h-5 w-5" />}
              title="No receipts in this period"
              description="Record a payment against an invoice or customer advance."
              action={<button className="btn-primary btn-sm" onClick={() => openPayment()}>Record Payment</button>}
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Invoice</th>
                    <th>Customer</th>
                    <th>Method</th>
                    <th>Reference</th>
                    <th className="text-right">Amount</th>
                    <th>Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map((row) => (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap">{formatDate(row.paid_at)}</td>
                      <td className="whitespace-nowrap font-medium text-ink-800">{row.invoice_number ?? "On account"}</td>
                      <td className="max-w-[230px] truncate">{row.customer_name ?? "-"}</td>
                      <td>
                        <Badge tone="info">{PAYMENT_TYPE_LABELS[row.method] ?? row.method}</Badge>
                      </td>
                      <td className="max-w-[220px] truncate text-[11.5px] text-ink-500">{row.reference || row.notes || "-"}</td>
                      <td className="text-right font-semibold text-emerald-700">{inr(row.amount)}</td>
                      <td className="max-w-[130px] truncate text-[11.5px] text-ink-500">{row.created_by_name ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === "closing" ? (() => {
        const dayPayments = payments.filter((p) => String(p.paid_at).slice(0, 10) === closingDate);
        const dayExpenses = expenses.filter((e) => String(e.expense_date).slice(0, 10) === closingDate);
        const daySupPays = supplierPayments.filter((s) => String(s.paid_at).slice(0, 10) === closingDate);

        const cashIn = dayPayments.filter((p) => p.method === "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const digitalIn = dayPayments.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const cashSupOut = daySupPays.filter((p) => p.method === "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const cashExpOut = dayExpenses.filter((e) => e.method === "cash").reduce((s, e) => s + Number(e.amount ?? 0), 0);
        const digitalOut =
          daySupPays.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0) +
          dayExpenses.filter((e) => e.method !== "cash").reduce((s, e) => s + Number(e.amount ?? 0), 0);
        const openVal = Number(openingCash || 0);
        const closingCash = openVal + cashIn - cashSupOut - cashExpOut;

        return (
          <section className="card mt-3">
            <div className="card-header">
              <div>
                <h2 className="card-title">Daily Cash Closing &amp; Drawer Reconciliation</h2>
                <p className="text-[11.5px] text-ink-400">
                  Physical Cash = Opening Cash + Cash Receipts - Cash Supplier Payments - Cash Expenses (UPI/Bank/Card excluded).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input type="date" className="input h-8 w-40" value={closingDate} onChange={(e) => setClosingDate(e.target.value)} />
                <input
                  type="number"
                  className="input h-8 w-36"
                  placeholder="Opening Cash ₹"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                />
              </div>
            </div>
            <div className="card-body grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-ink-200 bg-ink-50/70 p-4 space-y-2 text-[13px]">
                <div className="font-semibold text-ink-900 border-b border-ink-200 pb-1.5">Physical Cash Drawer</div>
                <div className="flex justify-between"><span>Opening Cash</span><strong>{inr(openVal)}</strong></div>
                <div className="flex justify-between text-emerald-700"><span>+ Cash Sales &amp; Collections</span><strong>{inr(cashIn)}</strong></div>
                <div className="flex justify-between text-red-700"><span>- Cash Supplier Payments</span><strong>{inr(cashSupOut)}</strong></div>
                <div className="flex justify-between text-red-700"><span>- Cash Expenses</span><strong>{inr(cashExpOut)}</strong></div>
                <div className="flex justify-between border-t border-ink-300 pt-2 text-[15px] font-bold text-ink-950">
                  <span>Expected Closing Cash</span>
                  <span>{inr(closingCash)}</span>
                </div>
              </div>
              <div className="rounded-lg border border-ink-200 bg-white p-4 space-y-2 text-[13px]">
                <div className="font-semibold text-ink-900 border-b border-ink-200 pb-1.5">UPI / Bank / Card Summary</div>
                <div className="flex justify-between text-emerald-700"><span>Digital Receipts (UPI/Bank/Card)</span><strong>{inr(digitalIn)}</strong></div>
                <div className="flex justify-between text-red-700"><span>Digital Outflows (Supplier/Expenses)</span><strong>{inr(digitalOut)}</strong></div>
                <div className="flex justify-between border-t border-ink-200 pt-2 font-bold text-ink-900">
                  <span>Net Digital Flow</span>
                  <span>{inr(digitalIn - digitalOut)}</span>
                </div>
              </div>
            </div>
          </section>
        );
      })() : null}

      {tab === "cashbook" ? (() => {
        const entries = [
          ...payments.map((p) => ({
            id: `pay-${p.id}`,
            date: String(p.paid_at).slice(0, 10),
            type: p.source === "invoice" ? "Sales Receipt" : "Credit Collection",
            party: p.customer_name || "-",
            mode: p.method,
            inAmt: Number(p.amount ?? 0),
            outAmt: 0,
            ref: p.invoice_number || p.reference || "-",
          })),
          ...supplierPayments.map((s) => ({
            id: `sup-${s.id}`,
            date: String(s.paid_at).slice(0, 10),
            type: "Supplier Payment",
            party: s.supplier_name || "-",
            mode: s.method,
            inAmt: 0,
            outAmt: Number(s.amount ?? 0),
            ref: s.reference || "-",
          })),
          ...expenses.map((e) => ({
            id: `exp-${e.id}`,
            date: String(e.expense_date).slice(0, 10),
            type: `Expense (${e.category})`,
            party: e.description,
            mode: e.method,
            inAmt: 0,
            outAmt: Number(e.amount ?? 0),
            ref: e.reference || "-",
          })),
        ].sort((a, b) => b.date.localeCompare(a.date));

        return (
          <section className="card mt-3">
            <div className="card-header">
              <h2 className="card-title">Cash &amp; Bank Book</h2>
              <span className="text-[11.5px] text-ink-400">{entries.length} entries</span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Party / Description</th>
                    <th>Mode</th>
                    <th>Reference</th>
                    <th className="text-right">In (+)</th>
                    <th className="text-right">Out (-)</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDate(row.date)}</td>
                      <td><Badge tone={row.inAmt > 0 ? "success" : "danger"}>{row.type}</Badge></td>
                      <td className="font-medium text-ink-900">{row.party}</td>
                      <td className="uppercase text-[11px]">{row.mode}</td>
                      <td className="text-[11.5px] text-ink-500">{row.ref}</td>
                      <td className="text-right font-semibold text-emerald-700">{row.inAmt > 0 ? inr(row.inAmt) : "-"}</td>
                      <td className="text-right font-semibold text-red-700">{row.outAmt > 0 ? inr(row.outAmt) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })() : null}

      {tab === "expenses" ? (
        <section className="card mt-3">
          <div className="card-header">
            <h2 className="card-title">Expenses</h2>
            <Badge tone="neutral">{inr(stats.expenses, 0)} · {periodLabel}</Badge>
          </div>
          {filteredExpenses.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="h-5 w-5" />}
              title="No expenses in this period"
              description="Record rent, salaries, transport, packing and other business expenses."
              action={<button className="btn-primary btn-sm" onClick={openExpense}>Add Expense</button>}
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Method</th>
                    <th>Reference</th>
                    <th className="text-right">Amount</th>
                    <th>Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.map((row) => (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap">{formatDate(row.expense_date)}</td>
                      <td><Badge tone="gold">{row.category}</Badge></td>
                      <td className="max-w-[280px]">
                        <div className="truncate font-medium text-ink-800">{row.description}</div>
                        {row.notes ? <div className="truncate text-[10.5px] text-ink-400">{row.notes}</div> : null}
                      </td>
                      <td className="text-[11.5px]">{PAYMENT_TYPE_LABELS[row.method] ?? row.method}</td>
                      <td className="max-w-[180px] truncate text-[11.5px] text-ink-500">{row.reference || "-"}</td>
                      <td className="text-right font-semibold text-red-700">{inr(row.amount)}</td>
                      <td className="max-w-[130px] truncate text-[11.5px] text-ink-500">{row.created_by_name ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === "closing" ? (() => {
        const dayPayments = payments.filter((p) => String(p.paid_at).slice(0, 10) === closingDate);
        const dayExpenses = expenses.filter((e) => String(e.expense_date).slice(0, 10) === closingDate);
        const daySupPays = supplierPayments.filter((s) => String(s.paid_at).slice(0, 10) === closingDate);

        const cashIn = dayPayments.filter((p) => p.method === "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const digitalIn = dayPayments.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const cashSupOut = daySupPays.filter((p) => p.method === "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0);
        const cashExpOut = dayExpenses.filter((e) => e.method === "cash").reduce((s, e) => s + Number(e.amount ?? 0), 0);
        const digitalOut =
          daySupPays.filter((p) => p.method !== "cash").reduce((s, p) => s + Number(p.amount ?? 0), 0) +
          dayExpenses.filter((e) => e.method !== "cash").reduce((s, e) => s + Number(e.amount ?? 0), 0);
        const openVal = Number(openingCash || 0);
        const closingCash = openVal + cashIn - cashSupOut - cashExpOut;

        return (
          <section className="card mt-3">
            <div className="card-header">
              <div>
                <h2 className="card-title">Daily Cash Closing &amp; Drawer Reconciliation</h2>
                <p className="text-[11.5px] text-ink-400">
                  Physical Cash = Opening Cash + Cash Receipts - Cash Supplier Payments - Cash Expenses (UPI/Bank/Card excluded).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input type="date" className="input h-8 w-40" value={closingDate} onChange={(e) => setClosingDate(e.target.value)} />
                <input
                  type="number"
                  className="input h-8 w-36"
                  placeholder="Opening Cash ₹"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                />
              </div>
            </div>
            <div className="card-body grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-ink-200 bg-ink-50/70 p-4 space-y-2 text-[13px]">
                <div className="font-semibold text-ink-900 border-b border-ink-200 pb-1.5">Physical Cash Drawer</div>
                <div className="flex justify-between"><span>Opening Cash</span><strong>{inr(openVal)}</strong></div>
                <div className="flex justify-between text-emerald-700"><span>+ Cash Sales &amp; Collections</span><strong>{inr(cashIn)}</strong></div>
                <div className="flex justify-between text-red-700"><span>- Cash Supplier Payments</span><strong>{inr(cashSupOut)}</strong></div>
                <div className="flex justify-between text-red-700"><span>- Cash Expenses</span><strong>{inr(cashExpOut)}</strong></div>
                <div className="flex justify-between border-t border-ink-300 pt-2 text-[15px] font-bold text-ink-950">
                  <span>Expected Closing Cash</span>
                  <span>{inr(closingCash)}</span>
                </div>
              </div>
              <div className="rounded-lg border border-ink-200 bg-white p-4 space-y-2 text-[13px]">
                <div className="font-semibold text-ink-900 border-b border-ink-200 pb-1.5">UPI / Bank / Card Summary</div>
                <div className="flex justify-between text-emerald-700"><span>Digital Receipts (UPI/Bank/Card)</span><strong>{inr(digitalIn)}</strong></div>
                <div className="flex justify-between text-red-700"><span>Digital Outflows (Supplier/Expenses)</span><strong>{inr(digitalOut)}</strong></div>
                <div className="flex justify-between border-t border-ink-200 pt-2 font-bold text-ink-900">
                  <span>Net Digital Flow</span>
                  <span>{inr(digitalIn - digitalOut)}</span>
                </div>
              </div>
            </div>
          </section>
        );
      })() : null}

      {tab === "cashbook" ? (() => {
        const entries = [
          ...payments.map((p) => ({
            id: `pay-${p.id}`,
            date: String(p.paid_at).slice(0, 10),
            type: p.source === "invoice" ? "Sales Receipt" : "Credit Collection",
            party: p.customer_name || "-",
            mode: p.method,
            inAmt: Number(p.amount ?? 0),
            outAmt: 0,
            ref: p.invoice_number || p.reference || "-",
          })),
          ...supplierPayments.map((s) => ({
            id: `sup-${s.id}`,
            date: String(s.paid_at).slice(0, 10),
            type: "Supplier Payment",
            party: s.supplier_name || "-",
            mode: s.method,
            inAmt: 0,
            outAmt: Number(s.amount ?? 0),
            ref: s.reference || "-",
          })),
          ...expenses.map((e) => ({
            id: `exp-${e.id}`,
            date: String(e.expense_date).slice(0, 10),
            type: `Expense (${e.category})`,
            party: e.description,
            mode: e.method,
            inAmt: 0,
            outAmt: Number(e.amount ?? 0),
            ref: e.reference || "-",
          })),
        ].sort((a, b) => b.date.localeCompare(a.date));

        return (
          <section className="card mt-3">
            <div className="card-header">
              <h2 className="card-title">Cash &amp; Bank Book</h2>
              <span className="text-[11.5px] text-ink-400">{entries.length} entries</span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Party / Description</th>
                    <th>Mode</th>
                    <th>Reference</th>
                    <th className="text-right">In (+)</th>
                    <th className="text-right">Out (-)</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDate(row.date)}</td>
                      <td><Badge tone={row.inAmt > 0 ? "success" : "danger"}>{row.type}</Badge></td>
                      <td className="font-medium text-ink-900">{row.party}</td>
                      <td className="uppercase text-[11px]">{row.mode}</td>
                      <td className="text-[11.5px] text-ink-500">{row.ref}</td>
                      <td className="text-right font-semibold text-emerald-700">{row.inAmt > 0 ? inr(row.inAmt) : "-"}</td>
                      <td className="text-right font-semibold text-red-700">{row.outAmt > 0 ? inr(row.outAmt) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })() : null}

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record payment"
        subtitle="Receipts update the invoice balance and payment status immediately."
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setPayOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={savePayment} disabled={busy}>
              {busy ? <Spinner /> : <Banknote className="h-3.5 w-3.5" />} Save receipt
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">Against invoice</label>
            <select className="select" value={payForm.invoiceId} onChange={(event) => changeInvoice(event.target.value)}>
              <option value="">On account / customer advance</option>
              {outstanding.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.invoice_number} · {row.customer_name} · due {inr(row.balance_due)}
                </option>
              ))}
            </select>
          </div>

          {!payForm.invoiceId ? (
            <div className="sm:col-span-2">
              <label className="label">Customer *</label>
              <select
                className="select"
                value={payForm.customerId}
                onChange={(event) => setPayForm({ ...payForm, customerId: event.target.value })}
              >
                <option value="">Select a customer</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}{num(customer.outstanding) > 0 ? ` · due ${inr(customer.outstanding, 0)}` : ""}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10.5px] text-ink-400">On-account receipts are recorded against the customer without changing an invoice.</p>
            </div>
          ) : null}

          <div>
            <label className="label">Amount *</label>
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              value={payForm.amount}
              onChange={(event) => setPayForm({ ...payForm, amount: event.target.value })}
            />
          </div>
          <div>
            <label className="label">Payment date *</label>
            <input
              type="date"
              className="input"
              value={payForm.paidAt}
              onChange={(event) => setPayForm({ ...payForm, paidAt: event.target.value })}
            />
          </div>
          <div>
            <label className="label">Method</label>
            <select className="select" value={payForm.method} onChange={(event) => setPayForm({ ...payForm, method: event.target.value })}>
              {METHODS.map((method) => (
                <option key={method.value} value={method.value}>{method.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Reference</label>
            <input
              className="input"
              value={payForm.reference}
              onChange={(event) => setPayForm({ ...payForm, reference: event.target.value })}
              placeholder="UPI ref, cheque no., etc."
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Notes</label>
            <input
              className="input"
              value={payForm.notes}
              onChange={(event) => setPayForm({ ...payForm, notes: event.target.value })}
              placeholder="Optional internal note"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={expOpen}
        onClose={() => setExpOpen(false)}
        title="Add expense"
        subtitle="Record a business expense for the selected date."
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setExpOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveExpense} disabled={busy}>
              {busy ? <Spinner /> : <Plus className="h-3.5 w-3.5" />} Save expense
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div>
            <label className="label">Date *</label>
            <input
              type="date"
              className="input"
              value={expForm.expenseDate}
              onChange={(event) => setExpForm({ ...expForm, expenseDate: event.target.value })}
            />
          </div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={expForm.category} onChange={(event) => setExpForm({ ...expForm, category: event.target.value })}>
              {EXPENSE_CATEGORIES.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Description *</label>
            <input
              className="input"
              value={expForm.description}
              onChange={(event) => setExpForm({ ...expForm, description: event.target.value })}
              placeholder="e.g. Shop rent for December"
            />
          </div>
          <div>
            <label className="label">Amount *</label>
            <input
              type="number"
              step="0.01"
              min="0"
              className="input"
              value={expForm.amount}
              onChange={(event) => setExpForm({ ...expForm, amount: event.target.value })}
            />
          </div>
          <div>
            <label className="label">Paid by</label>
            <select className="select" value={expForm.method} onChange={(event) => setExpForm({ ...expForm, method: event.target.value })}>
              {METHODS.map((method) => (
                <option key={method.value} value={method.value}>{method.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Reference</label>
            <input
              className="input"
              value={expForm.reference}
              onChange={(event) => setExpForm({ ...expForm, reference: event.target.value })}
              placeholder="Bill no., UPI ref, etc."
            />
          </div>
          <div>
            <label className="label">Notes</label>
            <input
              className="input"
              value={expForm.notes}
              onChange={(event) => setExpForm({ ...expForm, notes: event.target.value })}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
