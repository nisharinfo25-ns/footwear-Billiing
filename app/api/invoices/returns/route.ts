import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { ServiceError } from "@/lib/errors";
import { d, round2 } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = (await readJson(request)) as any;
  if (!raw || !raw.invoiceId) {
    return NextResponse.json({ error: "Invoice ID is required." }, { status: 400 });
  }
  try {
    const items = Array.isArray(raw.items)
      ? raw.items
          .filter((i: any) => Number(i.quantity) > 0)
          .map((i: any) => {
            const taxable = round2(d(i.quantity).times(d(i.rate || 0)));
            const gst = round2(taxable.times(d(i.gstRate || 0)).div(100));
            const total = round2(taxable.plus(gst));
            return {
              invoiceItemId: i.invoiceItemId || null,
              variantId: i.variantId || null,
              articleNumber: i.articleNumber || "",
              productName: i.productName || "Item",
              colour: i.colour || "",
              size: i.size || "",
              quantity: Number(d(i.quantity).toFixed(3)),
              isDamaged: Boolean(i.isDamaged),
              rate: Number(d(i.rate || 0).toFixed(2)),
              gstRate: Number(d(i.gstRate || 0).toFixed(2)),
              taxableAmount: Number(taxable.toFixed(2)),
              gstAmount: Number(gst.toFixed(2)),
              lineTotal: Number(total.toFixed(2)),
            };
          })
      : [];

    if (items.length === 0) throw new ServiceError("Enter at least one return quantity.", 400);

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("rpc_create_sales_return", {
      p_payload: {
        invoiceId: raw.invoiceId,
        returnDate: raw.returnDate || new Date().toISOString().slice(0, 10),
        creditNoteNo: raw.creditNoteNo || null,
        reason: raw.reason || null,
        idempotencyKey: raw.idempotencyKey || null,
        items,
      },
    });
    if (error) throw new ServiceError(error.message, 400);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
