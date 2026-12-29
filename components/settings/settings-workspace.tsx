"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  ImagePlus,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  Mail,
  Percent,
  Plus,
  Printer,
  Save,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCog,
  Users,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { INDIAN_STATES } from "@/lib/constants";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { CompanySettings, Role } from "@/lib/types";
import { cn } from "@/lib/cn";

export type StaffRow = {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type AuditRow = {
  id: string;
  actor_name: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

type UnitsForm = {
  pairs: string;
  box: string;
  carton: string;
  box_factor: string;
  carton_factor: string;
};

type PrintForm = {
  paper_size: string;
  show_logo: boolean;
  show_bank: boolean;
  show_signature: boolean;
  show_terms: boolean;
  show_transport: boolean;
  copies: string;
};

type SettingsForm = {
  companyName: string;
  softwareDisplayName: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  stateCode: string;
  pinCode: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  bankName: string;
  bankAccountNo: string;
  ifscCode: string;
  branchName: string;
  invoicePrefix: string;
  invoiceStartNumber: string;
  financialYear: string;
  terms: string;
  invoiceNotes: string;
  lowStockThreshold: string;
  trackStock: boolean;
  allowNegativeStock: boolean;
  logoUrl: string | null;
  signatureUrl: string | null;
  units: UnitsForm;
  printPreferences: PrintForm;
};

type Tab = "business" | "bank" | "numbering" | "printer" | "staff" | "backup" | "audit";

const TABS: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "business", label: "Company Settings", icon: Building2 },
  { id: "bank", label: "Bank & Branding", icon: Landmark },
  { id: "numbering", label: "Invoice & Stock", icon: Settings2 },
  { id: "printer", label: "Printer Settings", icon: Printer },
  { id: "staff", label: "User Settings", icon: Users },
  { id: "backup", label: "Backup", icon: Download },
  { id: "audit", label: "Audit Log", icon: ClipboardList },
];

const ACTION_LABELS: Record<string, string> = {
  "settings.updated": "Settings updated",
  "staff.created": "Staff created",
  "staff.updated": "Staff updated",
  "invoice.created": "Invoice created",
  "invoice.issued": "Invoice issued",
  "invoice.updated": "Invoice updated",
  "invoice.cancelled": "Invoice cancelled",
  "eway.generated": "Demo e-way generated",
  "eway.cancelled": "Demo e-way cancelled",
  "payment.recorded": "Payment recorded",
  "expense.recorded": "Expense recorded",
  "inventory.adjusted": "Stock adjusted",
  "customer.created": "Customer created",
  "customer.updated": "Customer updated",
  "product.created": "Product created",
  "product.updated": "Product updated",
  "transporter.created": "Transporter created",
  "transporter.updated": "Transporter updated",
  "hsn.created": "HSN rate created",
  "hsn.updated": "HSN rate updated",
};

function initialForm(settings: CompanySettings, companyName: string): SettingsForm {
  return {
    companyName,
    softwareDisplayName:
      settings.software_display_name ??
      settings.print_preferences?.software_display_name ??
      "",
    addressLine1: settings.address_line1 ?? "",
    addressLine2: settings.address_line2 ?? "",
    city: settings.city ?? "",
    stateCode: settings.state_code || "33",
    pinCode: settings.pin_code ?? "",
    gstin: settings.gstin ?? "",
    pan: settings.pan ?? "",
    phone: settings.phone ?? "",
    email: settings.email ?? "",
    bankName: settings.bank_name ?? "",
    bankAccountNo: settings.bank_account_no ?? "",
    ifscCode: settings.ifsc_code ?? "",
    branchName: settings.branch_name ?? "",
    invoicePrefix: settings.invoice_prefix || "INV",
    invoiceStartNumber: String(settings.invoice_start_number ?? 1),
    financialYear: settings.financial_year || "2026-27",
    terms: settings.terms ?? "",
    invoiceNotes: settings.invoice_notes ?? "",
    lowStockThreshold: String(settings.low_stock_threshold ?? 6),
    trackStock: settings.track_stock ?? true,
    allowNegativeStock: settings.allow_negative_stock ?? true,
    logoUrl: settings.logo_url,
    signatureUrl: settings.signature_url,
    units: {
      pairs: settings.units?.pairs ?? "pairs",
      box: settings.units?.box ?? "box",
      carton: settings.units?.carton ?? "carton",
      box_factor: String(settings.units?.box_factor ?? 12),
      carton_factor: String(settings.units?.carton_factor ?? 120),
    },
    printPreferences: {
      paper_size: "A4",
      show_logo: settings.print_preferences?.show_logo ?? true,
      show_bank: settings.print_preferences?.show_bank ?? true,
      show_signature: settings.print_preferences?.show_signature ?? true,
      show_terms: settings.print_preferences?.show_terms ?? true,
      show_transport: settings.print_preferences?.show_transport ?? true,
      copies: String(settings.print_preferences?.copies ?? 1),
    },
  };
}

export function SettingsWorkspace({
  settings,
  companyName,
  authMode,
  currentUser,
  staff,
  audit,
  sequence,
}: {
  settings: CompanySettings;
  companyName: string;
  companyCreated: boolean;
  authMode: "supabase" | "local";
  currentUser: { id: string; role: Role };
  staff: StaffRow[];
  audit: AuditRow[];
  sequence: {
    prefix: string;
    financialYear: string;
    nextNumber: number;
    issuedCount: number;
    hasSequence: boolean;
  };
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("business");
  const [form, setForm] = useState<SettingsForm>(() => initialForm(settings, companyName));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logo" | "signature" | null>(null);
  const logoInput = useRef<HTMLInputElement | null>(null);
  const signatureInput = useRef<HTMLInputElement | null>(null);

  const [staffOpen, setStaffOpen] = useState(false);
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffForm, setStaffForm] = useState({
    id: "",
    name: "",
    email: "",
    role: "staff" as Role,
    password: "",
    active: true,
  });

  function update<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateUnits<K extends keyof UnitsForm>(key: K, value: string) {
    setForm((current) => ({ ...current, units: { ...current.units, [key]: value } }));
  }

  function updatePrint<K extends keyof PrintForm>(key: K, value: PrintForm[K]) {
    setForm((current) => ({
      ...current,
      printPreferences: { ...current.printPreferences, [key]: value },
    }));
  }

  async function saveSettings() {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: form.companyName,
          softwareDisplayName: form.softwareDisplayName.trim(),
          addressLine1: form.addressLine1,
          addressLine2: form.addressLine2,
          city: form.city,
          stateCode: form.stateCode,
          pinCode: form.pinCode,
          gstin: form.gstin,
          pan: form.pan,
          phone: form.phone,
          email: form.email,
          bankName: form.bankName,
          bankAccountNo: form.bankAccountNo,
          ifscCode: form.ifscCode,
          branchName: form.branchName,
          invoicePrefix: form.invoicePrefix,
          invoiceStartNumber: Number(form.invoiceStartNumber) || 1,
          financialYear: form.financialYear,
          terms: form.terms,
          invoiceNotes: form.invoiceNotes,
          lowStockThreshold: Number(form.lowStockThreshold) || 0,
          trackStock: form.trackStock,
          allowNegativeStock: form.allowNegativeStock,
          logoUrl: form.logoUrl,
          signatureUrl: form.signatureUrl,
          units: {
            pairs: form.units.pairs,
            box: form.units.box,
            carton: form.units.carton,
            box_factor: Number(form.units.box_factor) || 12,
            carton_factor: Number(form.units.carton_factor) || 120,
          },
          printPreferences: {
            paper_size: form.printPreferences.paper_size || "A4",
            show_logo: form.printPreferences.show_logo,
            show_bank: form.printPreferences.show_bank,
            show_signature: form.printPreferences.show_signature,
            show_terms: form.printPreferences.show_terms,
            show_transport: form.printPreferences.show_transport,
            copies: Number(form.printPreferences.copies) || 1,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the settings.");
      const nextTitle = form.softwareDisplayName.trim() || form.companyName.trim() || "Footwear Billing Software";
      if (typeof document !== "undefined") {
        document.title = `Business Settings | ${nextTitle}`;
      }
      toast("Business settings saved.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the settings.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage(kind: "logo" | "signature", file: File) {
    setUploading(kind);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("kind", kind);
      const res = await fetch("/api/settings/upload", { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not upload the image.");
      if (kind === "logo") update("logoUrl", data.url);
      else update("signatureUrl", data.url);
      toast(`${kind === "logo" ? "Logo" : "Signature"} uploaded. Save settings to persist it.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not upload the image.", "error");
    } finally {
      setUploading(null);
    }
  }

  function openStaff(row?: StaffRow) {
    setStaffForm(
      row
        ? {
            id: row.id,
            name: row.full_name,
            email: row.email,
            role: row.role,
            password: "",
            active: row.active,
          }
        : { id: "", name: "", email: "", role: "staff", password: "", active: true },
    );
    setStaffOpen(true);
  }

  async function saveStaffMember(override?: Partial<{ active: boolean }>) {
    const payload = {
      id: staffForm.id || null,
      name: staffForm.name,
      email: staffForm.email,
      role: staffForm.role,
      password: staffForm.password,
      active: override?.active ?? staffForm.active,
    };
    if (!payload.name.trim() || !payload.email.trim()) {
      toast("Enter the staff name and email address.", "error");
      return;
    }
    if (!payload.id && payload.password.trim().length < 8) {
      toast("Set a password of at least 8 characters for the new login.", "error");
      return;
    }
    setStaffBusy(true);
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the staff account.");
      toast(payload.id ? "Staff account updated." : "Staff account created.");
      setStaffOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the staff account.", "error");
    } finally {
      setStaffBusy(false);
    }
  }

  async function toggleStaff(row: StaffRow) {
    const action = row.active ? "deactivate" : "activate";
    if (!window.confirm(`${row.active ? "Deactivate" : "Activate"} ${row.full_name}?`)) return;
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: row.id,
          name: row.full_name,
          email: row.email,
          role: row.role,
          password: "",
          active: !row.active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Could not ${action} the account.`);
      toast(`Account ${row.active ? "deactivated" : "activated"}.`);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : `Could not ${action} the account.`, "error");
    }
  }

  const nextNumber = `${form.invoicePrefix || "INV"}/${form.financialYear || "2026-27"}/${String(
    Number(form.invoiceStartNumber) || 1,
  ).padStart(4, "0")}`;

  return (
    <div className="page-wrap">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Business Settings</h1>
          <p className="page-subtitle">
            Configure the business identity, invoice numbering, branding and staff access. Administrator only.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={authMode === "supabase" ? "success" : "info"}>
            {authMode === "supabase" ? <ShieldCheck className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
            {authMode === "supabase" ? "Supabase Auth" : "Local secure auth"}
          </Badge>
          <Badge tone="gold">E-Way mode: Demo</Badge>
          {tab !== "audit" && tab !== "staff" ? (
            <button className="btn-primary" onClick={saveSettings} disabled={saving}>
              {saving ? <Spinner /> : <Save className="h-4 w-4" />} Save Settings
            </button>
          ) : null}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={cn("btn-sm rounded-md", tab === item.id ? "btn-dark" : "btn-ghost")}
              onClick={() => setTab(item.id)}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {tab === "business" ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <section className="card xl:col-span-2">
            <div className="card-header">
              <div>
                <h2 className="card-title">Business identity</h2>
                <p className="mt-0.5 text-[11.5px] text-ink-400">This name and address print at the top of every invoice.</p>
              </div>
            </div>
            <div className="card-body grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label">Software Display Name</label>
                <input
                  className="input"
                  value={form.softwareDisplayName}
                  onChange={(e) => update("softwareDisplayName", e.target.value)}
                  placeholder="e.g. SONIK FOOTWEAR"
                  maxLength={120}
                />
                <p className="mt-1 text-[11px] text-ink-400">
                  Shown in the header, sidebar, dashboard, browser tab title, and login page. Leave blank to fall back to Business Name.
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="label">Business / Firm name *</label>
                <input className="input" value={form.companyName} onChange={(e) => update("companyName", e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Address line 1</label>
                <input className="input" value={form.addressLine1} onChange={(e) => update("addressLine1", e.target.value)} placeholder="Shop no., street, area" />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Address line 2</label>
                <input className="input" value={form.addressLine2} onChange={(e) => update("addressLine2", e.target.value)} placeholder="Landmark, locality" />
              </div>
              <div>
                <label className="label">City / Town</label>
                <input className="input" value={form.city} onChange={(e) => update("city", e.target.value)} />
              </div>
              <div>
                <label className="label">State *</label>
                <select className="select" value={form.stateCode} onChange={(e) => update("stateCode", e.target.value)}>
                  {INDIAN_STATES.map((state) => (
                    <option key={state.code} value={state.code}>{state.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">PIN code</label>
                <input className="input" value={form.pinCode} onChange={(e) => update("pinCode", e.target.value)} maxLength={6} />
              </div>
              <div>
                <label className="label">Phone</label>
                <input className="input" value={form.phone} onChange={(e) => update("phone", e.target.value)} />
              </div>
              <div>
                <label className="label">Email</label>
                <input className="input" value={form.email} onChange={(e) => update("email", e.target.value)} />
              </div>
              <div>
                <label className="label">GSTIN</label>
                <input
                  className="input uppercase"
                  value={form.gstin}
                  onChange={(e) => update("gstin", e.target.value.toUpperCase())}
                  maxLength={15}
                  placeholder="33ABCDE1234F1Z5"
                />
              </div>
              <div>
                <label className="label">PAN</label>
                <input
                  className="input uppercase"
                  value={form.pan}
                  onChange={(e) => update("pan", e.target.value.toUpperCase())}
                  maxLength={10}
                />
              </div>
            </div>
          </section>

          <div className="space-y-4">
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Setup checklist</h2>
              </div>
              <div className="divide-y divide-ink-100">
                <ChecklistRow ok={Boolean(form.gstin)} label="GSTIN configured" hint="Required on tax invoices" />
                <ChecklistRow ok={Boolean(form.addressLine1 && form.city)} label="Address complete" hint="Printed below the firm name" />
                <ChecklistRow ok={Boolean(form.bankName && form.bankAccountNo)} label="Bank details" hint="Printed in the payment section" />
                <ChecklistRow ok={Boolean(form.logoUrl)} label="Business logo" hint="Optional, shown top-left" />
                <ChecklistRow ok={Boolean(form.signatureUrl)} label="Authorised signature" hint="Optional, shown bottom-right" />
                <ChecklistRow ok={Boolean(form.terms)} label="Terms & conditions" hint="Printed at the bottom of invoices" />
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Compliance notes</h2>
              </div>
              <div className="space-y-2 p-4 text-[11.5px] leading-relaxed text-ink-500">
                <p>GSTIN format is validated on save. The state selected here controls CGST/SGST versus IGST on intra-state and inter-state supplies.</p>
                <p>E-Way Bills in this deployment are <strong className="text-ink-800">demo records only</strong>. They are not filed with the GST portal and are not valid for transport.</p>
                <p>Invoice numbers are allocated inside the database transaction at the moment of issue. Drafts never consume a number.</p>
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "bank" ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Bank &amp; payment details</h2>
            </div>
            <div className="card-body grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label">Bank name</label>
                <input className="input" value={form.bankName} onChange={(e) => update("bankName", e.target.value)} />
              </div>
              <div>
                <label className="label">Account number</label>
                <input className="input" value={form.bankAccountNo} onChange={(e) => update("bankAccountNo", e.target.value)} />
              </div>
              <div>
                <label className="label">IFSC code</label>
                <input className="input uppercase" value={form.ifscCode} onChange={(e) => update("ifscCode", e.target.value.toUpperCase())} maxLength={11} />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Branch</label>
                <input className="input" value={form.branchName} onChange={(e) => update("branchName", e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Terms &amp; conditions</label>
                <textarea className="textarea" value={form.terms} onChange={(e) => update("terms", e.target.value)} rows={3} />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Invoice footer note</label>
                <input className="input" value={form.invoiceNotes} onChange={(e) => update("invoiceNotes", e.target.value)} placeholder="Optional message printed on the invoice" />
              </div>
            </div>
          </section>

          <div className="space-y-4">
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Logo &amp; signature</h2>
              </div>
              <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
                <div>
                  <label className="label">Business logo</label>
                  <div className="flex h-28 items-center justify-center rounded-md border border-dashed border-ink-200 bg-ink-50/50 p-2">
                    {form.logoUrl ? (
                      <img src={form.logoUrl} alt="Business logo" className="max-h-24 max-w-full object-contain" />
                    ) : (
                      <ImagePlus className="h-7 w-7 text-ink-300" />
                    )}
                  </div>
                  <input
                    ref={logoInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadImage("logo", file);
                      e.target.value = "";
                    }}
                  />
                  <div className="mt-2 flex gap-2">
                    <button className="btn-outline btn-xs" onClick={() => logoInput.current?.click()} disabled={uploading !== null}>
                      {uploading === "logo" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Upload
                    </button>
                    {form.logoUrl ? (
                      <button className="btn-ghost btn-xs" onClick={() => update("logoUrl", null)}>
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    ) : null}
                  </div>
                </div>
                <div>
                  <label className="label">Authorised signature</label>
                  <div className="flex h-28 items-center justify-center rounded-md border border-dashed border-ink-200 bg-ink-50/50 p-2">
                    {form.signatureUrl ? (
                      <img src={form.signatureUrl} alt="Authorised signature" className="max-h-24 max-w-full object-contain" />
                    ) : (
                      <ImagePlus className="h-7 w-7 text-ink-300" />
                    )}
                  </div>
                  <input
                    ref={signatureInput}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadImage("signature", file);
                      e.target.value = "";
                    }}
                  />
                  <div className="mt-2 flex gap-2">
                    <button className="btn-outline btn-xs" onClick={() => signatureInput.current?.click()} disabled={uploading !== null}>
                      {uploading === "signature" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Upload
                    </button>
                    {form.signatureUrl ? (
                      <button className="btn-ghost btn-xs" onClick={() => update("signatureUrl", null)}>
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Print preferences</h2>
                <Badge tone="neutral">A4 portrait</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 p-4">
                <Toggle label="Show logo" checked={form.printPreferences.show_logo} onChange={(v) => updatePrint("show_logo", v)} />
                <Toggle label="Show bank details" checked={form.printPreferences.show_bank} onChange={(v) => updatePrint("show_bank", v)} />
                <Toggle label="Show signature" checked={form.printPreferences.show_signature} onChange={(v) => updatePrint("show_signature", v)} />
                <Toggle label="Show terms" checked={form.printPreferences.show_terms} onChange={(v) => updatePrint("show_terms", v)} />
                <Toggle label="Show transport details" checked={form.printPreferences.show_transport} onChange={(v) => updatePrint("show_transport", v)} />
                <div>
                  <label className="label">Copies</label>
                  <select className="select" value={form.printPreferences.copies} onChange={(e) => updatePrint("copies", e.target.value)}>
                    <option value="1">1 copy</option>
                    <option value="2">2 copies</option>
                    <option value="3">3 copies</option>
                  </select>
                </div>
              </div>
              <div className="border-t border-ink-100 px-4 py-2.5 text-[10.5px] text-ink-400">
                Paper size is fixed to A4. PDF export follows the same layout.
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "numbering" ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <section className="card xl:col-span-2">
            <div className="card-header">
              <div>
                <h2 className="card-title">Invoice numbering &amp; units</h2>
                <p className="mt-0.5 text-[11.5px] text-ink-400">The running number is reserved atomically when an invoice is issued.</p>
              </div>
            </div>
            <div className="card-body grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Invoice prefix</label>
                <input className="input uppercase" value={form.invoicePrefix} onChange={(e) => update("invoicePrefix", e.target.value.toUpperCase())} maxLength={12} />
              </div>
              <div>
                <label className="label">Financial year</label>
                <input className="input" value={form.financialYear} onChange={(e) => update("financialYear", e.target.value)} placeholder="2026-27" maxLength={9} />
              </div>
              <div>
                <label className="label">Start number</label>
                <input type="number" min="1" className="input" value={form.invoiceStartNumber} onChange={(e) => update("invoiceStartNumber", e.target.value)} />
              </div>
              <div>
                <label className="label">Next number preview</label>
                <div className="input flex items-center bg-ink-50 font-mono text-[12.5px] text-ink-700">{nextNumber}</div>
              </div>
              <div className="sm:col-span-2">
                <div className={cn(
                  "rounded-md border px-3 py-2 text-[11.5px]",
                  sequence.issuedCount > 0
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800",
                )}>
                  {sequence.issuedCount > 0 ? (
                    <>
                      <strong>{sequence.issuedCount}</strong> issued invoice{sequence.issuedCount === 1 ? "" : "s"} already use{" "}
                      <code>{sequence.prefix}/{sequence.financialYear}/</code>. The running sequence will not be rewound by changing the start number.
                      Current next number: <strong>{sequence.nextNumber}</strong>.
                    </>
                  ) : (
                    <>No issued invoices use this prefix and financial year yet. The sequence starts at the configured start number.</>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2 mt-2 text-[12px] font-bold uppercase tracking-wide text-ink-500">Unit labels</div>
              <div>
                <label className="label">Base unit</label>
                <input className="input" value={form.units.pairs} onChange={(e) => updateUnits("pairs", e.target.value)} />
              </div>
              <div>
                <label className="label">Box label</label>
                <input className="input" value={form.units.box} onChange={(e) => updateUnits("box", e.target.value)} />
              </div>
              <div>
                <label className="label">Carton label</label>
                <input className="input" value={form.units.carton} onChange={(e) => updateUnits("carton", e.target.value)} />
              </div>
              <div>
                <label className="label">Pairs per box</label>
                <input type="number" min="1" className="input" value={form.units.box_factor} onChange={(e) => updateUnits("box_factor", e.target.value)} />
              </div>
              <div>
                <label className="label">Pairs per carton</label>
                <input type="number" min="1" className="input" value={form.units.carton_factor} onChange={(e) => updateUnits("carton_factor", e.target.value)} />
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Stock controls</h2>
            </div>
            <div className="space-y-3 p-4">
              <div>
                <label className="label">Default low-stock level (pairs)</label>
                <input
                  type="number"
                  min="0"
                  className="input"
                  value={form.lowStockThreshold}
                  onChange={(e) => update("lowStockThreshold", e.target.value)}
                />
              </div>
              <Toggle label="Track stock" checked={form.trackStock} onChange={(v) => update("trackStock", v)} />
              <Toggle label="Allow negative stock" checked={form.allowNegativeStock} onChange={(v) => update("allowNegativeStock", v)} />
              <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[11.5px] leading-relaxed text-ink-500">
                Stock is deducted only when an invoice is issued. Cancelling an issued invoice restores the exact quantity. Manual adjustments are recorded in the movement ledger.
              </div>
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Turning off negative stock blocks billing beyond available quantity.
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {tab === "staff" ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Staff &amp; access</h2>
              <p className="mt-0.5 text-[11.5px] text-ink-400">Admins manage settings and stock. Staff can bill and view operational data.</p>
            </div>
            <button className="btn-primary btn-sm" onClick={() => openStaff()}>
              <Plus className="h-3.5 w-3.5" /> Add Staff
            </button>
          </div>
          {staff.length === 0 ? (
            <EmptyState icon={<Users className="h-5 w-5" />} title="No staff accounts" description="Add a login for each billing operator." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink-900 text-[10px] font-bold text-white">
                            {row.full_name.slice(0, 1).toUpperCase()}
                          </span>
                          <div>
                            <div className="font-semibold text-ink-800">{row.full_name}</div>
                            {row.id === currentUser.id ? <div className="text-[10px] text-gold-700">You</div> : null}
                          </div>
                        </div>
                      </td>
                      <td className="text-[12px] text-ink-600">{row.email}</td>
                      <td>
                        <Badge tone={row.role === "admin" ? "gold" : "info"}>
                          {row.role === "admin" ? <ShieldCheck className="h-3 w-3" /> : <UserCog className="h-3 w-3" />}
                          {row.role === "admin" ? "Administrator" : "Billing staff"}
                        </Badge>
                      </td>
                      <td><Badge tone={row.active ? "success" : "neutral"}>{row.active ? "Active" : "Inactive"}</Badge></td>
                      <td className="whitespace-nowrap text-[11.5px] text-ink-500">{formatDate(row.created_at)}</td>
                      <td className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <button className="btn-outline btn-xs" onClick={() => openStaff(row)}>
                            <KeyRound className="h-3 w-3" /> Edit
                          </button>
                          <button className="btn-ghost btn-xs" onClick={() => toggleStaff(row)}>
                            {row.active ? "Deactivate" : "Activate"}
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
      ) : null}

      {tab === "printer" ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Printer Profiles &amp; Page Setup</h2>
              <p className="mt-0.5 text-[11.5px] text-ink-400">
                Configure A4 / A5 paper size, printer profile (HP Smart Tank, Canon, Standard), and print visibility.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-outline btn-sm"
                onClick={() => window.print()}
              >
                <Printer className="h-3.5 w-3.5" /> Test Print
              </button>
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => void saveSettings()}
                disabled={saving}
              >
                {saving ? <Spinner /> : <Save className="h-3.5 w-3.5" />} Save Printer Profile
              </button>
            </div>
          </div>
          <div className="card-body grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="label">Paper Size</label>
              <select
                className="select"
                value={form.printPreferences.paper_size}
                onChange={(e) => updatePrint("paper_size", e.target.value)}
              >
                <option value="A4">A4 Portrait (210mm × 297mm)</option>
                <option value="A5">A5 Compact (148mm × 210mm)</option>
              </select>
            </div>
            <div>
              <label className="label">Default Copies</label>
              <input
                type="number"
                min="1"
                max="5"
                className="input"
                value={form.printPreferences.copies}
                onChange={(e) => updatePrint("copies", e.target.value)}
              />
            </div>
            <div>
              <label className="label">Printer Model Preset</label>
              <select className="select" defaultValue="hp_smart_tank">
                <option value="hp_smart_tank">HP Smart Tank (8mm margins)</option>
                <option value="canon_lbp">Canon Pixma / LBP (8mm margins)</option>
                <option value="standard">Standard Laser / Inkjet (10mm margins)</option>
              </select>
            </div>
            <div className="sm:col-span-3 flex flex-wrap gap-4 pt-2 text-[12.5px]">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.printPreferences.show_logo} onChange={(e) => updatePrint("show_logo", e.target.checked)} />
                Show Company Logo
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.printPreferences.show_bank} onChange={(e) => updatePrint("show_bank", e.target.checked)} />
                Show Bank Details
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.printPreferences.show_signature} onChange={(e) => updatePrint("show_signature", e.target.checked)} />
                Show Authorised Signature
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.printPreferences.show_terms} onChange={(e) => updatePrint("show_terms", e.target.checked)} />
                Show Business Terms
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.printPreferences.show_transport} onChange={(e) => updatePrint("show_transport", e.target.checked)} />
                Show Transport Details
              </label>
            </div>
          </div>
        </section>
      ) : null}

      {tab === "backup" ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Database Backup &amp; Export</h2>
              <p className="mt-0.5 text-[11.5px] text-ink-400">
                Download a complete JSON snapshot of your company master data, invoices, payments, and expenses.
              </p>
            </div>
          </div>
          <div className="card-body space-y-3">
            <p className="text-[12.5px] text-ink-600">
              All data is stored in PostgreSQL / Supabase with Row Level Security. Use this export for offline archival or migration verification.
            </p>
            <a href="/api/settings/backup" className="btn-primary inline-flex w-fit">
              <Download className="h-4 w-4" /> Download Full JSON Backup
            </a>
          </div>
        </section>
      ) : null}

      {tab === "audit" ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Audit log</h2>
              <p className="mt-0.5 text-[11.5px] text-ink-400">The latest 80 recorded actions for this business.</p>
            </div>
            <Badge tone="neutral">{audit.length} entries</Badge>
          </div>
          {audit.length === 0 ? (
            <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="No audit entries yet" description="Settings changes, invoices, payments and stock adjustments are recorded here." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>By</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((row) => (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap text-[11.5px]">{formatDateTime(row.created_at)}</td>
                      <td>
                        <Badge tone={row.action.includes("cancel") ? "danger" : row.action.includes("created") ? "success" : "info"}>
                          {ACTION_LABELS[row.action] ?? row.action}
                        </Badge>
                      </td>
                      <td className="max-w-[150px] truncate text-[12px]">{row.actor_name ?? "System"}</td>
                      <td className="text-[11px] text-ink-500">
                        <div>{row.entity_type ?? "-"}</div>
                        {row.entity_id ? <div className="font-mono text-[9.5px] text-ink-400">{row.entity_id.slice(0, 8)}â€¦</div> : null}
                      </td>
                      <td className="max-w-[360px]">
                        <pre className="max-h-16 overflow-hidden whitespace-pre-wrap break-words font-mono text-[10px] leading-tight text-ink-500">
                          {row.details ? JSON.stringify(row.details) : "-"}
                        </pre>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <Modal
        open={staffOpen}
        onClose={() => setStaffOpen(false)}
        title={staffForm.id ? "Edit staff account" : "Add staff account"}
        subtitle="Staff logins cannot be created from the public login page."
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setStaffOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={() => saveStaffMember()} disabled={staffBusy}>
              {staffBusy ? <Spinner /> : <Save className="h-3.5 w-3.5" />} {staffForm.id ? "Save changes" : "Create login"}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">Full name *</label>
            <input className="input" value={staffForm.name} onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Email address *</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <input className="input pl-8" type="email" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Role</label>
            <select className="select" value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value as Role })}>
              <option value="staff">Billing staff</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select
              className="select"
              value={staffForm.active ? "active" : "inactive"}
              onChange={(e) => setStaffForm({ ...staffForm, active: e.target.value === "active" })}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">{staffForm.id ? "New password (optional)" : "Password *"}</label>
            <input
              className="input"
              type="password"
              value={staffForm.password}
              onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
              placeholder={staffForm.id ? "Leave blank to keep the current password" : "At least 8 characters"}
              autoComplete="new-password"
            />
          </div>
          <div className="sm:col-span-2 rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[11px] text-ink-500">
            Administrators can change settings, staff and stock. At least one active administrator must always remain, and you cannot remove your own admin access.
          </div>
        </div>
      </Modal>

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-ink-200 bg-white px-4 py-3 text-[11.5px] text-ink-500">
        <Percent className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-600" />
        <span>
          Business details are stored in the database and reused across billing, invoices, reports and printed documents. No client name is hardcoded.
          {authMode === "local" ? " This environment uses the local secure auth mode; configure Supabase environment variables for cloud deployment." : ""}
        </span>
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-ink-200 px-3 py-2 text-[12px] font-medium text-ink-700">
      <span>{label}</span>
      <input type="checkbox" className="h-4 w-4 accent-gold-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function ChecklistRow({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <div className="flex items-start gap-2.5 px-4 py-2.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
      <div>
        <div className={cn("text-[12px] font-semibold", ok ? "text-ink-800" : "text-ink-600")}>{label}</div>
        <div className="text-[10.5px] text-ink-400">{hint}</div>
      </div>
    </div>
  );
}
