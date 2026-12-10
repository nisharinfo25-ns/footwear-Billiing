import { NextResponse } from "next/server";
import { apiSession, handleApiError } from "@/lib/api";
import { getNextInvoicePreview } from "@/lib/services/invoices";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  try {
    const preview = await getNextInvoicePreview(auth.session.companyId, auth.session.settings);
    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}
