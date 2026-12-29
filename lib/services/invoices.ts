import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import type { InvoiceInput } from "@/lib/schemas";
import { calculateInvoiceTotals, calculateLine, numberToIndianWords, paymentStatusFor, d, round2 } from "@/lib/money";
import { supplyTypeFor } from "@/lib/validation";
import { buildCompanySnapshot } from "@/lib/services/company";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export function formatInvoiceNumber(prefix: string, financialYear: string, number: number) {
  const cleanPrefix = (prefix || "INV").replace(/[\/\\]+$/, "");
  return `${cleanPrefix}/${financialYear}/${String(number).padStart(4, "0")}`;
}

export function unitFactorFor(unit: string, units: Record<string, any> | null | undefined) {
  const normalized = (unit || "pairs").toLowerCase();
  if (normalized === "box" || normalized === (units?.box ?? "").toLowerCase()) {
    const factor = Number(units?.box_factor ?? 12);
    return Number.isFinite(factor) && factor > 0 ? factor : 12;
  }
  if (normalized === "carton" || normalized === (units?.carton ?? "").toLowerCase()) {
    const factor = Number(units?.carton_factor ?? 120);
    return Number.isFinite(factor) && factor > 0 ? factor : 120;
  }
  return 1;
}

export async function getNextInvoicePreview(companyId: string, settings: Session["settings"]) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase
      .from("invoice_sequences")
      .select("next_number")
      .eq("company_id", companyId)
      .eq("financial_year", settings.financial_year)
      .eq("prefix", settings.invoice_prefix)
      .limit(1)
      .maybeSingle();
    const number = Number(data?.next_number ?? settings.invoice_start_number ?? 1);
    return {
      number,
      formatted: formatInvoiceNumber(settings.invoice_prefix, settings.financial_year, number),
      financialYear: settings.financial_year,
      prefix: settings.invoice_prefix,
    };
  }

  const rows = await transaction(async (tx) =>
    tx.query<{ next_number: number }>(
      `select next_number from invoice_sequences
        where company_id=$1 and financial_year=$2 and prefix=$3
        limit 1`,
      [companyId, settings.financial_year, settings.invoice_prefix],
    ),
  );
  const number = Number(rows[0]?.next_number ?? settings.invoice_start_number ?? 1);
  return {
    number,
    formatted: formatInvoiceNumber(settings.invoice_prefix, settings.financial_year, number),
    financialYear: settings.financial_year,
    prefix: settings.invoice_prefix,
  };
}

export type SaveInvoiceResult = {
  id: string;
  invoiceNumber: string | null;
  status: "draft" | "issued";
  duplicate: boolean;
};

export async function saveInvoice(session: Session, input: InvoiceInput): Promise<SaveInvoiceResult> {
  if (input.status === "issued" && !session.company.is_demo && input.billType === "gst_invoice") {
    const missingName = !session.companyName || session.companyName.trim() === "" || session.companyName === "Not configured";
    const missingGstin = !session.settings.gstin || !session.settings.gstin.trim();
    if (missingName || missingGstin) {
      throw new ServiceError(
        "Complete your Company Name and GSTIN in Settings -> Business Settings before issuing a real GST tax invoice. You can still save as a Draft.",
        400,
      );
    }
  }

  const supplyType = supplyTypeFor(session.settings.state_code, input.placeOfSupplyCode || input.customer.billingStateCode);
  const factorUnits = session.settings.units;

  const calculatedItems = input.items.map((item) => {
    const factor = unitFactorFor(item.unit, factorUnits);
    const calc = calculateLine({
      quantity: item.quantity,
      rate: item.rate,
      discountPercent: item.discountPercent,
      gstRate: item.gstRate,
      supplyType,
      unitFactor: factor,
    });
    return { item, factor, calc };
  });

  const totals = calculateInvoiceTotals({
    items: calculatedItems.map((entry) => entry.calc),
    additionalCharges: input.additionalCharges,
    amountReceived: input.amountReceived,
  });

  const grandTotal = d(totals.grandTotal);
  const rawSplit = Array.isArray(input.splitPayments) ? input.splitPayments : [];
  const activeSplits =
    input.paymentType === "split"
      ? rawSplit
          .map((sp) => ({ method: sp.method, amount: round2(d(sp.amount)) }))
          .filter((sp) => sp.amount.greaterThan(0))
      : [];

  let received = d(totals.amountReceived);
  if (input.paymentType === "credit") {
    received = d(0);
  } else if (input.paymentType === "split") {
    received = activeSplits.reduce((sum, sp) => sum.plus(sp.amount), d(0));
    if (received.greaterThan(grandTotal.plus("0.01"))) {
      throw new ServiceError("Total split payment cannot exceed the Grand Total.", 400);
    }
  } else if (input.status === "issued" && received.isZero() && ["cash", "card", "upi", "bank"].includes(input.paymentType)) {
    received = grandTotal;
  }

  if (received.greaterThan(grandTotal)) received = grandTotal;
  if (received.isNegative()) received = d(0);
  const balanceDue = round2(grandTotal.minus(received));
  const paymentStatus = paymentStatusFor(grandTotal, received, input.paymentType === "split" ? "credit" : input.paymentType);
  const rpcPaymentType =
    input.paymentType === "split"
      ? activeSplits[0]?.method ?? "credit"
      : input.paymentType;

  const transport = input.transport
    ? {
        transporter_id: input.transport.transporterId || null,
        transporter_name: input.transport.transporterName || "",
        transporter_gstin: input.transport.transporterGstin || "",
        transporter_code: input.transport.transporterCode || "",
        transport_mode: input.transport.transportMode || "Road",
        vehicle_number: input.transport.vehicleNumber || "",
        vehicle_type: input.transport.vehicleType || "",
        distance_km: Number(input.transport.distanceKm || 0),
        lr_number: input.transport.lrNumber || "",
        transport_document_no: input.transport.transportDocumentNo || "",
        transport_document_date: input.transport.transportDocumentDate || "",
        dispatch_location: input.transport.dispatchLocation || "",
        delivery_location: input.transport.deliveryLocation || "",
        origin_pin_code: input.transport.originPinCode || "",
        destination_pin_code: input.transport.destinationPinCode || "",
      }
    : null;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const companySnapshot =
      input.status === "issued" ? buildCompanySnapshot(session.companyName, session.settings) : null;

    const { data, error } = await supabase.rpc("rpc_save_invoice", {
      p_payload: {
        id: input.id ?? null,
        idempotencyKey: input.idempotencyKey,
        status: input.status === "draft" ? "draft" : "issued",
        billType: input.billType ?? "sales_bill",
        linkedSalesId: input.linkedSalesId ?? null,
        invoiceDate: input.invoiceDate,
        ewayPlan: input.ewayPlan || "none",
        paymentType: rpcPaymentType,
        paymentStatus,
        placeOfSupply: input.placeOfSupply || input.customer.billingState || null,
        placeOfSupplyCode: input.placeOfSupplyCode || input.customer.billingStateCode || null,
        supplyType,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxableTotal: totals.taxableTotal,
        cgstTotal: totals.cgstTotal,
        sgstTotal: totals.sgstTotal,
        igstTotal: totals.igstTotal,
        gstTotal: totals.gstTotal,
        additionalCharges: totals.additionalCharges,
        additionalChargesLabel: input.additionalChargesLabel || "Freight / Other Charges",
        roundOff: totals.roundOff,
        grandTotal: Number(grandTotal.toFixed(2)),
        amountReceived: Number(received.toFixed(2)),
        balanceDue: Number(balanceDue.toFixed(2)),
        amountInWords: numberToIndianWords(grandTotal),
        notes: input.notes || null,
        transport,
        companySnapshot,
        customer: {
          id: input.customer.id || null,
          name: input.customer.name,
          gstin: input.customer.gstin || null,
          phone: input.customer.phone || null,
          email: input.customer.email || null,
          billingAddress: input.customer.billingAddress || null,
          shippingAddress: input.customer.shippingAddress || input.customer.billingAddress || null,
          billingState: input.customer.billingState || input.placeOfSupply || null,
          billingStateCode: input.customer.billingStateCode || input.placeOfSupplyCode || null,
          billingPin: input.customer.billingPin || null,
          shippingState: input.customer.shippingState || input.customer.billingState || input.placeOfSupply || null,
          shippingStateCode:
            input.customer.shippingStateCode || input.customer.billingStateCode || input.placeOfSupplyCode || null,
          shippingPin: input.customer.shippingPin || input.customer.billingPin || null,
        },
        items: calculatedItems.map(({ item, factor, calc }) => ({
          productId: item.productId || null,
          variantId: item.variantId || null,
          description: item.description,
          hsnCode: item.hsnCode || "",
          articleNumber: item.articleNumber || "",
          size: item.size || "",
          colour: item.colour || "",
          mrp: Number(d(item.mrp).toFixed(2)),
          quantity: Number(d(item.quantity).toFixed(3)),
          unit: item.unit || "pairs",
          unitFactor: Number(factor.toFixed(3)),
          baseQuantity: Number(calc.baseQuantity),
          rate: Number(d(item.rate).toFixed(2)),
          discountPercent: Number(d(item.discountPercent).toFixed(2)),
          discountAmount: Number(calc.discountAmount),
          taxableAmount: Number(calc.taxableAmount),
          gstRate: Number(d(item.gstRate).toFixed(2)),
          cgstAmount: Number(calc.cgstAmount),
          sgstAmount: Number(calc.sgstAmount),
          igstAmount: Number(calc.igstAmount),
          gstAmount: Number(calc.gstAmount),
          lineTotal: Number(calc.lineTotal),
          sizeAllocations: Array.isArray(item.sizeAllocations)
            ? item.sizeAllocations.map((sa) => ({
                variantId: sa.variantId || null,
                size: sa.size,
                quantity: Number(d(sa.quantity).toFixed(3)),
              }))
            : [],
        })),
      },
    });

    if (error) {
      const status = /not found/i.test(error.message)
        ? 404
        : /insufficient stock|cancelled/i.test(error.message)
          ? 409
          : 400;
      throw new ServiceError(error.message, status);
    }

    const isDup = Boolean(data.duplicate);
    const savedId = String(data.id);

    if (
      !isDup &&
      input.status === "issued" &&
      input.paymentType === "split" &&
      !input.linkedSalesId
    ) {
      await supabase
        .from("invoices")
        .update({ payment_type: "split" })
        .eq("id", savedId)
        .eq("company_id", session.companyId);

      if (activeSplits.length > 0) {
        await supabase
          .from("payments")
          .delete()
          .eq("company_id", session.companyId)
          .eq("invoice_id", savedId)
          .eq("source", "invoice");

        const splitRows = activeSplits.map((sp) => ({
          company_id: session.companyId,
          invoice_id: savedId,
          customer_id: input.customer.id || null,
          amount: Number(sp.amount.toFixed(2)),
          method: sp.method,
          reference: data.invoiceNumber ?? null,
          paid_at: input.invoiceDate,
          source: "invoice",
          notes: `Split payment (${sp.method.toUpperCase()}) with bill`,
          created_by: session.user.id,
        }));
        await supabase.from("payments").insert(splitRows);
      }
    }

    return {
      id: savedId,
      invoiceNumber: data.invoiceNumber ?? null,
      status: data.status === "draft" ? "draft" : "issued",
      duplicate: isDup,
    };
  }

  return transaction(async (tx) => {
    const byKey = await tx.query<{
      id: string;
      status: "draft" | "issued" | "cancelled";
      invoice_number: string | null;
    }>(
      `select id, status, invoice_number from invoices
        where company_id=$1 and idempotency_key=$2 limit 1 for update`,
      [session.companyId, input.idempotencyKey],
    );

    const existingId = input.id ?? byKey[0]?.id ?? null;
    let existing: { id: string; status: string; invoice_number: string | null } | null = null;

    if (existingId) {
      const rows = await tx.query<{ id: string; status: string; invoice_number: string | null }>(
        `select id, status, invoice_number from invoices
          where id=$1 and company_id=$2 limit 1 for update`,
        [existingId, session.companyId],
      );
      existing = rows[0] ?? null;
      if (!existing) throw new ServiceError("Invoice not found.", 404);
      if (existing.status === "issued") {
        return {
          id: existing.id,
          invoiceNumber: existing.invoice_number,
          status: "issued" as const,
          duplicate: true,
        };
      }
      if (existing.status === "cancelled") {
        throw new ServiceError("Cancelled invoices cannot be edited.", 409);
      }
    }

    let invoiceNumber: string | null = null;
    let issuedAt: string | null = null;

    if (input.status === "issued") {
      const fy = session.settings.financial_year;
      const prefix = session.settings.invoice_prefix;
      await tx.query(
        `insert into invoice_sequences (company_id, financial_year, prefix, next_number)
         values ($1,$2,$3,$4)
         on conflict (company_id, financial_year, prefix) do nothing`,
        [session.companyId, fy, prefix, session.settings.invoice_start_number || 1],
      );
      const sequence = await tx.query<{ next_number: number }>(
        `select next_number from invoice_sequences
          where company_id=$1 and financial_year=$2 and prefix=$3 for update`,
        [session.companyId, fy, prefix],
      );
      const next = Number(sequence[0]?.next_number ?? 1);
      await tx.query(
        `update invoice_sequences set next_number = $4, updated_at = now()
          where company_id=$1 and financial_year=$2 and prefix=$3`,
        [session.companyId, fy, prefix, next + 1],
      );
      invoiceNumber = formatInvoiceNumber(prefix, fy, next);
      issuedAt = new Date().toISOString();
    }

    const companySnapshot =
      input.status === "issued"
        ? JSON.stringify(buildCompanySnapshot(session.companyName, session.settings))
        : null;

    const ewayStatus =
      input.status !== "issued"
        ? "not_required"
        : input.ewayPlan === "later"
          ? "transport_pending"
          : input.ewayPlan === "now"
            ? "ready_to_generate"
            : "not_required";

    const values = [
      session.companyId,
      invoiceNumber,
      input.invoiceDate,
      input.status === "draft" ? "draft" : "issued",
      input.customer.id || null,
      input.customer.name,
      input.customer.gstin || null,
      input.customer.phone || null,
      input.customer.email || null,
      input.customer.billingAddress || null,
      input.customer.shippingAddress || input.customer.billingAddress || null,
      input.customer.billingState || input.placeOfSupply || null,
      input.customer.billingStateCode || input.placeOfSupplyCode || null,
      input.customer.billingPin || null,
      input.customer.shippingState || input.customer.billingState || input.placeOfSupply || null,
      input.customer.shippingStateCode || input.customer.billingStateCode || input.placeOfSupplyCode || null,
      input.customer.shippingPin || input.customer.billingPin || null,
      input.placeOfSupply || input.customer.billingState || null,
      input.placeOfSupplyCode || input.customer.billingStateCode || null,
      supplyType,
      input.paymentType,
      totals.subtotal,
      totals.discountTotal,
      totals.taxableTotal,
      totals.cgstTotal,
      totals.sgstTotal,
      totals.igstTotal,
      totals.gstTotal,
      totals.additionalCharges,
      input.additionalChargesLabel || "Freight / Other Charges",
      totals.roundOff,
      grandTotal.toFixed(2),
      received.toFixed(2),
      balanceDue.toFixed(2),
      numberToIndianWords(grandTotal),
      paymentStatus,
      transport ? JSON.stringify(transport) : null,
      input.notes || null,
      session.settings.terms || null,
      companySnapshot,
      ewayStatus,
      input.idempotencyKey,
      issuedAt,
      session.user.id,
    ];

    let invoiceId: string;

    if (existing) {
      invoiceId = existing.id;
      await tx.query(
        `update invoices set
          invoice_number=$2, invoice_date=$3, status=$4, customer_id=$5, customer_name=$6,
          customer_gstin=$7, customer_phone=$8, customer_email=$9, billing_address=$10,
          shipping_address=$11, billing_state=$12, billing_state_code=$13, billing_pin_code=$14,
          shipping_state=$15, shipping_state_code=$16, shipping_pin_code=$17, place_of_supply=$18,
          place_of_supply_code=$19, supply_type=$20, payment_type=$21, subtotal=$22,
          discount_total=$23, taxable_total=$24, cgst_total=$25, sgst_total=$26, igst_total=$27,
          gst_total=$28, additional_charges=$29, additional_charges_label=$30, round_off=$31,
          grand_total=$32, amount_received=$33, balance_due=$34, amount_in_words=$35,
          payment_status=$36, transport=$37::jsonb, notes=$38, terms=$39,
          company_snapshot=$40::jsonb, eway_status=$41, idempotency_key=$42, issued_at=$43,
          updated_at=now()
          where id=$45 and company_id=$1 and status='draft'`,
        [...values, invoiceId],
      );
      await tx.query(`delete from invoice_items where invoice_id=$1`, [invoiceId]);
    } else {
      const rows = await tx.query<{ id: string }>(
        `insert into invoices (
          company_id, invoice_number, invoice_date, status, customer_id, customer_name,
          customer_gstin, customer_phone, customer_email, billing_address, shipping_address,
          billing_state, billing_state_code, billing_pin_code, shipping_state, shipping_state_code,
          shipping_pin_code, place_of_supply, place_of_supply_code, supply_type, payment_type,
          subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total,
          additional_charges, additional_charges_label, round_off, grand_total, amount_received,
          balance_due, amount_in_words, payment_status, transport, notes, terms, company_snapshot,
          eway_status, idempotency_key, issued_at, created_by
        ) values (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
          $22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37::jsonb,$38,$39,
          $40::jsonb,$41,$42,$43,$44
        ) returning id`,
        values,
      );
      invoiceId = rows[0].id;
    }

    const itemIds: Array<{ itemId: string; variantId: string | null; description: string; baseQuantity: string }> = [];

    for (let index = 0; index < calculatedItems.length; index += 1) {
      const { item, factor, calc } = calculatedItems[index];
      const rows = await tx.query<{ id: string }>(
        `insert into invoice_items (
          company_id, invoice_id, line_no, product_id, variant_id, description, hsn_code,
          article_number, size, colour, mrp, quantity, unit, unit_factor, base_quantity, rate,
          discount_percent, discount_amount, taxable_amount, gst_rate, cgst_amount, sgst_amount,
          igst_amount, gst_amount, line_total
        ) values (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
          $21,$22,$23,$24,$25
        ) returning id`,
        [
          session.companyId,
          invoiceId,
          index + 1,
          item.productId || null,
          item.variantId || null,
          item.description,
          item.hsnCode || "",
          item.articleNumber || "",
          item.size || "",
          item.colour || "",
          d(item.mrp).toFixed(2),
          d(item.quantity).toFixed(3),
          item.unit || "pairs",
          factor.toFixed(3),
          calc.baseQuantity,
          d(item.rate).toFixed(2),
          d(item.discountPercent).toFixed(2),
          calc.discountAmount,
          calc.taxableAmount,
          d(item.gstRate).toFixed(2),
          calc.cgstAmount,
          calc.sgstAmount,
          calc.igstAmount,
          calc.gstAmount,
          calc.lineTotal,
        ],
      );
      itemIds.push({
        itemId: rows[0].id,
        variantId: item.variantId || null,
        description: item.description,
        baseQuantity: calc.baseQuantity,
      });
    }

    if (input.status === "issued") {
      if (session.settings.track_stock) {
        for (const entry of itemIds) {
          if (!entry.variantId) continue;
          const baseQty = d(entry.baseQuantity);
          const guard = session.settings.allow_negative_stock ? "" : " and stock_quantity >= $3";
          const updated = await tx.query<{ stock_quantity: string }>(
            `update product_variants
                set stock_quantity = stock_quantity - $3, updated_at = now()
              where id=$1 and company_id=$2${guard}
              returning stock_quantity`,
            [entry.variantId, session.companyId, baseQty.toFixed(3)],
          );
          if (!updated[0]) {
            throw new ServiceError(
              `Insufficient stock for "${entry.description}". Enable negative stock in Settings or adjust inventory.`,
              409,
            );
          }
          await tx.query(
            `insert into stock_movements (
              company_id, variant_id, movement_type, quantity, balance_after,
              reference_type, reference_id, invoice_item_id, notes, created_by
            ) values ($1,$2,'sale',$3,$4,'invoice',$5,$6,$7,$8)`,
            [
              session.companyId,
              entry.variantId,
              `-${baseQty.toFixed(3)}`,
              updated[0].stock_quantity,
              invoiceId,
              entry.itemId,
              `Invoice ${invoiceNumber}`,
              session.user.id,
            ],
          );
        }
      }

      if (input.paymentType === "split" && activeSplits.length > 0) {
        for (const sp of activeSplits) {
          await tx.query(
            `insert into payments (company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by)
             values ($1,$2,$3,$4,$5,$6,$7,'invoice',$8,$9)`,
            [
              session.companyId,
              invoiceId,
              input.customer.id || null,
              sp.amount.toFixed(2),
              sp.method,
              invoiceNumber,
              input.invoiceDate,
              `Split payment (${sp.method.toUpperCase()}) with bill`,
              session.user.id,
            ],
          );
        }
      } else if (received.greaterThan(0) && input.paymentType !== "credit") {
        await tx.query(
          `insert into payments (company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by)
           values ($1,$2,$3,$4,$5,$6,$7,'invoice',$8,$9)`,
          [
            session.companyId,
            invoiceId,
            input.customer.id || null,
            received.toFixed(2),
            input.paymentType,
            invoiceNumber,
            input.invoiceDate,
            "Amount received with invoice",
            session.user.id,
          ],
        );
      }
    }

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: input.status === "issued" ? "invoice.issued" : "invoice.draft_saved",
      entityType: "invoice",
      entityId: invoiceId,
      details: {
        invoiceNumber,
        customer: input.customer.name,
        grandTotal: grandTotal.toFixed(2),
        itemCount: input.items.length,
      },
    });

    return {
      id: invoiceId,
      invoiceNumber,
      status: input.status === "issued" ? "issued" : "draft",
      duplicate: false,
    } as SaveInvoiceResult;
  });
}

export async function getInvoiceFull(companyId: string, invoiceId: string) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data: invoice } = await supabase
      .from("invoices")
      .select("*, creator:profiles!invoices_created_by_fkey(full_name)")
      .eq("id", invoiceId)
      .eq("company_id", companyId)
      .limit(1)
      .maybeSingle();

    if (!invoice) return null;

    const [{ data: items }, { data: eway }] = await Promise.all([
      supabase.from("invoice_items").select("*").eq("invoice_id", invoiceId).order("line_no", { ascending: true }),
      supabase.from("eway_bills").select("*").eq("invoice_id", invoiceId).limit(1).maybeSingle(),
    ]);

    return {
      ...invoice,
      created_by_name: (invoice as any).creator?.full_name ?? null,
      items: items ?? [],
      eway: eway ?? null,
    };
  }

  const invoices = await transaction(async (tx) => {
    return tx.query<any>(
      `select i.*, p.full_name as created_by_name
         from invoices i
         left join profiles p on p.id = i.created_by
        where i.id=$1 and i.company_id=$2 limit 1`,
      [invoiceId, companyId],
    );
  });
  const invoice = invoices[0];
  if (!invoice) return null;
  const items = await transaction(async (tx) =>
    tx.query<any>(
      `select * from invoice_items where invoice_id=$1 order by line_no asc`,
      [invoiceId],
    ),
  );
  const eway = await transaction(async (tx) =>
    tx.query<any>(`select * from eway_bills where invoice_id=$1 limit 1`, [invoiceId]),
  );
  return { ...invoice, items, eway: eway[0] ?? null };
}

export async function cancelInvoice(
  session: Session,
  invoiceId: string,
  reason: string,
): Promise<{ ok: true }> {
  if (!reason || reason.trim().length < 3) {
    throw new ServiceError("Enter a cancellation reason (at least 3 characters).", 400);
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("rpc_cancel_invoice", {
      p_invoice_id: invoiceId,
      p_reason: reason.trim(),
    });
    if (error) {
      const status = /not found/i.test(error.message) ? 404 : /already|only issued/i.test(error.message) ? 409 : 400;
      throw new ServiceError(error.message, status);
    }
    return { ok: true as const };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{ id: string; status: string; invoice_number: string | null; eway_status: string }>(
      `select id, status, invoice_number, eway_status from invoices
        where id=$1 and company_id=$2 limit 1 for update`,
      [invoiceId, session.companyId],
    );
    const invoice = rows[0];
    if (!invoice) throw new ServiceError("Invoice not found.", 404);
    if (invoice.status === "cancelled") throw new ServiceError("Invoice is already cancelled.", 409);
    if (invoice.status !== "issued") throw new ServiceError("Only issued invoices can be cancelled.", 409);

    await tx.query(
      `update invoices set status='cancelled', cancelled_at=now(), cancelled_by=$3,
        cancel_reason=$4, balance_due=0, eway_status='demo_cancelled', updated_at=now()
        where id=$1 and company_id=$2`,
      [invoiceId, session.companyId, session.user.id, reason.trim()],
    );

    const items = await tx.query<{ id: string; variant_id: string | null; base_quantity: string; description: string }>(
      `select id, variant_id, base_quantity, description from invoice_items where invoice_id=$1`,
      [invoiceId],
    );

    if (session.settings.track_stock) {
      for (const item of items) {
        if (!item.variant_id) continue;
        const sale = await tx.query<{ id: string }>(
          `select id from stock_movements where invoice_item_id=$1 and movement_type='sale' limit 1`,
          [item.id],
        );
        if (!sale[0]) continue;
        const qty = d(item.base_quantity);
        const updated = await tx.query<{ stock_quantity: string }>(
          `update product_variants set stock_quantity = stock_quantity + $3, updated_at=now()
            where id=$1 and company_id=$2 returning stock_quantity`,
          [item.variant_id, session.companyId, qty.toFixed(3)],
        );
        if (updated[0]) {
          await tx.query(
            `insert into stock_movements
              (company_id, variant_id, movement_type, quantity, balance_after, reference_type, reference_id, invoice_item_id, notes, created_by)
             values ($1,$2,'cancellation',$3,$4,'invoice',$5,$6,$7,$8)
             on conflict do nothing`,
            [
              session.companyId,
              item.variant_id,
              qty.toFixed(3),
              updated[0].stock_quantity,
              invoiceId,
              item.id,
              `Invoice cancelled: ${invoice.invoice_number ?? ""}`,
              session.user.id,
            ],
          );
        }
      }
    }

    await tx.query(
      `update eway_bills set status='demo_cancelled', cancelled_at=now(), cancel_reason=$2, updated_at=now()
        where invoice_id=$1 and company_id=$3`,
      [invoiceId, reason.trim(), session.companyId],
    );

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "invoice.cancelled",
      entityType: "invoice",
      entityId: invoiceId,
      details: { invoiceNumber: invoice.invoice_number, reason: reason.trim() },
    });

    return { ok: true as const };
  });
}
