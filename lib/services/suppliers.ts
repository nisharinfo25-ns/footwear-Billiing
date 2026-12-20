import { ServiceError } from "@/lib/errors";
import { d } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/types";

export type SupplierInput = {
  id?: string | null;
  name: string;
  supplierCode?: string;
  gstin?: string;
  pan?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  state?: string;
  stateCode?: string;
  openingBalance?: number;
  paymentTerms?: string;
  bankName?: string;
  bankAccountNo?: string;
  ifscCode?: string;
  notes?: string;
  active?: boolean;
};

export async function saveSupplier(session: Session, input: SupplierInput) {
  if (!input.name || !input.name.trim()) {
    throw new ServiceError("Supplier name is required.", 400);
  }
  const supabase = await createSupabaseServerClient();
  const cleanName = input.name.trim();

  const { data: dupRows } = await supabase
    .from("suppliers")
    .select("id")
    .eq("company_id", session.companyId)
    .ilike("name", cleanName)
    .limit(5);
  const dup = (dupRows ?? []).find((r) => r.id !== (input.id ?? ""));
  if (dup) throw new ServiceError(`A supplier named "${cleanName}" already exists.`, 409);

  const row = {
    company_id: session.companyId,
    name: cleanName,
    supplier_code: input.supplierCode || null,
    gstin: input.gstin ? input.gstin.toUpperCase() : null,
    pan: input.pan ? input.pan.toUpperCase() : null,
    contact_person: input.contactPerson || null,
    phone: input.phone || null,
    email: input.email || null,
    address: input.address || null,
    state: input.state || null,
    state_code: input.stateCode || null,
    opening_balance: Number(d(input.openingBalance ?? 0).toFixed(2)),
    payment_terms: input.paymentTerms || null,
    bank_name: input.bankName || null,
    bank_account_no: input.bankAccountNo || null,
    ifsc_code: input.ifscCode ? input.ifscCode.toUpperCase() : null,
    notes: input.notes || null,
    active: input.active ?? true,
  };

  if (input.id) {
    const { data, error } = await supabase
      .from("suppliers")
      .update(row)
      .eq("id", input.id)
      .eq("company_id", session.companyId)
      .select("id")
      .single();
    if (error || !data) throw new ServiceError(error?.message ?? "Could not update supplier.", 400);
    return { id: data.id };
  }

  const { data, error } = await supabase.from("suppliers").insert(row).select("id").single();
  if (error || !data) throw new ServiceError(error?.message ?? "Could not create supplier.", 400);

  if (Number(row.opening_balance) > 0) {
    await supabase.from("supplier_ledger_entries").insert({
      company_id: session.companyId,
      supplier_id: data.id,
      entry_date: new Date().toISOString().slice(0, 10),
      entry_type: "opening",
      reference_no: "OPENING",
      description: "Opening Payable Balance",
      payable_increase: row.opening_balance,
      payable_reduction: 0,
      created_by: session.user.id,
    });
  }

  return { id: data.id };
}

export async function recordSupplierPayment(
  session: Session,
  input: {
    supplierId: string;
    purchaseId?: string | null;
    amount: number;
    method: string;
    reference?: string;
    paidAt: string;
    notes?: string;
    idempotencyKey?: string;
  },
) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_record_supplier_payment", {
    p_payload: {
      supplierId: input.supplierId,
      purchaseId: input.purchaseId || null,
      amount: Number(d(input.amount).toFixed(2)),
      method: input.method || "cash",
      reference: input.reference || null,
      paidAt: input.paidAt || new Date().toISOString().slice(0, 10),
      notes: input.notes || null,
      idempotencyKey: input.idempotencyKey || null,
    },
  });
  if (error) {
    const status = /not found/i.test(error.message) ? 404 : /balance|recorded/i.test(error.message) ? 409 : 400;
    throw new ServiceError(error.message, status);
  }
  return data as { id: string; duplicate: boolean };
}
