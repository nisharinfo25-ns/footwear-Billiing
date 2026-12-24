import { ServiceError } from "@/lib/errors";
import { calculateInvoiceTotals, calculateLine, d, round2 } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/types";

export type PurchaseItemInput = {
  productId?: string | null;
  variantId?: string | null;
  articleNumber?: string;
  productName: string;
  colour?: string;
  size?: string;
  sizeSeries?: string;
  seriesSizes?: string[];
  hsnCode?: string;
  quantity: number;
  purchaseRate: number;
  mrp?: number;
  salesRate?: number;
  discountPercent?: number;
  gstRate: number;
};

export type PurchaseInput = {
  id?: string | null;
  idempotencyKey?: string;
  status?: "draft" | "recorded";
  supplierId?: string | null;
  supplierName: string;
  supplierGstin?: string;
  supplierInvoiceNo?: string;
  supplierInvoiceDate?: string;
  purchaseDate: string;
  supplyType?: "none" | "intra" | "inter";
  paymentMode?: string;
  paidAmount?: number;
  remarks?: string;
  items: PurchaseItemInput[];
};

export async function savePurchase(session: Session, input: PurchaseInput) {
  if (!input.supplierName || !input.supplierName.trim()) {
    throw new ServiceError("Supplier name is required.", 400);
  }
  if (!input.items || input.items.length === 0) {
    throw new ServiceError("Add at least one product to the purchase.", 400);
  }

  const supplyType = input.supplyType === "none" ? "none" : input.supplyType === "inter" ? "inter" : "intra";
  let totalPairs = d(0);

  const calcItems = input.items.map((item) => {
    const qty = d(item.quantity);
    if (qty.lessThanOrEqualTo(0)) {
      throw new ServiceError(`Quantity must be greater than zero for ${item.productName}.`, 400);
    }
    totalPairs = totalPairs.plus(qty);
    const calc = calculateLine({
      quantity: item.quantity,
      rate: item.purchaseRate,
      discountPercent: item.discountPercent ?? 0,
      gstRate: supplyType === "none" ? 0 : item.gstRate,
      supplyType: supplyType === "inter" ? "inter" : "intra",
      unitFactor: 1,
    });
    return { item, calc };
  });

  const totals = calculateInvoiceTotals({
    items: calcItems.map((x) => x.calc),
    additionalCharges: 0,
    amountReceived: input.paidAmount ?? 0,
  });

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_save_purchase", {
    p_payload: {
      id: input.id || null,
      idempotencyKey: input.idempotencyKey || null,
      status: input.status === "draft" ? "draft" : "recorded",
      supplierId: input.supplierId || null,
      supplierName: input.supplierName.trim(),
      supplierGstin: input.supplierGstin || null,
      supplierInvoiceNo: input.supplierInvoiceNo || null,
      supplierInvoiceDate: input.supplierInvoiceDate || null,
      purchaseDate: input.purchaseDate,
      supplyType,
      paymentMode: input.paymentMode || "credit",
      totalPairs: Number(totalPairs.toFixed(3)),
      subtotal: Number(totals.subtotal),
      discountTotal: Number(totals.discountTotal),
      taxableTotal: Number(totals.taxableTotal),
      cgstTotal: Number(totals.cgstTotal),
      sgstTotal: Number(totals.sgstTotal),
      igstTotal: Number(totals.igstTotal),
      gstTotal: Number(totals.gstTotal),
      roundOff: Number(totals.roundOff),
      grandTotal: Number(totals.grandTotal),
      paidAmount: Number(round2(Math.max(0, input.paidAmount ?? 0)).toFixed(2)),
      remarks: input.remarks || null,
      items: calcItems.map(({ item, calc }) => ({
        productId: item.productId || null,
        variantId: item.variantId || null,
        articleNumber: item.articleNumber || "",
        productName: item.productName,
        colour: item.colour || "",
        size: item.size || "",
        sizeSeries: item.sizeSeries || item.size || "",
        seriesSizes: Array.isArray(item.seriesSizes) ? item.seriesSizes : item.size ? [item.size] : [],
        hsnCode: item.hsnCode || "",
        quantity: Number(d(item.quantity).toFixed(3)),
        purchaseRate: Number(d(item.purchaseRate).toFixed(2)),
        mrp: Number(d(item.mrp ?? 0).toFixed(2)),
        salesRate: Number(d(item.salesRate ?? 0).toFixed(2)),
        discountPercent: Number(d(item.discountPercent ?? 0).toFixed(2)),
        discountAmount: Number(calc.discountAmount),
        taxableAmount: Number(calc.taxableAmount),
        gstRate: Number(d(item.gstRate).toFixed(2)),
        cgstAmount: Number(calc.cgstAmount),
        sgstAmount: Number(calc.sgstAmount),
        igstAmount: Number(calc.igstAmount),
        gstAmount: Number(calc.gstAmount),
        lineTotal: Number(calc.lineTotal),
      })),
    },
  });

  if (error) {
    const status = /not found/i.test(error.message) ? 404 : /stock|cancelled/i.test(error.message) ? 409 : 400;
    throw new ServiceError(error.message, status);
  }
  return data as { id: string; purchaseNumber: string | null; status: string; duplicate: boolean };
}

export async function createPurchaseReturn(
  session: Session,
  input: {
    purchaseId: string;
    returnDate: string;
    debitNoteNo?: string;
    reason?: string;
    idempotencyKey?: string;
    items: Array<{
      purchaseItemId?: string | null;
      variantId: string;
      articleNumber?: string;
      productName: string;
      colour?: string;
      size?: string;
      quantity: number;
      rate: number;
      gstRate: number;
    }>;
  },
) {
  const supabase = await createSupabaseServerClient();
  const payloadItems = input.items
    .filter((i) => Number(i.quantity) > 0)
    .map((i) => {
      const taxable = round2(d(i.quantity).times(d(i.rate)));
      const gst = round2(taxable.times(d(i.gstRate)).div(100));
      const total = round2(taxable.plus(gst));
      return {
        purchaseItemId: i.purchaseItemId || null,
        variantId: i.variantId,
        articleNumber: i.articleNumber || "",
        productName: i.productName,
        colour: i.colour || "",
        size: i.size || "",
        quantity: Number(d(i.quantity).toFixed(3)),
        rate: Number(d(i.rate).toFixed(2)),
        gstRate: Number(d(i.gstRate).toFixed(2)),
        taxableAmount: Number(taxable.toFixed(2)),
        gstAmount: Number(gst.toFixed(2)),
        lineTotal: Number(total.toFixed(2)),
      };
    });

  if (payloadItems.length === 0) {
    throw new ServiceError("Enter at least one return quantity.", 400);
  }

  const { data, error } = await supabase.rpc("rpc_create_purchase_return", {
    p_payload: {
      purchaseId: input.purchaseId,
      returnDate: input.returnDate,
      debitNoteNo: input.debitNoteNo || null,
      reason: input.reason || null,
      idempotencyKey: input.idempotencyKey || null,
      items: payloadItems,
    },
  });
  if (error) {
    const status = /not found/i.test(error.message) ? 404 : /stock|recorded/i.test(error.message) ? 409 : 400;
    throw new ServiceError(error.message, status);
  }
  return data as { id: string; returnNumber: string; duplicate: boolean };
}
