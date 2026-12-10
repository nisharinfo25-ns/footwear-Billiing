"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Power, Search, Truck } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";

export type TransporterRow = {
  id: string;
  name: string;
  transporter_id: string | null;
  gstin: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
  vehicles: string[];
  eway_count: number;
};

type Form = {
  id: string | null;
  name: string;
  transporterId: string;
  gstin: string;
  phone: string;
  address: string;
  notes: string;
  vehicles: string;
  active: boolean;
};

function toForm(row: TransporterRow | null): Form {
  return {
    id: row?.id ?? null,
    name: row?.name ?? "",
    transporterId: row?.transporter_id ?? "",
    gstin: row?.gstin ?? "",
    phone: row?.phone ?? "",
    address: row?.address ?? "",
    notes: row?.notes ?? "",
    vehicles: (row?.vehicles ?? []).join(", "),
    active: row?.active ?? true,
  };
}

export function TransportersManager({ transporters }: { transporters: TransporterRow[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(() => toForm(null));
  const [busy, setBusy] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transporters.filter((row) => {
      if (status === "active" && !row.active) return false;
      if (status === "inactive" && row.active) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        (row.transporter_id ?? "").toLowerCase().includes(q) ||
        (row.gstin ?? "").toLowerCase().includes(q) ||
        (row.phone ?? "").toLowerCase().includes(q) ||
        row.vehicles.some((vehicle) => vehicle.toLowerCase().includes(q))
      );
    });
  }, [transporters, query, status]);

  async function save() {
    if (!form.name.trim()) {
      toast("Transporter name is required.", "error");
      return;
    }
    setBusy("save");
    try {
      const res = await fetch("/api/transporters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: form.id,
          name: form.name,
          transporterId: form.transporterId,
          gstin: form.gstin,
          phone: form.phone,
          address: form.address,
          notes: form.notes,
          active: form.active,
          vehicles: form.vehicles.split(",").map((value) => value.trim()).filter(Boolean),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the transporter.");
      toast(form.id ? "Transporter updated." : "Transporter created.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the transporter.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function toggle(row: TransporterRow) {
    setBusy(row.id);
    try {
      const res = await fetch(`/api/transporters/${row.id}/active`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !row.active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not update the transporter.");
      toast(row.active ? "Transporter deactivated." : "Transporter activated.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update the transporter.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page-wrap">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Transporters</h1>
          <p className="page-subtitle">Transport agencies, GSTINs and vehicles used for invoices and demo e-way bills.</p>
        </div>
        <button className="btn-primary btn-sm" onClick={() => { setForm(toForm(null)); setOpen(true); }}><Plus className="h-3.5 w-3.5" /> New Transporter</button>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="stat-card"><div className="stat-label">Transporters</div><div className="stat-value">{transporters.length}</div><div className="mt-1 text-[11px] text-ink-400">{transporters.filter((row) => row.active).length} active</div></div>
        <div className="stat-card"><div className="stat-label">Registered Vehicles</div><div className="stat-value">{transporters.reduce((sum, row) => sum + row.vehicles.length, 0)}</div><div className="mt-1 text-[11px] text-ink-400">Saved on transporter records</div></div>
        <div className="stat-card"><div className="stat-label">Demo E-Way Usage</div><div className="stat-value">{transporters.reduce((sum, row) => sum + row.eway_count, 0)}</div><div className="mt-1 text-[11px] text-ink-400">Demo records referencing these names</div></div>
        <div className="stat-card"><div className="stat-label">With GSTIN</div><div className="stat-value">{transporters.filter((row) => row.gstin).length}</div><div className="mt-1 text-[11px] text-ink-400">GST-registered agencies</div></div>
      </div>

      <div className="card mb-3 p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input className="input pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, transporter ID, GSTIN or vehicle" />
          </div>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All transporters</option>
          </select>
        </div>
      </div>

      <section className="card">
        {filtered.length === 0 ? (
          <EmptyState icon={<Truck className="h-5 w-5" />} title="No transporters found" description="Add a transporter with vehicle numbers to speed up transport and demo e-way entry." action={<button className="btn-primary btn-sm" onClick={() => { setForm(toForm(null)); setOpen(true); }}><Plus className="h-3.5 w-3.5" /> New Transporter</button>} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Transporter</th>
                  <th>Transporter ID</th>
                  <th>GSTIN</th>
                  <th>Phone</th>
                  <th>Vehicles</th>
                  <th className="text-center">Demo bills</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="font-semibold text-ink-900">{row.name}</div>
                      <div className="max-w-[200px] truncate text-[10.5px] text-ink-400">{row.address || "-"}</div>
                    </td>
                    <td className="text-[12px]">{row.transporter_id || "-"}</td>
                    <td className="text-[12px]">{row.gstin || "-"}</td>
                    <td className="text-[12px]">{row.phone || "-"}</td>
                    <td>
                      <div className="flex max-w-[240px] flex-wrap gap-1">
                        {row.vehicles.length ? row.vehicles.map((vehicle) => <span key={vehicle} className="rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10.5px] font-medium text-ink-600">{vehicle}</span>) : <span className="text-[11.5px] text-ink-400">No vehicles</span>}
                      </div>
                    </td>
                    <td className="text-center">{row.eway_count}</td>
                    <td><Badge tone={row.active ? "success" : "neutral"}>{row.active ? "Active" : "Inactive"}</Badge></td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button className="btn-ghost btn-xs" onClick={() => { setForm(toForm(row)); setOpen(true); }} title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                        <button className="btn-ghost btn-xs" onClick={() => toggle(row)} disabled={busy === row.id} title={row.active ? "Deactivate" : "Activate"}>
                          {busy === row.id ? <Spinner /> : <Power className={`h-3.5 w-3.5 ${row.active ? "text-red-500" : "text-emerald-600"}`} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Edit transporter" : "New transporter"}
        subtitle="Vehicle numbers are stored separately and offered during billing."
        size="lg"
        footer={<><button className="btn-outline btn-sm" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary btn-sm" onClick={save} disabled={busy === "save"}>{busy === "save" ? <Spinner /> : null} Save transporter</button></>}
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2"><label className="label">Transporter name *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label className="label">Transporter ID / code</label><input className="input uppercase" value={form.transporterId} onChange={(e) => setForm({ ...form, transporterId: e.target.value.toUpperCase() })} placeholder="GST portal transporter ID" /></div>
          <div><label className="label">GSTIN</label><input className="input uppercase" maxLength={15} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} /></div>
          <div><label className="label">Phone</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div className="sm:col-span-2 lg:col-span-3"><label className="label">Address</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div className="sm:col-span-2 lg:col-span-3"><label className="label">Vehicles (comma separated)</label><input className="input uppercase" value={form.vehicles} onChange={(e) => setForm({ ...form, vehicles: e.target.value.toUpperCase() })} placeholder="TN45AB1234, TN59CD5678" /></div>
          <div className="sm:col-span-2 lg:col-span-3"><label className="label">Notes</label><textarea className="textarea" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-[13px] font-medium text-ink-700"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active transporter</label>
        </div>
      </Modal>
    </div>
  );
}
