import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { expenseInputSchema } from "@/lib/schemas";
import { addExpense } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = await readJson(request);
  const parsed = expenseInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await addExpense(auth.session, parsed.data));
  } catch (err) {
    return handleApiError(err);
  }
}
