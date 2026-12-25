import { NextResponse, type NextRequest } from "next/server";
import { queryOne } from "@/lib/db";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { invoiceInputSchema } from "@/lib/schemas";
import { saveInvoice, getInvoiceFull } from "@/lib/services/invoices";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const raw = await readJson(request);
  const parsed = invoiceInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);

  try {
    const result = await saveInvoice(auth.session, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/invoices_idempotency_key|duplicate key/i.test(message)) {
      if (isSupabaseConfigured()) {
        const supabase = await createSupabaseServerClient();
        const { data: rows } = await supabase
          .from("invoices")
          .select("id, invoice_number, status")
          .eq("company_id", auth.session.companyId)
          .eq("idempotency_key", parsed.data.idempotencyKey)
          .limit(1)
          .maybeSingle();
        if (rows) {
          return NextResponse.json({
            id: rows.id,
            invoiceNumber: rows.invoice_number,
            status: rows.status,
            duplicate: true,
          });
        }
      } else {
        const rows = await queryOne<{ id: string; invoice_number: string; status: string }>(
          `select id, invoice_number, status from invoices
            where company_id=$1 and idempotency_key=$2 limit 1`,
          [auth.session.companyId, parsed.data.idempotencyKey],
        );
        if (rows) {
          return NextResponse.json({
            id: rows.id,
            invoiceNumber: rows.invoice_number,
            status: rows.status,
            duplicate: true,
          });
        }
      }
    }
    return handleApiError(err);
  }
}

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const mode = request.nextUrl.searchParams.get("mode");
  if (mode === "list") {
    const status = request.nextUrl.searchParams.get("status") ?? "all";
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    try {
      const supabase = await createSupabaseServerClient();
      let req = supabase
        .from("invoices")
        .select(
          "id, invoice_number, invoice_date, customer_id, customer_name, customer_phone, customer_gstin, supply_type, payment_type, payment_status, status, subtotal, gst_total, grand_total, amount_received, balance_due, created_at, notes",
        )
        .eq("company_id", auth.session.companyId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (status !== "all") {
        req = req.eq("status", status);
      }
      if (q) {
        const clean = q.replace(/[,%()]/g, " ").trim();
        if (clean) {
          req = req.or(`invoice_number.ilike.%${clean}%,customer_name.ilike.%${clean}%,customer_phone.ilike.%${clean}%`);
        }
      }
      const { data, error } = await req;
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json(
        { rows: data ?? [] },
        { headers: { "Cache-Control": "no-store, max-age=0" } },
      );
    } catch (err) {
      return handleApiError(err);
    }
  }

  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Invoice id is required." }, { status: 400 });

  try {
    const invoice = await getInvoiceFull(auth.session.companyId, id);
    if (!invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    return NextResponse.json(invoice);
  } catch (err) {
    return handleApiError(err);
  }
}
