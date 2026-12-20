import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { recordSupplierPayment } from "@/lib/services/suppliers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = (await readJson(request)) as any;
  if (!raw || !raw.supplierId) {
    return NextResponse.json({ error: "Supplier is required." }, { status: 400 });
  }
  try {
    return NextResponse.json(await recordSupplierPayment(auth.session, raw));
  } catch (err) {
    return handleApiError(err);
  }
}
