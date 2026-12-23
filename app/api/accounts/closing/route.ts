import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { ServiceError } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const raw = (await readJson(request)) as any;
  if (!raw || !raw.closingDate) {
    return NextResponse.json({ error: "Closing date is required." }, { status: 400 });
  }
  const actualCash = Number(raw.actualCashInHand);
  if (!Number.isFinite(actualCash) || actualCash < 0) {
    return NextResponse.json({ error: "Enter a valid non-negative Actual Cash in Hand." }, { status: 400 });
  }

  try {
    const expectedCash = Number(raw.expectedClosingCash ?? 0);
    const difference = Math.round((actualCash - expectedCash) * 100) / 100;
    const status = Math.abs(difference) <= 0.01 ? "matched" : difference < 0 ? "shortage" : "excess";
    const remarks = String(raw.remarks ?? "").trim();

    if (status !== "matched" && remarks.length < 3) {
      throw new ServiceError("Remarks are required when there is a cash shortage or excess.", 400);
    }

    const supabase = await createSupabaseServerClient();
    const { data: existing } = await supabase
      .from("daily_closings")
      .select("id")
      .eq("company_id", auth.session.companyId)
      .eq("closing_date", raw.closingDate)
      .maybeSingle();

    if (existing) {
      throw new ServiceError(`Daily closing for ${raw.closingDate} is already recorded.`, 409);
    }

    const { data, error } = await supabase
      .from("daily_closings")
      .insert({
        company_id: auth.session.companyId,
        closing_date: raw.closingDate,
        opening_cash: Number(raw.openingCash ?? 0),
        cash_received: Number(raw.cashReceived ?? 0),
        cash_paid: Number(raw.cashPaid ?? 0),
        cash_expenses: Number(raw.cashExpenses ?? 0),
        cash_refunds: Number(raw.cashRefunds ?? 0),
        cash_transfers: Number(raw.cashTransfers ?? 0),
        expected_closing_cash: expectedCash,
        actual_cash_in_hand: actualCash,
        difference,
        status,
        bank_closing_balance: Number(raw.bankClosingBalance ?? 0),
        remarks: remarks || null,
        closed_by: auth.session.user.id,
        closed_by_name: auth.session.user.name,
      })
      .select("id, closing_date, status, difference")
      .single();

    if (error) throw new ServiceError(error.message, 400);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
