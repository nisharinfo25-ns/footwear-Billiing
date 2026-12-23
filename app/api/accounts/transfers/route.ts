import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { ServiceError } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const raw = (await readJson(request)) as any;
  const amount = Number(raw?.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "Transfer amount must be greater than zero." }, { status: 400 });
  }
  const transferType = raw?.transferType;
  if (!["cash_deposit", "cash_withdrawal", "bank_transfer"].includes(transferType)) {
    return NextResponse.json({ error: "Invalid transfer type." }, { status: 400 });
  }

  try {
    const fromAccount =
      transferType === "cash_deposit" ? "Cash in Hand" : String(raw?.fromAccount || "Bank Account");
    const toAccount =
      transferType === "cash_withdrawal" ? "Cash in Hand" : String(raw?.toAccount || "Bank Account");

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("cash_bank_transfers")
      .insert({
        company_id: auth.session.companyId,
        transfer_date: raw?.transferDate || new Date().toISOString().slice(0, 10),
        transfer_type: transferType,
        from_account: fromAccount,
        to_account: toAccount,
        amount,
        reference: raw?.reference || null,
        notes: raw?.notes || null,
        created_by: auth.session.user.id,
      })
      .select("id")
      .single();

    if (error) throw new ServiceError(error.message, 400);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
