import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import type { z } from "zod";
import type { customerInputSchema } from "@/lib/schemas";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type CustomerInput = z.infer<typeof customerInputSchema>;

export async function saveCustomer(session: Session, input: CustomerInput) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    let customerId = input.id || null;

    if (customerId) {
      const { data: existing } = await supabase
        .from("customers")
        .select("id")
        .eq("id", customerId)
        .eq("company_id", session.companyId)
        .limit(1)
        .maybeSingle();
      if (!existing) throw new ServiceError("Customer not found.", 404);
    }

    const { data: dupRows } = await supabase
      .from("customers")
      .select("id")
      .eq("company_id", session.companyId)
      .ilike("name", input.name.trim())
      .limit(5);
    const duplicate = (dupRows ?? []).find((r) => r.id !== (customerId ?? ""));
    if (duplicate) {
      throw new ServiceError(`A customer named "${input.name}" already exists.`, 409);
    }

    const rowData = {
      company_id: session.companyId,
      name: input.name.trim(),
      gstin: input.gstin ? input.gstin.toUpperCase() : null,
      phone: input.phone || null,
      email: input.email || null,
      billing_address: input.billingAddress || null,
      shipping_address: input.shippingAddress || input.billingAddress || null,
      state: input.state || null,
      state_code: input.stateCode || null,
      pin_code: input.pinCode || null,
      opening_balance: Number(d(input.openingBalance).toFixed(2)),
      credit_limit:
        input.creditLimit === null || input.creditLimit === undefined
          ? null
          : Number(d(input.creditLimit).toFixed(2)),
      notes: input.notes || null,
      active: input.active,
    };

    if (customerId) {
      const { error } = await supabase
        .from("customers")
        .update(rowData)
        .eq("id", customerId)
        .eq("company_id", session.companyId);
      if (error) throw new ServiceError(error.message, 400);
      await supabase
        .from("customer_addresses")
        .delete()
        .eq("customer_id", customerId)
        .eq("company_id", session.companyId);
    } else {
      const { data: inserted, error } = await supabase
        .from("customers")
        .insert(rowData)
        .select("id")
        .single();
      if (error || !inserted) throw new ServiceError(error?.message ?? "Could not save customer.", 400);
      customerId = inserted.id;
    }

    const addresses = input.addresses ?? [];
    if (addresses.length > 0 && customerId) {
      const { error: addrError } = await supabase.from("customer_addresses").insert(
        addresses.map((address) => ({
          company_id: session.companyId,
          customer_id: customerId,
          label: address.label || null,
          address: address.address || null,
          state: address.state || null,
          state_code: address.stateCode || null,
          pin_code: address.pinCode || null,
          is_default: Boolean(address.isDefault),
        })),
      );
      if (addrError) throw new ServiceError(addrError.message, 400);
    }

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: input.id ? "customer.updated" : "customer.created",
      entity_type: "customer",
      entity_id: customerId,
      details: { name: input.name, gstin: input.gstin || null },
    });

    return { id: customerId! };
  }

  return transaction(async (tx) => {
    let customerId = input.id || null;

    if (customerId) {
      const rows = await tx.query<{ id: string }>(
        `select id from customers where id=$1 and company_id=$2 limit 1`,
        [customerId, session.companyId],
      );
      if (!rows[0]) throw new ServiceError("Customer not found.", 404);
    }

    const duplicate = await tx.query<{ id: string }>(
      `select id from customers where company_id=$1 and lower(name)=lower($2)
        and ($3::uuid is null or id <> $3::uuid) limit 1`,
      [session.companyId, input.name, customerId],
    );
    if (duplicate[0]) {
      throw new ServiceError(`A customer named "${input.name}" already exists.`, 409);
    }

    const values = [
      input.name,
      input.gstin || null,
      input.phone || null,
      input.email || null,
      input.billingAddress || null,
      input.shippingAddress || input.billingAddress || null,
      input.state || null,
      input.stateCode || null,
      input.pinCode || null,
      d(input.openingBalance).toFixed(2),
      input.creditLimit === null || input.creditLimit === undefined ? null : d(input.creditLimit).toFixed(2),
      input.notes || null,
      input.active,
    ];

    if (customerId) {
      await tx.query(
        `update customers set name=$2, gstin=$3, phone=$4, email=$5, billing_address=$6,
          shipping_address=$7, state=$8, state_code=$9, pin_code=$10, opening_balance=$11,
          credit_limit=$12, notes=$13, active=$14, updated_at=now()
          where id=$1 and company_id=$15`,
        [customerId, ...values, session.companyId],
      );
      await tx.query(`delete from customer_addresses where customer_id=$1 and company_id=$2`, [
        customerId,
        session.companyId,
      ]);
    } else {
      const rows = await tx.query<{ id: string }>(
        `insert into customers (name, gstin, phone, email, billing_address, shipping_address,
          state, state_code, pin_code, opening_balance, credit_limit, notes, active, company_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
        [...values, session.companyId],
      );
      customerId = rows[0].id;
    }

    const addresses = input.addresses ?? [];
    for (const address of addresses) {
      await tx.query(
        `insert into customer_addresses
          (company_id, customer_id, label, address, state, state_code, pin_code, is_default)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          session.companyId,
          customerId,
          address.label || null,
          address.address || null,
          address.state || null,
          address.stateCode || null,
          address.pinCode || null,
          Boolean(address.isDefault),
        ],
      );
    }

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: input.id ? "customer.updated" : "customer.created",
      entityType: "customer",
      entityId: customerId,
      details: { name: input.name, gstin: input.gstin || null },
    });

    return { id: customerId };
  });
}

export async function setCustomerActive(session: Session, customerId: string, active: boolean) {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("customers")
      .update({ active })
      .eq("id", customerId)
      .eq("company_id", session.companyId)
      .select("id")
      .maybeSingle();
    if (error) throw new ServiceError(error.message, 400);
    if (!data) throw new ServiceError("Customer not found.", 404);

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: active ? "customer.activated" : "customer.deactivated",
      entity_type: "customer",
      entity_id: customerId,
    });
    return { ok: true };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `update customers set active=$3, updated_at=now() where id=$1 and company_id=$2 returning id`,
      [customerId, session.companyId, active],
    );
    if (!rows[0]) throw new ServiceError("Customer not found.", 404);
    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: active ? "customer.activated" : "customer.deactivated",
      entityType: "customer",
      entityId: customerId,
    });
    return { ok: true };
  });
}
