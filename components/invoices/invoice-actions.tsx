"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Ban, CreditCard, FilePlus2, Wallet } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { PAYMENT_METHODS } from "@/lib/constants";
import { todayIST } from "@/lib/dates";
import { plainINR } from "@/lib/money";

type InvoiceLike = {
  id: string;
  invoice_number: string | null;
  status: string;
  grand_total: string | number;
  balance_due: string | number;
  payment_type: string;
  customer_name: string;
  customer_gstin?: string | null;
  shipping_address?: string | null;
  billing_address?: string | null;
  place_of_supply?: string | null;
  transport?: Record<string, any> | null;
};

export function InvoiceActions({
  invoice,
  isAdmin,
}: {
  invoice: InvoiceLike;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [payOpen, setPayOpen] = useState(false);

  const due = Number(invoice.balance_due ?? 0);
  const cancelled = invoice.status === "cancelled";
  const draft = invoice.status === "draft";

  const [pay, setPay] = useState({
    amount: due > 0 ? due.toFixed(2) : "",
    method: "cash",
    reference: "",
    paidAt: todayIST(),
    notes: "",
  });

  async function cancelInvoice() {
    if (cancelReason.trim().length < 3) {
      toast("Enter a cancellation reason of at least 3 characters.", "error");
      return;
    }
    setBusy("cancel");
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not cancel the invoice.");
      toast("Invoice cancelled and stock restored.");
      setCancelOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not cancel the invoice.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function recordPayment() {
    setBusy("pay");
    try {
      const res = await fetch("/api/accounts/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: invoice.id,
          amount: Number(pay.amount),
          method: pay.method,
          reference: pay.reference,
          paidAt: pay.paidAt,
          notes: pay.notes,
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
      setBusy(null);
    }
  }

  const statusMessage = useMemo(() => {
    if (cancelled) return "This invoice is cancelled. Stock was returned to inventory where applicable.";
    if (draft) return "This is a Quotation / Draft. Convert it to a sale from Billing to allocate an invoice number and deduct stock.";
    return null;
  }, [cancelled, draft]);

  return (
    <>
      {!cancelled ? (
        <>
          {due > 0 && !draft ? (
            <button type="button" className="btn-outline btn-sm" onClick={() => setPayOpen(true)}>
              <Wallet className="h-3.5 w-3.5" /> Record Payment
            </button>
          ) : null}
          {draft ? (
            <Link href={`/billing?draft=${invoice.id}`} className="btn-primary btn-sm">
              <FilePlus2 className="h-3.5 w-3.5" /> Continue Quotation / Draft
            </Link>
          ) : null}
          {isAdmin && invoice.status === "issued" ? (
            <button type="button" className="btn-outline btn-sm text-red-700" onClick={() => setCancelOpen(true)}>
              <Ban className="h-3.5 w-3.5" /> Cancel Invoice
            </button>
          ) : null}
        </>
      ) : null}

      {statusMessage ? (
        <div className="basis-full rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900">
          {statusMessage}
        </div>
      ) : null}

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Record payment"
        subtitle={`${invoice.customer_name} · ${invoice.invoice_number ?? "Draft"}`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setPayOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary btn-sm" onClick={recordPayment} disabled={busy === "pay"}>
              {busy === "pay" ? <Spinner /> : <CreditCard className="h-3.5 w-3.5" />} Save payment
            </button>
          </>
        }
      >
        <div className="space-y-3 p-4">
          <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[12px] text-ink-600">
            Outstanding balance: <strong className="text-ink-900">₹{plainINR(invoice.balance_due)}</strong>
          </div>
          <div>
            <label className="label">Amount received *</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={due || undefined}
              className="input"
              value={pay.amount}
              onChange={(e) => setPay({ ...pay, amount: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Payment date *</label>
            <input
              type="date"
              className="input"
              value={pay.paidAt}
              onChange={(e) => setPay({ ...pay, paidAt: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Method *</label>
            <select className="select" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
              {PAYMENT_METHODS.filter((m) => m.value !== "credit").map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
              <option value="adjustment">Adjustment</option>
            </select>
          </div>
          <div>
            <label className="label">Reference</label>
            <input
              className="input"
              value={pay.reference}
              onChange={(e) => setPay({ ...pay, reference: e.target.value })}
              placeholder="UTR, cheque or receipt number"
            />
          </div>
          <div>
            <label className="label">Notes</label>
            <input className="input" value={pay.notes} onChange={(e) => setPay({ ...pay, notes: e.target.value })} />
          </div>
        </div>
      </Modal>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel invoice"
        subtitle="The invoice number is retained, stock is restored and the document is watermarked as cancelled."
        size="sm"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setCancelOpen(false)}>
              Keep invoice
            </button>
            <button type="button" className="btn-danger btn-sm" onClick={cancelInvoice} disabled={busy === "cancel"}>
              {busy === "cancel" ? <Spinner /> : <Ban className="h-3.5 w-3.5" />} Cancel invoice
            </button>
          </>
        }
      >
        <div className="space-y-3 p-4">
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-800">
            Cancelling reverses the sale stock movements for this invoice. This action is audited.
          </div>
          <div>
            <label className="label">Cancellation reason *</label>
            <textarea
              className="textarea"
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Customer returned the goods / billing correction"
            />
          </div>
        </div>
      </Modal>
    </>
  );
}
