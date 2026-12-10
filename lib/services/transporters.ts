import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import type { z } from "zod";
import type { transporterInputSchema } from "@/lib/schemas";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type TransporterInput = z.infer<typeof transporterInputSchema>;

export async function saveTransporter(session: Session, input: TransporterInput) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    let transporterId = input.id || null;

    if (transporterId) {
      const { data: existing } = await supabase
        .from("transporters")
        .select("id")
        .eq("id", transporterId)
        .eq("company_id", session.companyId)
        .limit(1)
        .maybeSingle();
      if (!existing) throw new ServiceError("Transporter not found.", 404);
    }

    const { data: dupRows } = await supabase
      .from("transporters")
      .select("id")
      .eq("company_id", session.companyId)
      .ilike("name", input.name.trim())
      .limit(5);
    const duplicate = (dupRows ?? []).find((r) => r.id !== (transporterId ?? ""));
    if (duplicate) {
      throw new ServiceError(`A transporter named "${input.name}" already exists.`, 409);
    }

    const rowData = {
      company_id: session.companyId,
      name: input.name.trim(),
      transporter_id: input.transporterId || null,
      gstin: input.gstin ? input.gstin.toUpperCase() : null,
      phone: input.phone || null,
      address: input.address || null,
      notes: input.notes || null,
      active: input.active,
    };

    if (transporterId) {
      const { error } = await supabase
        .from("transporters")
        .update(rowData)
        .eq("id", transporterId)
        .eq("company_id", session.companyId);
      if (error) throw new ServiceError(error.message, 400);
    } else {
      const { data: inserted, error } = await supabase
        .from("transporters")
        .insert(rowData)
        .select("id")
        .single();
      if (error || !inserted) throw new ServiceError(error?.message ?? "Could not save transporter.", 400);
      transporterId = inserted.id;
    }

    const vehicles = (input.vehicles ?? []).map((v) => v.trim().toUpperCase()).filter(Boolean);
    await supabase
      .from("vehicles")
      .delete()
      .eq("company_id", session.companyId)
      .eq("transporter_id", transporterId);

    if (vehicles.length > 0 && transporterId) {
      await supabase.from("vehicles").upsert(
        vehicles.map((vehicle_number) => ({
          company_id: session.companyId,
          transporter_id: transporterId,
          vehicle_number,
        })),
        { ignoreDuplicates: true },
      );
    }

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: input.id ? "transporter.updated" : "transporter.created",
      entity_type: "transporter",
      entity_id: transporterId,
      details: { name: input.name, vehicles: vehicles.length },
    });

    return { id: transporterId! };
  }

  return transaction(async (tx) => {
    let transporterId = input.id || null;

    if (transporterId) {
      const rows = await tx.query<{ id: string }>(
        `select id from transporters where id=$1 and company_id=$2 limit 1`,
        [transporterId, session.companyId],
      );
      if (!rows[0]) throw new ServiceError("Transporter not found.", 404);
    }

    const duplicate = await tx.query<{ id: string }>(
      `select id from transporters where company_id=$1 and lower(name)=lower($2)
        and ($3::uuid is null or id <> $3::uuid) limit 1`,
      [session.companyId, input.name, transporterId],
    );
    if (duplicate[0]) {
      throw new ServiceError(`A transporter named "${input.name}" already exists.`, 409);
    }

    const values = [
      input.name,
      input.transporterId || null,
      input.gstin || null,
      input.phone || null,
      input.address || null,
      input.notes || null,
      input.active,
    ];

    if (transporterId) {
      await tx.query(
        `update transporters set name=$2, transporter_id=$3, gstin=$4, phone=$5, address=$6,
          notes=$7, active=$8, updated_at=now() where id=$1 and company_id=$9`,
        [transporterId, ...values, session.companyId],
      );
    } else {
      const rows = await tx.query<{ id: string }>(
        `insert into transporters (name, transporter_id, gstin, phone, address, notes, active, company_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [...values, session.companyId],
      );
      transporterId = rows[0].id;
    }

    const vehicles = (input.vehicles ?? []).map((v) => v.trim().toUpperCase()).filter(Boolean);
    for (const vehicle of vehicles) {
      await tx.query(
        `insert into vehicles (company_id, transporter_id, vehicle_number)
         values ($1,$2,$3) on conflict do nothing`,
        [session.companyId, transporterId, vehicle],
      );
    }
    if (vehicles.length) {
      await tx.query(
        `delete from vehicles where company_id=$1 and transporter_id=$2
          and lower(vehicle_number) <> all($3::text[])`,
        [session.companyId, transporterId, vehicles.map((v) => v.toLowerCase())],
      );
    } else {
      await tx.query(`delete from vehicles where company_id=$1 and transporter_id=$2`, [
        session.companyId,
        transporterId,
      ]);
    }

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: input.id ? "transporter.updated" : "transporter.created",
      entityType: "transporter",
      entityId: transporterId,
      details: { name: input.name, vehicles: vehicles.length },
    });

    return { id: transporterId };
  });
}

export async function setTransporterActive(session: Session, transporterId: string, active: boolean) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("transporters")
      .update({ active })
      .eq("id", transporterId)
      .eq("company_id", session.companyId)
      .select("id")
      .maybeSingle();
    if (error) throw new ServiceError(error.message, 400);
    if (!data) throw new ServiceError("Transporter not found.", 404);

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: active ? "transporter.activated" : "transporter.deactivated",
      entity_type: "transporter",
      entity_id: transporterId,
    });
    return { ok: true };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `update transporters set active=$3, updated_at=now() where id=$1 and company_id=$2 returning id`,
      [transporterId, session.companyId, active],
    );
    if (!rows[0]) throw new ServiceError("Transporter not found.", 404);
    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: active ? "transporter.activated" : "transporter.deactivated",
      entityType: "transporter",
      entityId: transporterId,
    });
    return { ok: true };
  });
}
