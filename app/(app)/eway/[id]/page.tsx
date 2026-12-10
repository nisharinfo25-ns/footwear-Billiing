import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { getSession } from "@/lib/auth/session";
import { queryOne } from "@/lib/db";
import { EwayBillDocument } from "@/components/documents/eway-document";
import { resolveDocumentCompany } from "@/components/documents/invoice-document";
import { PrintToolbar } from "@/components/documents/print-toolbar";
import { Badge } from "@/components/ui";
import { getInvoiceFull } from "@/lib/services/invoices";
import type { EwayBill, Invoice } from "@/lib/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Demo E-Way Bill" };

export default async function EwayDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ print?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const { id } = await params;
  const search = await searchParams;

  let row: any = null;
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase
      .from("eway_bills")
      .select("*")
      .eq("id", id)
      .eq("company_id", session.companyId)
      .limit(1)
      .maybeSingle();
    row = data;
  } else {
    row = await queryOne<any>(
      `select * from eway_bills where id=$1 and company_id=$2 limit 1`,
      [id, session.companyId],
    );
  }
  if (!row) notFound();

  const eway = row as unknown as EwayBill;
  const invoiceRaw = await getInvoiceFull(session.companyId, eway.invoice_id);
  if (!invoiceRaw) notFound();
  const invoice = invoiceRaw as unknown as Invoice;
  const company = resolveDocumentCompany(invoice, session.companyName, session.settings);

  const qrDataUrl = await QRCode.toDataURL(eway.qr_payload || "DEMO E-WAY BILL - NOT VALID FOR TRANSPORT", {
    margin: 1,
    width: 320,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });

  return (
    <div className="page-wrap">
      <PrintToolbar
        documentId="eway-document"
        filename={`${eway.demo_reference}.pdf`}
        backHref="/eway"
        backLabel="E-Way Bills"
        autoPrint={search.print === "1"}
      >
        <Badge tone={eway.status === "demo_generated" ? "success" : "danger"}>
          {eway.status === "demo_generated" ? "Demo Generated" : "Demo Cancelled"}
        </Badge>
        <Badge tone="warning">Not valid for transport</Badge>
      </PrintToolbar>

      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-900">
        <span>
          This document is a demonstration record. The reference and QR code are not issued by the GST
          E-Way Bill portal and have no legal validity.
        </span>
        <span className="font-semibold">{eway.demo_reference}</span>
      </div>

      <div className="print-preview-scroll">
        <div id="eway-document">
          <EwayBillDocument eway={eway} invoice={invoice} company={company} qrDataUrl={qrDataUrl} />
        </div>
      </div>
    </div>
  );
}
