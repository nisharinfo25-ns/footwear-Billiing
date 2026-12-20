import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { createPurchaseReturn } from "@/lib/services/purchases";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = (await readJson(request)) as any;
  if (!raw || !raw.purchaseId) {
    return NextResponse.json({ error: "Purchase invoice is required." }, { status: 400 });
  }
  try {
    return NextResponse.json(await createPurchaseReturn(auth.session, raw));
  } catch (err) {
    return handleApiError(err);
  }
}
