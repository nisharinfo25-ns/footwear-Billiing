"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, KeyRound, ReceiptText } from "lucide-react";
import { INDIAN_STATES } from "@/lib/constants";
import { financialYearFor } from "@/lib/dates";
import { Spinner } from "@/components/ui";

type FormState = {
  companyName: string;
  gstin: string;
  pan: string;
  phone: string;
  address: string;
  city: string;
  stateCode: string;
  pin: string;
  invoicePrefix: string;
  startNumber: string;
  financialYear: string;
  adminName: string;
  email: string;
  password: string;
  confirmPassword: string;
  loadDemo: boolean;
};

const initial: FormState = {
  companyName: "",
  gstin: "",
  pan: "",
  phone: "",
  address: "",
  city: "",
  stateCode: "33",
  pin: "",
  invoicePrefix: "INV",
  startNumber: "1",
  financialYear: financialYearFor(),
  adminName: "",
  email: "",
  password: "",
  confirmPassword: "",
  loadDemo: true,
};

export function SetupForm() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (form.password.length < 8) {
      setError("Administrator password must be at least 8 characters.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: form.companyName,
          adminName: form.adminName,
          email: form.email,
          password: form.password,
          gstin: form.gstin,
          pan: form.pan,
          phone: form.phone,
          address: form.address,
          city: form.city,
          stateCode: form.stateCode,
          pin: form.pin,
          invoicePrefix: form.invoicePrefix,
          startNumber: Number(form.startNumber) || 1,
          financialYear: form.financialYear,
          loadDemo: form.loadDemo,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Setup failed. Please try again.");
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5 pb-12">
      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">
          {error}
        </div>
      ) : null}

      <section className="card">
        <div className="card-header">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-gold-700" />
            <h2 className="card-title">Business identity</h2>
          </div>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Step 1</span>
        </div>
        <div className="card-body grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="label">Shop / company name *</label>
            <input
              required
              className="input"
              value={form.companyName}
              onChange={(e) => set("companyName", e.target.value)}
              placeholder="e.g. Sri Lakshmi Footwear"
            />
          </div>
          <div>
            <label className="label">GSTIN</label>
            <input
              className="input uppercase"
              value={form.gstin}
              maxLength={15}
              onChange={(e) => set("gstin", e.target.value.toUpperCase())}
              placeholder="33ABCDE1234F1Z5"
            />
          </div>
          <div>
            <label className="label">PAN</label>
            <input
              className="input uppercase"
              value={form.pan}
              maxLength={10}
              onChange={(e) => set("pan", e.target.value.toUpperCase())}
              placeholder="ABCDE1234F"
            />
          </div>
          <div>
            <label className="label">Phone</label>
            <input className="input" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="98765 43210" />
          </div>
          <div>
            <label className="label">PIN code</label>
            <input className="input" value={form.pin} onChange={(e) => set("pin", e.target.value)} maxLength={6} placeholder="620008" />
          </div>
          <div className="md:col-span-2">
            <label className="label">Business address</label>
            <textarea
              className="textarea"
              rows={2}
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              placeholder="Door no., street, area"
            />
          </div>
          <div>
            <label className="label">City / town</label>
            <input className="input" value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="Tiruchirappalli" />
          </div>
          <div>
            <label className="label">State</label>
            <select className="select" value={form.stateCode} onChange={(e) => set("stateCode", e.target.value)}>
              {INDIAN_STATES.map((state) => (
                <option key={state.code} value={state.code}>
                  {state.name} ({state.code})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-gold-700" />
            <h2 className="card-title">Invoice numbering</h2>
          </div>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Step 2</span>
        </div>
        <div className="card-body grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Invoice prefix</label>
            <input className="input uppercase" value={form.invoicePrefix} onChange={(e) => set("invoicePrefix", e.target.value.toUpperCase())} maxLength={12} />
          </div>
          <div>
            <label className="label">Starting invoice number</label>
            <input
              type="number"
              min={1}
              className="input"
              value={form.startNumber}
              onChange={(e) => set("startNumber", e.target.value)}
            />
          </div>
          <div>
            <label className="label">Financial year</label>
            <input className="input" value={form.financialYear} onChange={(e) => set("financialYear", e.target.value)} placeholder="2026-27" />
          </div>
          <p className="sm:col-span-3 text-[11.5px] text-ink-400">
            Invoice numbers are allocated transactionally when an invoice is issued. Example:{" "}
            <span className="font-semibold text-ink-600">
              {form.invoicePrefix || "INV"}/{form.financialYear || "2026-27"}/
              {String(Number(form.startNumber) || 1).padStart(4, "0")}
            </span>
          </p>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-gold-700" />
            <h2 className="card-title">Administrator account</h2>
          </div>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Step 3</span>
        </div>
        <div className="card-body grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="label">Administrator name *</label>
            <input required className="input" value={form.adminName} onChange={(e) => set("adminName", e.target.value)} placeholder="Owner / manager name" />
          </div>
          <div>
            <label className="label">Login email *</label>
            <input required type="email" className="input" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="admin@yourbusiness.in" />
          </div>
          <div>
            <label className="label">Password *</label>
            <input required type="password" minLength={8} className="input" value={form.password} onChange={(e) => set("password", e.target.value)} placeholder="Minimum 8 characters" />
          </div>
          <div>
            <label className="label">Confirm password *</label>
            <input required type="password" minLength={8} className="input" value={form.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} placeholder="Repeat password" />
          </div>

          <label className="md:col-span-2 flex cursor-pointer items-start gap-3 rounded-md border border-ink-200 bg-ink-50/60 px-3.5 py-3">
            <input
              type="checkbox"
              checked={form.loadDemo}
              onChange={(e) => set("loadDemo", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-ink-300 accent-gold-600"
            />
            <span>
              <span className="block text-[13px] font-semibold text-ink-800">Load sample demo catalogue</span>
              <span className="block text-[11.5px] text-ink-500">
                Adds four illustrative footwear products, sample customers and transporters. Uncheck
                for a completely clean business database. Illustrative GST rates only.
              </span>
            </span>
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-[11px] leading-relaxed text-ink-400">
          By completing setup you confirm that the rates, HSN classifications and tax settings will
          be verified for your business before issuing live tax invoices.
        </p>
        <button type="submit" className="btn-primary h-11 px-6" disabled={loading}>
          {loading ? <Spinner /> : null}
          {loading ? "Creating business..." : "Create business & continue"}
          {!loading ? <ArrowRight className="h-4 w-4" /> : null}
        </button>
      </div>
    </form>
  );
}
