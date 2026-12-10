import { NextResponse, type NextRequest } from "next/server";
import { apiSession, adminOnly, handleApiError, readJson, zodError } from "@/lib/api";
import { stockAdjustInputSchema } from "@/lib/schemas";
import { adjustStock } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const denied = adminOnly(auth.session);
  if (denied) return denied;
  const raw = await readJson(request);
  const parsed = stockAdjustInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await adjustStock(auth.session, parsed.data));
  } catch (err) {
    return handleApiError(err);
  }
}
