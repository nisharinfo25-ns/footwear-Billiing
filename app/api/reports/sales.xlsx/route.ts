import { NextResponse, type NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { apiSession, handleApiError } from "@/lib/api";
import { query } from "@/lib/db";
import { EWAY_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { escapeLike } from "@/lib/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const session = auth.session;
  const sp = request.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim();
  const status = sp.get("status") ?? "all";
  const payment = sp.get("payment") ?? "all";
  const eway = sp.get("eway") ?? "all";
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";

  const where: string[] = ["i.company_id=$1", "i.status <> 'draft'"];
  const values: unknown[] = [session.companyId];
  if (q) {
    values.push(`%${escapeLike(q)}%`);
    where.push(
      `(i.invoice_number ilike $${values.length} or i.customer_name ilike $${values.length} or coalesce(i.customer_gstin,'') ilike $${values.length} or coalesce(i.customer_phone,'') ilike $${values.length})`,
    );
  }
  if (status !== "all") {
    values.push(status);
    where.push(`i.status=$${values.length}`);
  }
  if (payment !== "all") {
    values.push(payment);
    where.push(`i.payment_status=$${values.length}`);
  }
  if (eway !== "all") {
    values.push(eway);
    where.push(`i.eway_status=$${values.length}`);
  }
  if (from) {
    values.push(from);
    where.push(`i.invoice_date >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    where.push(`i.invoice_date <= $${values.length}`);
  }

  try {
    type ExportRow = {
      invoice_number: string | null;
      invoice_date: string;
      status: string;
      customer_name: string;
      customer_gstin: string | null;
      customer_phone: string | null;
      supply_type: string;
      payment_type: string;
      subtotal: string | number;
      discount_total: string | number;
      taxable_total: string | number;
      cgst_total: string | number;
      sgst_total: string | number;
      igst_total: string | number;
      gst_total: string | number;
      additional_charges: string | number;
      round_off: string | number;
      grand_total: string | number;
      amount_received: string | number;
      balance_due: string | number;
      payment_status: string;
      eway_status: string;
      created_by_name: string | null;
    };

    let rows: ExportRow[] = [];

    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      const pageSize = 1000;
      for (let offset = 0; offset < 10000; offset += pageSize) {
        let req = supabase
          .from("invoices")
          .select(
            `invoice_number, invoice_date, status, customer_name, customer_gstin,
             customer_phone, supply_type, payment_type, subtotal, discount_total,
             taxable_total, cgst_total, sgst_total, igst_total, gst_total,
             additional_charges, round_off, grand_total, amount_received, balance_due,
             payment_status, eway_status, creator:profiles!invoices_created_by_fkey(full_name)`,
          )
          .eq("company_id", session.companyId)
          .neq("status", "draft")
          .order("invoice_date", { ascending: false })
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1);

        if (q) {
          const clean = q.replace(/[,%()]/g, " ").trim();
          if (clean) {
            req = req.or(
              `invoice_number.ilike.%${clean}%,customer_name.ilike.%${clean}%,customer_gstin.ilike.%${clean}%,customer_phone.ilike.%${clean}%`,
            );
          }
        }
        if (status !== "all") req = req.eq("status", status);
        if (payment !== "all") req = req.eq("payment_status", payment);
        if (eway !== "all") req = req.eq("eway_status", eway);
        if (from) req = req.gte("invoice_date", from);
        if (to) req = req.lte("invoice_date", to);

        const { data, error } = await req;
        if (error) throw new Error(error.message);
        const batch = (data ?? []).map((r: any) => ({
          ...r,
          created_by_name: r.creator?.full_name ?? null,
        }));
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
    } else {
      rows = await query<ExportRow>(
        `select i.invoice_number, i.invoice_date, i.status, i.customer_name, i.customer_gstin,
                i.customer_phone, i.supply_type, i.payment_type, i.subtotal, i.discount_total,
                i.taxable_total, i.cgst_total, i.sgst_total, i.igst_total, i.gst_total,
                i.additional_charges, i.round_off, i.grand_total, i.amount_received, i.balance_due,
                i.payment_status, i.eway_status, p.full_name as created_by_name
           from invoices i left join profiles p on p.id=i.created_by
          where ${where.join(" and ")}
          order by i.invoice_date desc, i.created_at desc
          limit 10000`,
        values,
      );
    }

    const data = rows.map((row) => ({
      "Invoice No": row.invoice_number ?? "Draft",
      Date: row.invoice_date,
      Status: row.status,
      Customer: row.customer_name,
      GSTIN: row.customer_gstin ?? "",
      Phone: row.customer_phone ?? "",
      Tax: row.supply_type === "intra" ? "CGST+SGST" : "IGST",
      Subtotal: Number(row.subtotal),
      Discount: Number(row.discount_total),
      Taxable: Number(row.taxable_total),
      CGST: Number(row.cgst_total),
      SGST: Number(row.sgst_total),
      IGST: Number(row.igst_total),
      "GST Total": Number(row.gst_total),
      "Additional Charges": Number(row.additional_charges),
      "Round Off": Number(row.round_off),
      "Invoice Total": Number(row.grand_total),
      Received: Number(row.amount_received),
      "Balance Due": Number(row.balance_due),
      Payment: PAYMENT_STATUS_LABELS[row.payment_status] ?? row.payment_status,
      "Payment Type": row.payment_type,
      "E-Way": EWAY_STATUS_LABELS[row.eway_status] ?? row.eway_status,
      "Created By": row.created_by_name ?? "",
    }));

    const sheet = XLSX.utils.json_to_sheet(data);
    sheet["!cols"] = [
      { wch: 20 }, { wch: 12 }, { wch: 10 }, { wch: 30 }, { wch: 18 }, { wch: 14 },
      { wch: 13 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 10 },
      { wch: 10 }, { wch: 11 }, { wch: 12 }, { wch: 10 }, { wch: 13 }, { wch: 12 },
      { wch: 12 }, { wch: 11 }, { wch: 13 }, { wch: 18 }, { wch: 16 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Invoices");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const stamp = new Date().toISOString().slice(0, 10);

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="invoices-${stamp}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
