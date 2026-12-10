import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { transporterInputSchema } from "@/lib/schemas";
import { saveTransporter } from "@/lib/services/transporters";
import { escapeLike } from "@/lib/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();

  try {
    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      let req = supabase
        .from("transporters")
        .select("id, name, transporter_id, gstin, phone, vehicles(vehicle_number)")
        .eq("company_id", auth.session.companyId)
        .eq("active", true)
        .order("name", { ascending: true })
        .limit(30);

      if (q) {
        const clean = q.replace(/[,%()]/g, " ").trim();
        if (clean) {
          req = req.or(`name.ilike.%${clean}%,transporter_id.ilike.%${clean}%,gstin.ilike.%${clean}%`);
        }
      }

      const { data, error } = await req;
      if (error) throw new Error(error.message);

      const items = (data ?? []).map((t: any) => ({
        id: t.id,
        name: t.name,
        transporter_id: t.transporter_id,
        gstin: t.gstin,
        phone: t.phone,
        vehicles: (t.vehicles ?? []).map((v: any) => v.vehicle_number).sort(),
      }));
      return NextResponse.json({ items });
    }

    const pattern = `%${escapeLike(q)}%`;
    const rows = await query(
      `select t.id, t.name, t.transporter_id, t.gstin, t.phone,
              coalesce((select json_agg(v.vehicle_number order by v.vehicle_number)
                          from vehicles v where v.transporter_id=t.id), '[]'::json) as vehicles
         from transporters t
        where t.company_id=$1 and t.active=true
          and ($2 = '' or t.name ilike $3 or coalesce(t.transporter_id,'') ilike $3 or coalesce(t.gstin,'') ilike $3)
        order by t.name asc limit 30`,
      [auth.session.companyId, q, pattern],
    );
    return NextResponse.json({ items: rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = await readJson(request);
  const parsed = transporterInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await saveTransporter(auth.session, parsed.data));
  } catch (err) {
    return handleApiError(err);
  }
}
