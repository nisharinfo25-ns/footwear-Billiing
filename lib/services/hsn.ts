import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type HsnInput = {
  id?: string | null;
  hsnCode: string;
  chapter?: string;
  description?: string;
  gstRate: number;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  valueFrom?: number | null;
  valueTo?: number | null;
  notes?: string;
  active?: boolean;
};

export async function saveHsnRate(session: Session, input: HsnInput) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    let id = input.id || null;
    if (id) {
      const { data: existing } = await supabase
        .from("hsn_tax_rates")
        .select("id")
        .eq("id", id)
        .eq("company_id", session.companyId)
        .limit(1)
        .maybeSingle();
      if (!existing) throw new ServiceError("HSN rate not found.", 404);
    }

    const effectiveFrom = input.effectiveFrom || new Date().toISOString().slice(0, 10);
    const rowData = {
      company_id: session.companyId,
      hsn_code: input.hsnCode,
      chapter: input.chapter || input.hsnCode.slice(0, 2) || null,
      description: input.description || null,
      gst_rate: Number(d(input.gstRate).toFixed(2)),
      effective_from: effectiveFrom,
      effective_to: input.effectiveTo || null,
      value_from:
        input.valueFrom === null || input.valueFrom === undefined ? null : Number(d(input.valueFrom).toFixed(2)),
      value_to: input.valueTo === null || input.valueTo === undefined ? null : Number(d(input.valueTo).toFixed(2)),
      notes: input.notes || "Illustrative rate. Verify the current notified rate before use.",
      active: input.active ?? true,
    };

    if (id) {
      const { error } = await supabase
        .from("hsn_tax_rates")
        .update(rowData)
        .eq("id", id)
        .eq("company_id", session.companyId);
      if (error) throw new ServiceError(error.message, 400);
    } else {
      const { data: inserted, error } = await supabase
        .from("hsn_tax_rates")
        .insert(rowData)
        .select("id")
        .single();
      if (error || !inserted) throw new ServiceError(error?.message ?? "Could not save HSN rate.", 400);
      id = inserted.id;
    }

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: input.id ? "hsn.updated" : "hsn.created",
      entity_type: "hsn_tax_rate",
      entity_id: id,
      details: { hsnCode: input.hsnCode, gstRate: input.gstRate },
    });

    return { id: id! };
  }

  return transaction(async (tx) => {
    let id = input.id || null;
    if (id) {
      const rows = await tx.query<{ id: string }>(
        `select id from hsn_tax_rates where id=$1 and company_id=$2 limit 1`,
        [id, session.companyId],
      );
      if (!rows[0]) throw new ServiceError("HSN rate not found.", 404);
    }

    const effectiveFrom = input.effectiveFrom || new Date().toISOString().slice(0, 10);
    const values = [
      input.hsnCode,
      input.chapter || input.hsnCode.slice(0, 2) || null,
      input.description || null,
      d(input.gstRate).toFixed(2),
      effectiveFrom,
      input.effectiveTo || null,
      input.valueFrom === null || input.valueFrom === undefined ? null : d(input.valueFrom).toFixed(2),
      input.valueTo === null || input.valueTo === undefined ? null : d(input.valueTo).toFixed(2),
      input.notes || "Illustrative rate. Verify the current notified rate before use.",
      input.active ?? true,
    ];

    if (id) {
      await tx.query(
        `update hsn_tax_rates set hsn_code=$2, chapter=$3, description=$4, gst_rate=$5,
          effective_from=$6, effective_to=$7, value_from=$8, value_to=$9, notes=$10,
          active=$11, updated_at=now() where id=$1 and company_id=$12`,
        [id, ...values, session.companyId],
      );
    } else {
      const rows = await tx.query<{ id: string }>(
        `insert into hsn_tax_rates (hsn_code, chapter, description, gst_rate, effective_from,
          effective_to, value_from, value_to, notes, active, company_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [...values, session.companyId],
      );
      id = rows[0].id;
    }

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: input.id ? "hsn.updated" : "hsn.created",
      entityType: "hsn_tax_rate",
      entityId: id,
      details: { hsnCode: input.hsnCode, gstRate: input.gstRate },
    });

    return { id };
  });
}
