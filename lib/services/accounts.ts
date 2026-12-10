import { transaction } from "@/lib/db";
import type { Session } from "@/lib/types";
import { ServiceError } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { d, paymentStatusFor, round2 } from "@/lib/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ManualPaymentInput = {
  invoiceId?: string | null;
  customerId?: string | null;
  amount: number;
  method: "cash" | "upi" | "bank" | "card" | "cheque" | "adjustment";
  reference?: string;
  paidAt: string;
  notes?: string;
};

export async function addManualPayment(session: Session, input: ManualPaymentInput) {
  const amount = d(input.amount);
  if (amount.lessThanOrEqualTo(0)) throw new ServiceError("Payment amount must be greater than zero.", 400);

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("rpc_record_payment", {
      p_payload: {
        invoiceId: input.invoiceId || null,
        customerId: input.customerId || null,
        amount: Number(amount.toFixed(2)),
        method: input.method,
        reference: input.reference || null,
        paidAt: input.paidAt,
        notes: input.notes || null,
      },
    });
    if (error) {
      const status = /not found/i.test(error.message) ? 404 : /outstanding|issued/i.test(error.message) ? 409 : 400;
      throw new ServiceError(error.message, status);
    }
    return { id: String(data?.id) };
  }

  return transaction(async (tx) => {
    let customerId = input.customerId || null;
    let invoice: {
      id: string;
      grand_total: string;
      amount_received: string;
      balance_due: string;
      payment_type: string;
      customer_id: string | null;
      status: string;
    } | null = null;

    if (input.invoiceId) {
      const rows = await tx.query<any>(
        `select id, grand_total, amount_received, balance_due, payment_type, customer_id, status
           from invoices where id=$1 and company_id=$2 limit 1 for update`,
        [input.invoiceId, session.companyId],
      );
      invoice = rows[0] ?? null;
      if (!invoice) throw new ServiceError("Invoice not found.", 404);
      if (invoice.status !== "issued") {
        throw new ServiceError("Payments can only be recorded against issued invoices.", 409);
      }
      const due = d(invoice.balance_due);
      if (amount.greaterThan(due.plus("0.01"))) {
        throw new ServiceError(`The outstanding balance on this invoice is ₹${due.toFixed(2)}.`, 409);
      }
      if (!customerId) customerId = invoice.customer_id;
    }

    if (customerId) {
      const customer = await tx.query<{ id: string }>(
        `select id from customers where id=$1 and company_id=$2 limit 1`,
        [customerId, session.companyId],
      );
      if (!customer[0]) throw new ServiceError("Customer not found.", 404);
    }

    const rows = await tx.query<{ id: string }>(
      `insert into payments
        (company_id, invoice_id, customer_id, amount, method, reference, paid_at, source, notes, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,'manual',$8,$9) returning id`,
      [
        session.companyId,
        input.invoiceId || null,
        customerId,
        amount.toFixed(2),
        input.method,
        input.reference || null,
        input.paidAt,
        input.notes || null,
        session.user.id,
      ],
    );

    if (invoice) {
      const received = round2(d(invoice.amount_received).plus(amount));
      const balance = round2(d(invoice.grand_total).minus(received));
      const status = paymentStatusFor(invoice.grand_total, received, invoice.payment_type);
      await tx.query(
        `update invoices set amount_received=$3, balance_due=$4, payment_status=$5, updated_at=now()
          where id=$1 and company_id=$2`,
        [invoice.id, session.companyId, received.toFixed(2), balance.toFixed(2), status],
      );
    }

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "payment.recorded",
      entityType: "payment",
      entityId: rows[0].id,
      details: { amount: amount.toFixed(2), method: input.method, invoiceId: input.invoiceId || null },
    });

    return { id: rows[0].id };
  });
}

export type ExpenseInput = {
  expenseDate: string;
  category: string;
  description: string;
  amount: number;
  method: string;
  reference?: string;
  notes?: string;
};

export async function addExpense(session: Session, input: ExpenseInput) {
  const amount = d(input.amount);
  if (amount.lessThanOrEqualTo(0)) throw new ServiceError("Expense amount must be greater than zero.", 400);
  if (!input.description.trim()) throw new ServiceError("Enter an expense description.", 400);
  if (!["cash", "upi", "bank", "card", "cheque", "adjustment"].includes(input.method)) {
    throw new ServiceError("Select a valid payment method.", 400);
  }

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("expenses")
      .insert({
        company_id: session.companyId,
        expense_date: input.expenseDate,
        category: input.category || "General",
        description: input.description.trim(),
        amount: Number(amount.toFixed(2)),
        method: input.method,
        reference: input.reference || null,
        notes: input.notes || null,
        created_by: session.user.id,
      })
      .select("id")
      .single();
    if (error || !data) throw new ServiceError(error?.message ?? "Could not record expense.", 400);

    await supabase.from("audit_logs").insert({
      company_id: session.companyId,
      actor_id: session.user.id,
      actor_name: session.user.name,
      action: "expense.recorded",
      entity_type: "expense",
      entity_id: data.id,
      details: { amount: amount.toFixed(2), category: input.category },
    });

    return { id: data.id };
  }

  return transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `insert into expenses
        (company_id, expense_date, category, description, amount, method, reference, notes, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [
        session.companyId,
        input.expenseDate,
        input.category || "General",
        input.description.trim(),
        amount.toFixed(2),
        input.method,
        input.reference || null,
        input.notes || null,
        session.user.id,
      ],
    );

    await writeAudit(tx.query, {
      companyId: session.companyId,
      actorId: session.user.id,
      actorName: session.user.name,
      action: "expense.recorded",
      entityType: "expense",
      entityId: rows[0].id,
      details: { amount: amount.toFixed(2), category: input.category },
    });

    return { id: rows[0].id };
  });
}
