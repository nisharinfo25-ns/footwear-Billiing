import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import type { z } from "zod";
import type { settingsInputSchema } from "@/lib/schemas";
import { INDIAN_STATES } from "@/lib/constants";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SettingsInput = z.infer<typeof settingsInputSchema>;

export async function saveSettings(session: Session, input: SettingsInput) {
  const state = INDIAN_STATES.find((s) => s.code === input.stateCode);
  if (!state) throw new ServiceError("Select a valid Indian state.", 400);
  if (input.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(input.gstin.toUpperCase())) {
    throw new ServiceError("The GSTIN format is invalid. Use a 15-character GSTIN.", 400);
  }
  if (input.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(input.pan.toUpperCase())) {
    throw new ServiceError("The PAN format is invalid. Use a 10-character PAN (e.g. ABCDE1234F).", 400);
  }
  if (input.pinCode && !/^[1-9][0-9]{5}$/.test(input.pinCode)) {
    throw new ServiceError("The PIN code must be 6 digits.", 400);
  }

  const units = {
    ...(session.settings.units ?? { pairs: "pairs", box: "box", carton: "carton", box_factor: 12, carton_factor: 120 }),
    ...(input.units ?? {}),
  };
  const printPreferences = {
    ...(session.settings.print_preferences ?? {}),
    ...(input.printPreferences ?? {}),
    software_display_name: (input.softwareDisplayName ?? "").trim() || null,
    paper_size: "A4",
    eway_mode_demo: true,
  };

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const payload: Record<string, unknown> = {
      companyName: input.companyName,
      addressLine1: input.addressLine1 || null,
      addressLine2: input.addressLine2 || null,
      city: input.city || null,
      stateName: state.name,
      stateCode: state.code,
      pinCode: input.pinCode || null,
      gstin: input.gstin ? input.gstin.toUpperCase() : null,
      pan: input.pan ? input.pan.toUpperCase() : null,
      phone: input.phone || null,
      email: input.email || null,
      bankName: input.bankName || null,
      bankAccountNo: input.bankAccountNo || null,
      ifscCode: input.ifscCode ? input.ifscCode.toUpperCase() : null,
      branchName: input.branchName || null,
      invoicePrefix: (input.invoicePrefix || "INV").toUpperCase(),
      invoiceStartNumber: input.invoiceStartNumber || 1,
      financialYear: input.financialYear || "2026-27",
      terms: input.terms || null,
      invoiceNotes: input.invoiceNotes || null,
      lowStockThreshold: d(input.lowStockThreshold).toFixed(3),
      trackStock: input.trackStock,
      allowNegativeStock: input.allowNegativeStock,
      units,
      printPreferences,
    };
    if (input.logoUrl !== undefined) payload.logoUrl = input.logoUrl || null;
    if (input.signatureUrl !== undefined) payload.signatureUrl = input.signatureUrl || null;

    const { error } = await supabase.rpc("rpc_update_company_settings", { p_payload: payload });
    if (error) throw new ServiceError(error.message, 400);
    return { ok: true };
  }

  return transaction(async (tx) => {
    await tx.query(`update companies set name=$2, updated_at=now() where id=$1`, [
      session.companyId,
      input.companyName,
    ]);

    const current = await tx.query<any>(
      `select * from company_settings where company_id=$1 limit 1 for update`,
      [session.companyId],
    );

    const mergedUnits = {
      ...(current[0]?.units ?? { pairs: "pairs", box: "box", carton: "carton", box_factor: 12, carton_factor: 120 }),
      ...(input.units ?? {}),
    };
    const mergedPrint = {
      ...(current[0]?.print_preferences ?? {}),
      ...(input.printPreferences ?? {}),
      software_display_name: (input.softwareDisplayName ?? "").trim() || null,
      paper_size: "A4",
      eway_mode_demo: true,
    };

    const logoUrl = input.logoUrl === undefined ? current[0]?.logo_url ?? null : input.logoUrl || null;
    const signatureUrl =
      input.signatureUrl === undefined ? current[0]?.signature_url ?? null : input.signatureUrl || null;

    await tx.query(
      `update company_settings set
        logo_url=$2, signature_url=$3, address_line1=$4, address_line2=$5, city=$6, state=$7,
        state_code=$8, pin_code=$9, gstin=$10, pan=$11, phone=$12, email=$13, bank_name=$14,
        bank_account_no=$15, ifsc_code=$16, branch_name=$17, invoice_prefix=$18,
        invoice_start_number=$19, financial_year=$20, terms=$21, invoice_notes=$22,
        low_stock_threshold=$23, track_stock=$24, allow_negative_stock=$25, units=$26::jsonb,
        print_preferences=$27::jsonb, eway_mode='demo', updated_at=now()
       where company_id=$1`,
      [
        session.companyId,
        logoUrl,
        signatureUrl,
        input.addressLine1 || null,
        input.addressLine2 || null,
        input.city || null,
        state.name,
        state.code,
        input.pinCode || null,
        input.gstin ? input.gstin.toUpperCase() : null,
        input.pan ? input.pan.toUpperCase() : null,
        input.phone || null,
        input.email || null,
        input.bankName || null,
        input.bankAccountNo || null,
        input.ifscCode ? input.ifscCode.toUpperCase() : null,
        input.branchName || null,
        (input.invoicePrefix || "INV").toUpperCase(),
        input.invoiceStartNumber || 1,
        input.financialYear || "2026-27",
        input.terms || null,
        input.invoiceNotes || null,
        d(input.lowStockThreshold).toFixed(3),
        input.trackStock,
        input.allowNegativeStock,
        JSON.stringify(mergedUnits),
        JSON.stringify(mergedPrint),
      ],
    );

    await tx.query(
      `insert into invoice_sequences (company_id, financial_year, prefix, next_number)
       values ($1,$2,$3,$4) on conflict (company_id, financial_year, prefix) do nothing`,
      [session.companyId, input.financialYear, (input.invoicePrefix || "INV").toUpperCase(), input.invoiceStartNumber || 1],
    );

    await tx.query(
      `update invoice_sequences set next_number=$4, updated_at=now()
        where company_id=$1 and financial_year=$2 and prefix=$3
          and not exists (
            select 1 from invoices i
             where i.company_id=$1 and i.status='issued'
               and i.invoice_number like ($3 || '/' || $2 || '/%')
          )`,
      [session.companyId, input.financialYear, (input.invoicePrefix || "INV").toUpperCase(), input.invoiceStartNumber || 1],
    );

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "settings.updated",
      entityType: "company_settings",
      entityId: session.companyId,
      details: { companyName: input.companyName, prefix: input.invoicePrefix, financialYear: input.financialYear },
    });

    return { ok: true };
  });
}
