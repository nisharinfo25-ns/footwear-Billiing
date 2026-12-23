import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { ServiceError } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const raw = (await readJson(request)) as any;
  if (!raw?.entryId) {
    return NextResponse.json({ error: "Stock entry ID is required." }, { status: 400 });
  }
  const reason = String(raw.reason ?? "").trim();
  if (reason.length < 3) {
    return NextResponse.json({ error: "Enter a reversal reason (min 3 characters)." }, { status: 400 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("rpc_reverse_manual_stock_entry", {
      p_entry_id: raw.entryId,
      p_reason: reason,
    });
    if (error) throw new ServiceError(error.message, 400);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
