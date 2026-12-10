import { redirect } from "next/navigation";
import { Building2, Database, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { SetupForm } from "@/components/auth/setup-form";
import { getSession, hasAnyAccounts } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Initial Setup" };

export default async function SetupPage() {
  let accounts = false;
  try {
    accounts = await hasAnyAccounts();
  } catch {
    accounts = false;
  }

  if (accounts) {
    let session = null;
    try {
      session = await getSession();
    } catch {
      session = null;
    }
    redirect(session ? "/dashboard" : "/login");
  }

  return (
    <div className="min-h-screen bg-[#f2f3f5]">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <BrandMark />
          <div className="hidden items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-400 sm:flex">
            <ShieldCheck className="h-4 w-4 text-emerald-600" /> Secure first-time setup
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-8">
        <div className="mb-6 max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-gold-300 bg-gold-50 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-gold-800">
            <Building2 className="h-3.5 w-3.5" /> One-time business setup
          </div>
          <h1 className="text-[30px] font-bold tracking-tight text-ink-900">Set up your billing business</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-500">
            Create the company profile and the first administrator account. Logo, bank details,
            signature and printing preferences can be completed later in Business Settings.
          </p>
        </div>

        <div className="mb-5 flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-[12.5px] leading-relaxed text-blue-900">
          <Database className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            This installation stores its data in the configured database. Public registration is
            disabled — this page can only be used once, before any staff accounts exist.
          </p>
        </div>

        <SetupForm />
      </main>
    </div>
  );
}
