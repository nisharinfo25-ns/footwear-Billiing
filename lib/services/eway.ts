import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import type { EwayInput } from "@/lib/schemas";
import { getEwayProvider } from "@/lib/eway/provider";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function generateDemoEway(
  session: Session,
  input: EwayInput,
): Promise<{ id: string; demoReference: string; existing: boolean }> {
  const mode = input.transportMode || "Road";
  if (!input.transporterName) {
    throw new ServiceError("Transporter name is required for the demo E-Way Bill.", 400);
  }
  if (mode === "Road" && !input.vehicleNumber) {
    throw new ServiceError("Vehicle number is required for road transport.", 400);
  }
  if (!input.distanceKm || input.distanceKm <= 0) {
    throw new ServiceError("Enter an approximate transport distance greater than zero.", 400);
  }
  for (const pin of [input.originPinCode, input.destinationPinCode]) {
    if (pin && !/^[1-9][0-9]{5}$/.test(pin)) {
      throw new ServiceError("Origin and destination PIN codes must be 6 digits.", 400);
    }
  }
  if (input.transporterGstin && !/^[0-9A-Z]{15}$/.test(input.transporterGstin.toUpperCase())) {
    throw new ServiceError("Transporter GSTIN must contain 15 alphanumeric characters.", 400);
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data: invoice, error: invErr } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", input.invoiceId)
      .eq("company_id", session.companyId)
      .limit(1)
      .maybeSingle();

    if (invErr) throw new ServiceError(invErr.message, 400);
    if (!invoice) throw new ServiceError("Invoice not found.", 404);
    if (invoice.status !== "issued") {
      throw new ServiceError("A demo E-Way Bill can only be generated for an issued invoice.", 409);
    }

    const { data: existing } = await supabase
      .from("eway_bills")
      .select("id, demo_reference, status")
      .eq("invoice_id", input.invoiceId)
      .limit(1)
      .maybeSingle();

    if (existing) {
      if (existing.status !== "demo_cancelled") {
        return { id: existing.id, demoReference: existing.demo_reference, existing: true };
      }
      throw new ServiceError("The demo E-Way Bill for this invoice was cancelled.", 409);
    }

    const { data: items } = await supabase
      .from("invoice_items")
      .select("*")
      .eq("invoice_id", input.invoiceId)
      .order("line_no", { ascending: true });

    const snapshot = (invoice.company_snapshot ?? {}) as Record<string, any>;
    const provider = getEwayProvider(process.env.EWAY_MODE || "demo");

    const result = await provider.generate({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      invoiceDate: invoice.invoice_date,
      customerName: invoice.customer_name,
      customerGstin: invoice.customer_gstin || "",
      customerAddress: invoice.shipping_address || invoice.billing_address || "",
      customerState: invoice.shipping_state || invoice.billing_state || "",
      customerPin: invoice.shipping_pin_code || invoice.billing_pin_code || "",
      supplierName: session.companyName,
      supplierGstin: snapshot.gstin || session.settings.gstin || "",
      supplierAddress: [
        snapshot.address_line1 || session.settings.address_line1,
        snapshot.address_line2 || session.settings.address_line2,
        snapshot.city || session.settings.city,
        snapshot.state || session.settings.state,
        snapshot.pin_code || session.settings.pin_code,
      ]
        .filter(Boolean)
        .join(", "),
      supplierState: snapshot.state || session.settings.state,
      placeOfSupply: invoice.place_of_supply || "",
      supplyType: invoice.supply_type === "intra" ? "Intra-State" : "Inter-State",
      taxableTotal: d(invoice.taxable_total).toFixed(2),
      gstTotal: d(invoice.gst_total).toFixed(2),
      grandTotal: d(invoice.grand_total).toFixed(2),
      items: (items ?? []).map((item: any) => ({
        description: item.description,
        hsnCode: item.hsn_code,
        quantity: d(item.quantity).toFixed(2),
        unit: item.unit,
        taxableAmount: d(item.taxable_amount).toFixed(2),
        gstRate: d(item.gst_rate).toFixed(2),
        gstAmount: d(item.gst_amount).toFixed(2),
      })),
      transport: {
        mode,
        transporterName: input.transporterName,
        transporterId: input.transporterId || "",
        transporterGstin: input.transporterGstin || "",
        vehicleNumber: input.vehicleNumber || "",
        vehicleType: input.vehicleType || "",
        distanceKm: Number(input.distanceKm),
        lrNumber: input.lrNumber || "",
        transportDocumentNo: input.transportDocumentNo || "",
        transportDocumentDate: input.transportDocumentDate || "",
        dispatchLocation: input.dispatchLocation || "",
        deliveryLocation: input.deliveryLocation || "",
        originPinCode: input.originPinCode || "",
        destinationPinCode: input.destinationPinCode || "",
      },
    });

    const { data: rpcData, error: rpcErr } = await supabase.rpc("rpc_generate_eway_bill", {
      p_payload: {
        invoiceId: input.invoiceId,
        demoReference: result.reference,
        transportMode: mode,
        transporterName: input.transporterName,
        transporterId: input.transporterId || null,
        transporterGstin: input.transporterGstin || null,
        vehicleNumber: input.vehicleNumber || null,
        vehicleType: input.vehicleType || null,
        distanceKm: Number(input.distanceKm),
        lrNumber: input.lrNumber || null,
        transportDocumentNo: input.transportDocumentNo || null,
        transportDocumentDate: input.transportDocumentDate || null,
        dispatchLocation: input.dispatchLocation || null,
        deliveryLocation: input.deliveryLocation || null,
        originPinCode: input.originPinCode || null,
        destinationPinCode: input.destinationPinCode || null,
        transport: {
          mode,
          transporterName: input.transporterName,
          transporterId: input.transporterId || "",
          transporterGstin: input.transporterGstin || "",
          vehicleNumber: input.vehicleNumber || "",
          vehicleType: input.vehicleType || "",
          distanceKm: Number(input.distanceKm),
          lrNumber: input.lrNumber || "",
          transportDocumentNo: input.transportDocumentNo || "",
          transportDocumentDate: input.transportDocumentDate || "",
          dispatchLocation: input.dispatchLocation || "",
          deliveryLocation: input.deliveryLocation || "",
          originPinCode: input.originPinCode || "",
          destinationPinCode: input.destinationPinCode || "",
        },
        partA: result.partA,
        partB: result.partB,
        qrPayload: result.qrPayload,
        providerResponse: result.providerResponse,
      },
    });
    if (rpcErr) {
      const status = /not found/i.test(rpcErr.message) ? 404 : /cancelled|issued/i.test(rpcErr.message) ? 409 : 400;
      throw new ServiceError(rpcErr.message, status);
    }
    return {
      id: String(rpcData?.id),
      demoReference: String(rpcData?.demoReference ?? result.reference),
      existing: Boolean(rpcData?.existing),
    };
  }

  return transaction(async (tx) => {
    const invoices = await tx.query<any>(
      `select i.*, p.full_name as created_by_name
         from invoices i left join profiles p on p.id=i.created_by
        where i.id=$1 and i.company_id=$2 limit 1 for update of i`,
      [input.invoiceId, session.companyId],
    );
    const invoice = invoices[0];
    if (!invoice) throw new ServiceError("Invoice not found.", 404);
    if (invoice.status !== "issued") {
      throw new ServiceError("A demo E-Way Bill can only be generated for an issued invoice.", 409);
    }
    if (invoice.status === "cancelled") {
      throw new ServiceError("Cancelled invoices cannot generate an E-Way Bill.", 409);
    }

    const existing = await tx.query<any>(
      `select id, demo_reference, status from eway_bills where invoice_id=$1 limit 1`,
      [input.invoiceId],
    );

    if (existing[0]) {
      if (existing[0].status !== "demo_cancelled") {
        return { id: existing[0].id, demoReference: existing[0].demo_reference, existing: true };
      }
      throw new ServiceError("The demo E-Way Bill for this invoice was cancelled.", 409);
    }

    const items = await tx.query<any>(
      `select * from invoice_items where invoice_id=$1 order by line_no asc`,
      [input.invoiceId],
    );

    const snapshot = (invoice.company_snapshot ?? {}) as Record<string, any>;
    const provider = getEwayProvider(process.env.EWAY_MODE || "demo");

    const result = await provider.generate({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      invoiceDate: invoice.invoice_date,
      customerName: invoice.customer_name,
      customerGstin: invoice.customer_gstin || "",
      customerAddress: invoice.shipping_address || invoice.billing_address || "",
      customerState: invoice.shipping_state || invoice.billing_state || "",
      customerPin: invoice.shipping_pin_code || invoice.billing_pin_code || "",
      supplierName: session.companyName,
      supplierGstin: snapshot.gstin || session.settings.gstin || "",
      supplierAddress: [
        snapshot.address_line1 || session.settings.address_line1,
        snapshot.address_line2 || session.settings.address_line2,
        snapshot.city || session.settings.city,
        snapshot.state || session.settings.state,
        snapshot.pin_code || session.settings.pin_code,
      ]
        .filter(Boolean)
        .join(", "),
      supplierState: snapshot.state || session.settings.state,
      placeOfSupply: invoice.place_of_supply || "",
      supplyType: invoice.supply_type === "intra" ? "Intra-State" : "Inter-State",
      taxableTotal: d(invoice.taxable_total).toFixed(2),
      gstTotal: d(invoice.gst_total).toFixed(2),
      grandTotal: d(invoice.grand_total).toFixed(2),
      items: items.map((item: any) => ({
        description: item.description,
        hsnCode: item.hsn_code,
        quantity: d(item.quantity).toFixed(2),
        unit: item.unit,
        taxableAmount: d(item.taxable_amount).toFixed(2),
        gstRate: d(item.gst_rate).toFixed(2),
        gstAmount: d(item.gst_amount).toFixed(2),
      })),
      transport: {
        mode,
        transporterName: input.transporterName,
        transporterId: input.transporterId || "",
        transporterGstin: input.transporterGstin || "",
        vehicleNumber: input.vehicleNumber || "",
        vehicleType: input.vehicleType || "",
        distanceKm: Number(input.distanceKm),
        lrNumber: input.lrNumber || "",
        transportDocumentNo: input.transportDocumentNo || "",
        transportDocumentDate: input.transportDocumentDate || "",
        dispatchLocation: input.dispatchLocation || "",
        deliveryLocation: input.deliveryLocation || "",
        originPinCode: input.originPinCode || "",
        destinationPinCode: input.destinationPinCode || "",
      },
    });

    const rows = await tx.query<{ id: string }>(
      `insert into eway_bills (
        company_id, invoice_id, demo_reference, status, provider, transport_mode,
        transporter_name, transporter_id, transporter_gstin, vehicle_number, vehicle_type,
        distance_km, lr_number, transport_document_no, transport_document_date,
        dispatch_location, delivery_location, origin_pin_code, destination_pin_code,
        transport, part_a, part_b, qr_payload, provider_response, generated_at, generated_by
      ) values (
        $1,$2,$3,'demo_generated',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
        $19::jsonb,$20::jsonb,$21::jsonb,$22,$23::jsonb,now(),$24
      ) returning id`,
      [
        session.companyId,
        input.invoiceId,
        result.reference,
        provider.code,
        mode,
        input.transporterName,
        input.transporterId || null,
        input.transporterGstin || null,
        input.vehicleNumber || null,
        input.vehicleType || null,
        Number(input.distanceKm),
        input.lrNumber || null,
        input.transportDocumentNo || null,
        input.transportDocumentDate || null,
        input.dispatchLocation || null,
        input.deliveryLocation || null,
        input.originPinCode || null,
        input.destinationPinCode || null,
        JSON.stringify({
          mode,
          transporterName: input.transporterName,
          transporterId: input.transporterId || "",
          transporterGstin: input.transporterGstin || "",
          vehicleNumber: input.vehicleNumber || "",
          vehicleType: input.vehicleType || "",
          distanceKm: Number(input.distanceKm),
          lrNumber: input.lrNumber || "",
          transportDocumentNo: input.transportDocumentNo || "",
          transportDocumentDate: input.transportDocumentDate || "",
          dispatchLocation: input.dispatchLocation || "",
          deliveryLocation: input.deliveryLocation || "",
          originPinCode: input.originPinCode || "",
          destinationPinCode: input.destinationPinCode || "",
        }),
        JSON.stringify(result.partA),
        JSON.stringify(result.partB),
        result.qrPayload,
        JSON.stringify(result.providerResponse),
        session.user.id,
      ],
    );

    await tx.query(
      `update invoices set eway_status='demo_generated', updated_at=now()
        where id=$1 and company_id=$2`,
      [input.invoiceId, session.companyId],
    );

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "eway.demo_generated",
      entityType: "eway_bill",
      entityId: rows[0].id,
      details: { reference: result.reference, invoiceNumber: invoice.invoice_number },
    });

    return { id: rows[0].id, demoReference: result.reference, existing: false };
  });
}

export async function cancelDemoEway(session: Session, ewayId: string, reason: string) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("rpc_cancel_eway_bill", {
      p_eway_id: ewayId,
      p_reason: reason.trim() || "Cancelled by administrator",
    });
    if (error) {
      const status = /not found/i.test(error.message) ? 404 : 400;
      throw new ServiceError(error.message, status);
    }
    return { ok: true };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{ id: string; invoice_id: string; demo_reference: string }>(
      `select id, invoice_id, demo_reference from eway_bills where id=$1 and company_id=$2 limit 1 for update`,
      [ewayId, session.companyId],
    );
    const eway = rows[0];
    if (!eway) throw new ServiceError("Demo E-Way Bill not found.", 404);

    await tx.query(
      `update eway_bills set status='demo_cancelled', cancelled_at=now(), cancel_reason=$3, updated_at=now()
        where id=$1 and company_id=$2`,
      [ewayId, session.companyId, reason.trim() || "Cancelled by administrator"],
    );
    await tx.query(
      `update invoices set eway_status='demo_cancelled', updated_at=now() where id=$1 and company_id=$2`,
      [eway.invoice_id, session.companyId],
    );
    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "eway.demo_cancelled",
      entityType: "eway_bill",
      entityId: ewayId,
      details: { reference: eway.demo_reference, reason: reason.trim() },
    });
    return { ok: true };
  });
}
