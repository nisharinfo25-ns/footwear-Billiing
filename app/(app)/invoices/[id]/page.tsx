import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Truck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { getInvoiceFull } from "@/lib/services/invoices";
import { InvoiceDocument, resolveDocumentCompany } from "@/components/documents/invoice-document";
import { PrintToolbar } from "@/components/documents/print-toolbar";
import { InvoiceActions } from "@/components/invoices/invoice-actions";
import { Badge } from "@/components/ui";
import { EWAY_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import type { Invoice } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice" };

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ print?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const { id } = await params;
  const query = await searchParams;
  const raw = await getInvoiceFull(session.companyId, id);
  if (!raw) notFound();

  const invoice = raw as unknown as Invoice;
  const company = resolveDocumentCompany(invoice, session.companyName, session.settings);
  const eway = invoice.eway ?? null;

  return (
    <div className="page-wrap">
      <PrintToolbar
        documentId="invoice-document"
        filename={`${(invoice.invoice_number ?? "draft").replace(/[\\/]/g, "-")}.pdf`}
        backHref="/invoices"
        backLabel="Invoice History"
        autoPrint={query.print === "1"}
      >
        <InvoiceActions
          invoice={{
            id: invoice.id,
            invoice_number: invoice.invoice_number,
            status: invoice.status,
            grand_total: invoice.grand_total,
            balance_due: invoice.balance_due,
            payment_type: invoice.payment_type,
            customer_name: invoice.customer_name,
            customer_gstin: invoice.customer_gstin,
            shipping_address: invoice.shipping_address,
            billing_address: invoice.billing_address,
            place_of_supply: invoice.place_of_supply,
            transport: invoice.transport,
          }}
          isAdmin={session.user.role === "admin"}
          defaultCity={session.settings.city}
          defaultPin={session.settings.pin_code}
          hasEway={Boolean(eway)}
          ewayId={eway?.id ?? null}
        />
      </PrintToolbar>

      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <Link href="/invoices" className="btn-ghost btn-sm">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to history
        </Link>
        <span className="text-ink-300">/</span>
        <span className="text-[12.5px] font-semibold text-ink-700">
          {invoice.invoice_number ?? "Draft invoice"}
        </span>
        <Badge tone={invoice.status === "issued" ? "success" : invoice.status === "cancelled" ? "danger" : "warning"}>
          {invoice.status === "issued" ? "Issued" : invoice.status === "cancelled" ? "Cancelled" : "Draft"}
        </Badge>
        <Badge tone={invoice.payment_status === "paid" ? "success" : invoice.payment_status === "partial" ? "warning" : "danger"}>
          {PAYMENT_STATUS_LABELS[invoice.payment_status] ?? invoice.payment_status}
        </Badge>
        {invoice.eway_status !== "not_required" ? (
          <Badge tone={invoice.eway_status === "demo_generated" ? "success" : "warning"}>
            <Truck className="h-3 w-3" /> {EWAY_STATUS_LABELS[invoice.eway_status] ?? invoice.eway_status}
          </Badge>
        ) : null}
        <span className="ml-auto flex flex-wrap items-center gap-4 text-[11.5px] text-ink-500">
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3.5 w-3.5" /> {formatDate(invoice.invoice_date)}
          </span>
          <span>
            Total <strong className="text-ink-900">{inr(invoice.grand_total)}</strong>
          </span>
          <span>
            Due <strong className={Number(invoice.balance_due) > 0 ? "text-red-700" : "text-emerald-700"}>{inr(invoice.balance_due)}</strong>
          </span>
        </span>
      </div>

      <div className="print-preview-scroll">
        <div id="invoice-document">
          <InvoiceDocument invoice={invoice} company={company} />
        </div>
      </div>
    </div>
  );
}
