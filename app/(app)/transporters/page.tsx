import { getSession } from "@/lib/auth/session";
import { query } from "@/lib/db";
import { TransportersManager, type TransporterRow } from "@/components/transporters/transporters-manager";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transporters" };

type Raw = Omit<TransporterRow, "vehicles"> & { vehicles: string[] | null };

export default async function TransportersPage() {
  const session = await getSession();
  if (!session) return null;

  let rows: Raw[] = [];
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [{ data: transData }, { data: ewayData }] = await Promise.all([
      supabase
        .from("transporters")
        .select("id, name, transporter_id, gstin, phone, address, notes, active, vehicles(vehicle_number, active)")
        .eq("company_id", session.companyId)
        .order("name", { ascending: true })
        .limit(500),
      supabase.from("eway_bills").select("transporter_name").eq("company_id", session.companyId),
    ]);
    const counts = new Map<string, number>();
    for (const e of ewayData ?? []) {
      if (e.transporter_name) counts.set(e.transporter_name, (counts.get(e.transporter_name) ?? 0) + 1);
    }
    rows = (transData ?? []).map((t: any) => ({
      id: t.id,
      name: t.name,
      transporter_id: t.transporter_id,
      gstin: t.gstin,
      phone: t.phone,
      address: t.address,
      notes: t.notes,
      active: t.active,
      vehicles: (t.vehicles ?? [])
        .filter((v: any) => v.active !== false)
        .map((v: any) => v.vehicle_number)
        .sort(),
      eway_count: counts.get(t.name) ?? 0,
    }));
  } else {
    rows = await query<Raw>(
      `select t.id, t.name, t.transporter_id, t.gstin, t.phone, t.address, t.notes, t.active,
              coalesce((select json_agg(v.vehicle_number order by v.vehicle_number)
                          from vehicles v where v.transporter_id=t.id and v.active=true), '[]'::json) as vehicles,
              (select count(*)::int from eway_bills e
                where e.company_id=t.company_id and e.transporter_name=t.name) as eway_count
         from transporters t
        where t.company_id=$1
        order by t.name asc`,
      [session.companyId],
    );
  }

  return (
    <TransportersManager
      transporters={rows.map((row) => ({
        ...row,
        vehicles: Array.isArray(row.vehicles) ? row.vehicles : [],
      }))}
    />
  );
}
