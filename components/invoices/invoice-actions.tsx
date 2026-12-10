"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Ban,
  CreditCard,
  FilePlus2,
  ReceiptIndianRupee,
  Truck,
  Wallet,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { PAYMENT_METHODS, TRANSPORT_MODES } from "@/lib/constants";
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

type EwayForm = {
  transportMode: string;
  transporterName: string;
  transporterId: string;
  transporterGstin: string;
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

export function InvoiceActions({
  invoice,
  isAdmin,
  defaultCity,
  defaultPin,
  hasEway,
  ewayId,
}: {
  invoice: InvoiceLike;
  isAdmin: boolean;
  defaultCity?: string | null;
  defaultPin?: string | null;
  hasEway: boolean;
  ewayId?: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [ewayOpen, setEwayOpen] = useState(false);

  const due = Number(invoice.balance_due ?? 0);
  const cancelled = invoice.status === "cancelled";
  const draft = invoice.status === "draft";

  const transport = (invoice.transport ?? {}) as Record<string, any>;
  const [pay, setPay] = useState({
    amount: due > 0 ? due.toFixed(2) : "",
    method: "cash",
    reference: "",
    paidAt: todayIST(),
    notes: "",
  });
  const [eway, setEway] = useState<EwayForm>({
    transportMode: transport.transport_mode || "Road",
    transporterName: transport.transporter_name || "",
    transporterId: transport.transporter_code || "",
    transporterGstin: transport.transporter_gstin || "",
    vehicleNumber: transport.vehicle_number || "",
    vehicleType: transport.vehicle_type || "",
    distanceKm: transport.distance_km ? String(transport.distance_km) : "",
    lrNumber: transport.lr_number || "",
    transportDocumentNo: transport.transport_document_no || "",
    transportDocumentDate: transport.transport_document_date || "",
    dispatchLocation: transport.dispatch_location || defaultCity || "",
    deliveryLocation: transport.delivery_location || invoice.shipping_address || "",
    originPinCode: transport.origin_pin_code || defaultPin || "",
    destinationPinCode: transport.destination_pin_code || "",
  });

  const canGenerateEway = invoice.status === "issued" && !hasEway && !cancelled;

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

  async function generateEway() {
    setBusy("eway");
    try {
      const res = await fetch("/api/eway", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: invoice.id,
          transportMode: eway.transportMode,
          transporterName: eway.transporterName,
          transporterId: eway.transporterId,
          transporterGstin: eway.transporterGstin,
          vehicleNumber: eway.vehicleNumber,
          vehicleType: eway.vehicleType,
          distanceKm: Number(eway.distanceKm || 0),
          lrNumber: eway.lrNumber,
          transportDocumentNo: eway.transportDocumentNo,
          transportDocumentDate: eway.transportDocumentDate,
          dispatchLocation: eway.dispatchLocation,
          deliveryLocation: eway.deliveryLocation,
          originPinCode: eway.originPinCode,
          destinationPinCode: eway.destinationPinCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not generate the demo E-Way Bill.");
      toast(data.existing ? "Using the existing demo E-Way Bill." : "Demo E-Way Bill generated.");
      setEwayOpen(false);
      if (data.id) router.push(`/eway/${data.id}`);
      else router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not generate the demo E-Way Bill.", "error");
    } finally {
      setBusy(null);
    }
  }

  const statusMessage = useMemo(() => {
    if (cancelled) return "This invoice is cancelled. Stock was returned to inventory where applicable.";
    if (draft) return "This is a draft. Issue it from billing to allocate an invoice number and deduct stock.";
    return null;
  }, [cancelled, draft]);

  return (
    <>
      {!cancelled ? (
        <>
          {due > 0 ? (
            <button type="button" className="btn-outline btn-sm" onClick={() => setPayOpen(true)}>
              <Wallet className="h-3.5 w-3.5" /> Record Payment
            </button>
          ) : null}
          {hasEway && ewayId ? (
            <Link href={`/eway/${ewayId}`} className="btn-outline btn-sm">
              <Truck className="h-3.5 w-3.5" /> View Demo E-Way
            </Link>
          ) : canGenerateEway ? (
            <button type="button" className="btn-outline btn-sm" onClick={() => setEwayOpen(true)}>
              <Truck className="h-3.5 w-3.5" /> Demo E-Way Bill
            </button>
          ) : null}
          {draft ? (
            <Link href={`/billing?draft=${invoice.id}`} className="btn-primary btn-sm">
              <FilePlus2 className="h-3.5 w-3.5" /> Continue Draft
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

      <Modal
        open={ewayOpen}
        onClose={() => setEwayOpen(false)}
        title="Generate demo E-Way Bill"
        subtitle="Demonstration only. No government or GSP API is contacted and the result is not valid for transport."
        size="lg"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setEwayOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary btn-sm" onClick={generateEway} disabled={busy === "eway"}>
              {busy === "eway" ? <Spinner /> : <Truck className="h-3.5 w-3.5" />} Generate demo
            </button>
          </>
        }
      >
        <div className="space-y-3 p-4">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900">
            The demo reference has no official validity. Do not use it for the actual movement of goods.
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Transport mode">
              <select
                className="select"
                value={eway.transportMode}
                onChange={(e) => setEway({ ...eway, transportMode: e.target.value })}
              >
                {TRANSPORT_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Transporter name *">
              <input
                className="input"
                value={eway.transporterName}
                onChange={(e) => setEway({ ...eway, transporterName: e.target.value })}
              />
            </Field>
            <Field label="Transporter GSTIN">
              <input
                className="input uppercase"
                maxLength={15}
                value={eway.transporterGstin}
                onChange={(e) => setEway({ ...eway, transporterGstin: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label="Vehicle number *">
              <input
                className="input uppercase"
                value={eway.vehicleNumber}
                onChange={(e) => setEway({ ...eway, vehicleNumber: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label="Vehicle type">
              <input
                className="input"
                value={eway.vehicleType}
                onChange={(e) => setEway({ ...eway, vehicleType: e.target.value })}
                placeholder="Truck / Mini Truck"
              />
            </Field>
            <Field label="Approx. distance (km) *">
              <input
                type="number"
                min="1"
                className="input"
                value={eway.distanceKm}
                onChange={(e) => setEway({ ...eway, distanceKm: e.target.value })}
              />
            </Field>
            <Field label="LR number">
              <input
                className="input"
                value={eway.lrNumber}
                onChange={(e) => setEway({ ...eway, lrNumber: e.target.value })}
              />
            </Field>
            <Field label="Transport document no.">
              <input
                className="input"
                value={eway.transportDocumentNo}
                onChange={(e) => setEway({ ...eway, transportDocumentNo: e.target.value })}
              />
            </Field>
            <Field label="Transport document date">
              <input
                type="date"
                className="input"
                value={eway.transportDocumentDate}
                onChange={(e) => setEway({ ...eway, transportDocumentDate: e.target.value })}
              />
            </Field>
            <Field label="Dispatch location">
              <input
                className="input"
                value={eway.dispatchLocation}
                onChange={(e) => setEway({ ...eway, dispatchLocation: e.target.value })}
              />
            </Field>
            <Field label="Delivery location">
              <input
                className="input"
                value={eway.deliveryLocation}
                onChange={(e) => setEway({ ...eway, deliveryLocation: e.target.value })}
              />
            </Field>
            <Field label="Origin PIN">
              <input
                className="input"
                maxLength={6}
                value={eway.originPinCode}
                onChange={(e) => setEway({ ...eway, originPinCode: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
            <Field label="Destination PIN">
              <input
                className="input"
                maxLength={6}
                value={eway.destinationPinCode}
                onChange={(e) => setEway({ ...eway, destinationPinCode: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
          </div>
          <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[11.5px] text-ink-600">
            <ReceiptIndianRupee className="mr-1 inline h-3.5 w-3.5 text-gold-700" />
            Invoice value ₹{plainINR(invoice.grand_total)} · {invoice.customer_name}
          </div>
        </div>
      </Modal>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}
