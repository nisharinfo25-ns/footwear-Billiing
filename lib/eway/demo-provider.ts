import crypto from "node:crypto";
import type { EwayGenerationContext, EwayGenerationResult, EwayProvider } from "@/lib/eway/types";

/**
 * Demonstration provider.
 *
 * No government / GSP API is called. The reference, response and QR payload are
 * internal demo artefacts and must never be treated as an official E-Way Bill.
 */
export const demoEwayProvider: EwayProvider = {
  code: "demo",
  label: "Demo provider (no government API)",
  async generate(context: EwayGenerationContext): Promise<EwayGenerationResult> {
    const date = new Date();
    const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(
      date.getDate(),
    ).padStart(2, "0")}`;
    const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
    const reference = `EWB-DEMO-${stamp}-${suffix}`;

    const partA = {
      type: "DEMO_PART_A",
      consignment: {
        supplier: {
          name: context.supplierName,
          gstin: context.supplierGstin,
          address: context.supplierAddress,
          state: context.supplierState,
        },
        recipient: {
          name: context.customerName,
          gstin: context.customerGstin,
          address: context.customerAddress,
          state: context.customerState,
          pin: context.customerPin,
        },
        invoiceNumber: context.invoiceNumber,
        invoiceDate: context.invoiceDate,
        placeOfSupply: context.placeOfSupply,
        supplyType: context.supplyType,
        items: context.items,
        taxableTotal: context.taxableTotal,
        gstTotal: context.gstTotal,
        invoiceValue: context.grandTotal,
      },
    };

    const partB = {
      type: "DEMO_PART_B",
      transport: context.transport,
    };

    const qrPayload = [
      "DEMO E-WAY BILL - NOT VALID FOR TRANSPORT",
      `Reference: ${reference}`,
      `Invoice: ${context.invoiceNumber}`,
      `Date: ${context.invoiceDate}`,
      `Value: INR ${context.grandTotal}`,
      "Generated in demonstration mode. No government API was contacted.",
    ].join(" | ");

    return {
      reference,
      qrPayload,
      partA,
      partB,
      providerResponse: {
        mode: "demo",
        demo_reference: reference,
        generated_at: date.toISOString(),
        message: "DEMO ONLY - NOT A GOVERNMENT E-WAY BILL",
        official_validity: null,
      },
    };
  },
};
