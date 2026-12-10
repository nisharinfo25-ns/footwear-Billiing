import { NextResponse, type NextRequest } from "next/server";
import { apiSession, adminOnly, handleApiError, readJson, zodError } from "@/lib/api";
import { staffInputSchema } from "@/lib/schemas";
import { saveStaff } from "@/lib/services/staff";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const denied = adminOnly(auth.session);
  if (denied) return denied;
  const raw = await readJson(request);
  const parsed = staffInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await saveStaff(auth.session, parsed.data));
  } catch (err) {
    return handleApiError(err);
  }
}
