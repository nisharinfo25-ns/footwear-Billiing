import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { paymentInputSchema } from "@/lib/schemas";
import { addManualPayment } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = await readJson(request);
  const parsed = paymentInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await addManualPayment(auth.session, parsed.data));
  } catch (err) {
    return handleApiError(err);
  }
}
