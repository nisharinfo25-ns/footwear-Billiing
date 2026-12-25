import { getSession } from "@/lib/auth/session";
import { query } from "@/lib/db";
import { BillingWorkspace, type BillingInitialDraft } from "@/components/billing/billing-workspace";
import { getInvoiceFull, getNextInvoicePreview } from "@/lib/services/invoices";
import { INDIAN_STATES } from "@/lib/constants";
import { toISODateInput } from "@/lib/dates";
import type { Invoice } from "@/lib/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "New Billing" };

type CustomerRow = {
  id: string;
  name: string;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  billing_address: string | null;
  shipping_address: string | null;
  state: string | null;
  state_code: string | null;
  pin_code: string | null;
};

type TransporterRow = {
  id: string;
  name: string;
  transporter_id: string | null;
  gstin: string | null;
  phone: string | null;
  vehicles: string[] | null;
};

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string; tab?: string; customerId?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;
  const search = await searchParams;

  let customers: CustomerRow[] = [];
  let transporters: TransporterRow[] = [];
  let recentSales: any[] = [];
  let draftsList: any[] = [];
  let nextNumber: Awaited<ReturnType<typeof getNextInvoicePreview>>;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [custRes, transRes, nextRes, salesRes, draftRes, dueRes] = await Promise.all([
      supabase
        .from("customers")
        .select("id, name, gstin, phone, email, billing_address, shipping_address, state, state_code, pin_code, opening_balance")
        .eq("company_id", companyId)
        .eq("active", true)
        .order("name", { ascending: true })
        .limit(300),
      supabase
        .from("transporters")
        .select("id, name, transporter_id, gstin, phone, vehicles(vehicle_number, active)")
        .eq("company_id", companyId)
        .eq("active", true)
        .order("name", { ascending: true })
        .limit(150),
      getNextInvoicePreview(companyId, session.settings),
      supabase
        .from("invoices")
        .select("id, invoice_number, invoice_date, customer_id, customer_name, customer_phone, customer_gstin, supply_type, payment_type, payment_status, status, subtotal, gst_total, grand_total, amount_received, balance_due, notes, created_at")
        .eq("company_id", companyId)
        .neq("status", "draft")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("invoices")
        .select("id, invoice_number, invoice_date, customer_id, customer_name, customer_phone, customer_gstin, supply_type, payment_type, payment_status, status, subtotal, gst_total, grand_total, amount_received, balance_due, notes, created_at")
        .eq("company_id", companyId)
        .eq("status", "draft")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("invoices")
        .select("customer_id, balance_due")
        .eq("company_id", companyId)
        .eq("status", "issued")
        .gt("balance_due", 0)
        .limit(1000),
    ]);
    const dueMap = new Map<string, number>();
    for (const r of dueRes.data ?? []) {
      if (r.customer_id) dueMap.set(r.customer_id, (dueMap.get(r.customer_id) ?? 0) + Number(r.balance_due ?? 0));
    }
    customers = (custRes.data ?? []).map((c: any) => ({
      ...c,
      outstanding: (dueMap.get(c.id) ?? 0) + Number(c.opening_balance ?? 0),
    })) as any[];
    transporters = (transRes.data ?? []).map((t: any) => ({
      id: t.id,
      name: t.name,
      transporter_id: t.transporter_id,
      gstin: t.gstin,
      phone: t.phone,
      vehicles: (t.vehicles ?? [])
        .filter((v: any) => v.active !== false)
        .map((v: any) => v.vehicle_number)
        .sort(),
    }));
    nextNumber = nextRes;
    recentSales = salesRes.data ?? [];
    draftsList = draftRes.data ?? [];
  } else {
    [customers, transporters, nextNumber] = await Promise.all([
      query<CustomerRow>(
        `select id, name, gstin, phone, email, billing_address, shipping_address, state, state_code, pin_code
           from customers where company_id=$1 and active=true order by name asc limit 500`,
        [companyId],
      ),
      query<TransporterRow>(
        `select t.id, t.name, t.transporter_id, t.gstin, t.phone,
                coalesce((select json_agg(v.vehicle_number order by v.vehicle_number)
                            from vehicles v where v.transporter_id=t.id and v.active=true), '[]'::json) as vehicles
           from transporters t
          where t.company_id=$1 and t.active=true order by t.name asc limit 200`,
        [companyId],
      ),
      getNextInvoicePreview(companyId, session.settings),
    ]);
  }

  let draft: BillingInitialDraft | null = null;
  if (search.draft) {
    const raw = await getInvoiceFull(companyId, search.draft);
    const invoice = raw as unknown as Invoice | null;
    if (invoice && invoice.status === "draft") {
      const transport = (invoice.transport ?? {}) as Record<string, unknown>;
      const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));
      draft = {
        id: invoice.id,
        idempotencyKey: invoice.idempotency_key,
        invoiceDate: toISODateInput(invoice.invoice_date),
        customer: {
          id: invoice.customer_id,
          name: invoice.customer_name,
          gstin: invoice.customer_gstin ?? "",
          phone: invoice.customer_phone ?? "",
          email: invoice.customer_email ?? "",
          billingAddress: invoice.billing_address ?? "",
          shippingAddress: invoice.shipping_address ?? "",
          state: invoice.billing_state ?? "",
          stateCode: invoice.billing_state_code ?? "",
          pin: invoice.billing_pin_code ?? "",
        },
        placeOfSupplyCode: invoice.place_of_supply_code ?? session.settings.state_code,
        paymentType: invoice.payment_type,
        amountReceived: String(invoice.amount_received ?? 0),
        additionalCharges: String(invoice.additional_charges ?? 0),
        additionalChargesLabel: invoice.additional_charges_label ?? "Freight / Other Charges",
        notes: invoice.notes ?? "",
        ewayPlan: "not_required",
        transport: {
          transporterId: text(transport.transporter_id),
          transporterName: text(transport.transporter_name),
        },
        lines: (invoice.items ?? []).map((item: any, index: number) => ({
          key: `${item.id ?? index}-draft`,
          productId: item.product_id,
          variantId: item.variant_id,
          name: item.description,
          article: item.article_number,
          hsn: item.hsn_code,
          size: item.size,
          colour: item.colour,
          mrp: String(item.mrp ?? 0),
          qty: String(item.quantity ?? 0),
          unit: item.unit,
          rate: String(item.rate ?? 0),
          discount: String(item.discount_percent ?? 0),
          gst: String(item.gst_rate ?? 0),
          stock: null,
          sizeAllocations: Array.isArray(item.size_allocations) ? item.size_allocations : [],
        })),
      };
    }
  }

  const companyStateName =
    INDIAN_STATES.find((state) => state.code === session.settings.state_code)?.name ?? "Tamil Nadu";
  const companyConfigured = Boolean(
    session.companyName &&
      session.companyName !== "Not configured" &&
      session.settings.gstin &&
      session.settings.gstin.trim().length > 0,
  );

  return (
    <BillingWorkspace
      companyName={session.companyName}
      companyStateCode={session.settings.state_code}
      companyStateName={companyStateName}
      companyCity={session.settings.city}
      companyPin={session.settings.pin_code}
      companyConfigured={companyConfigured}
      isAdmin={session.user.role === "admin"}
      isDemo={session.company.is_demo}
      units={{ box: session.settings.units?.box, carton: session.settings.units?.carton }}
      customers={customers}
      transporters={transporters.map((row) => ({
        ...row,
        vehicles: Array.isArray(row.vehicles) ? row.vehicles : [],
      }))}
      nextNumber={{ formatted: nextNumber.formatted, financialYear: nextNumber.financialYear }}
      draft={draft}
      initialTab={(search.tab as any) === "drafts" || (search.tab as any) === "history" ? (search.tab as any) : "sales"}
      initialCustomerId={search.customerId ?? null}
      initialSales={recentSales}
      initialDrafts={draftsList}
    />
  );
}

