import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiSession, adminOnly, handleApiError, readJson, zodError } from "@/lib/api";
import { cancelInvoice, getInvoiceFull } from "@/lib/services/invoices";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  try {
    const invoice = await getInvoiceFull(auth.session.companyId, id);
    if (!invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    return NextResponse.json(invoice);
  } catch (err) {
    return handleApiError(err);
  }
}

const cancelSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const denied = adminOnly(auth.session);
  if (denied) return denied;

  const raw = await readJson(request);
  const parsed = cancelSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);

  const { id } = await params;
  try {
    await cancelInvoice(auth.session, id, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  try {
    const supabase = await createSupabaseServerClient();
    const { data: row, error: fetchErr } = await supabase
      .from("invoices")
      .select("id, status")
      .eq("id", id)
      .eq("company_id", auth.session.companyId)
      .maybeSingle();
    if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 400 });
    if (!row) return NextResponse.json({ error: "Draft not found." }, { status: 404 });
    if (row.status !== "draft") {
      return NextResponse.json({ error: "Only drafts/quotations can be deleted. Issued bills must be cancelled." }, { status: 400 });
    }
    await supabase.from("invoice_items").delete().eq("invoice_id", id);
    const { error: delErr } = await supabase.from("invoices").delete().eq("id", id).eq("company_id", auth.session.companyId);
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
