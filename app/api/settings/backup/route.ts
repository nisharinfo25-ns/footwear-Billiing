import { NextResponse } from "next/server";
import { adminOnly, apiSession, handleApiError } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const denied = adminOnly(auth.session);
  if (denied) return denied;

  try {
    const supabase = await createSupabaseServerClient();
    const companyId = auth.session.companyId;
    const [company, products, variants, customers, invoices, payments, expenses] = await Promise.all([
      supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
      supabase.from("products").select("*").eq("company_id", companyId).limit(5000),
      supabase.from("product_variants").select("*").eq("company_id", companyId).limit(10000),
      supabase.from("customers").select("*").eq("company_id", companyId).limit(5000),
      supabase.from("invoices").select("*, invoice_items(*)").eq("company_id", companyId).limit(5000),
      supabase.from("payments").select("*").eq("company_id", companyId).limit(5000),
      supabase.from("expenses").select("*").eq("company_id", companyId).limit(5000),
    ]);

    const backup = {
      exportedAt: new Date().toISOString(),
      companyId,
      company: company.data ?? null,
      products: products.data ?? [],
      product_variants: variants.data ?? [],
      customers: customers.data ?? [],
      invoices: invoices.data ?? [],
      payments: payments.data ?? [],
      expenses: expenses.data ?? [],
    };

    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="footwear-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
