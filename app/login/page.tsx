import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { LoginForm } from "@/components/auth/login-form";
import { getPublicBranding, getSession, hasAnyAccounts } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign In" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; setup?: string }>;
}) {
  const accounts = await hasAnyAccounts();
  if (!accounts) redirect("/setup");

  let session = null;
  try {
    session = await getSession();
  } catch {
    session = null;
  }
  if (session) redirect("/dashboard");

  const branding = await getPublicBranding();
  const params = await searchParams;

  return (
    <div className="grid min-h-screen bg-[#f4f4f5] lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink-950 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, #c8a24a 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
        />
        <div className="relative">
          <BrandMark name={branding?.companyName} logoUrl={branding?.logoUrl} dark />
          <div className="mt-16 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-300">
              <Sparkles className="h-3.5 w-3.5" /> Wholesale Footwear ERP
            </div>
            <h1 className="mt-5 font-serif text-[38px] font-bold leading-[1.15] tracking-tight xl:text-[46px]">
              GST billing built for
              <span className="block text-gold-400">fast counter sales.</span>
            </h1>
            <p className="mt-4 max-w-md text-[14px] leading-relaxed text-ink-300">
              Invoice, stock, customer ledger, GST reports and demo e-way bills in one focused
              workspace. Keyboard-first billing for busy wholesale counters.
            </p>
          </div>
        </div>
        <div className="relative mt-12 grid gap-3 text-[13px] text-ink-300 sm:grid-cols-2">
          {[
            "Sequential, duplicate-safe invoicing",
            "Accurate CGST / SGST / IGST calculation",
            "A4 traditional tax invoice printing",
            "Demo E-Way Bill with scannable QR",
          ].map((item) => (
            <div key={item} className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex min-h-screen flex-col justify-center px-5 py-10 sm:px-10 lg:px-14">
        <div className="mx-auto w-full max-w-[420px]">
          <div className="mb-8 lg:hidden">
            <BrandMark name={branding?.companyName} logoUrl={branding?.logoUrl} />
          </div>
          <div className="mb-6">
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-ink-200 bg-white text-gold-700 shadow-sm">
              <LockKeyhole className="h-5 w-5" />
            </div>
            <h2 className="text-[26px] font-bold tracking-tight text-ink-900">Sign in to billing</h2>
            <p className="mt-1 text-[13px] text-ink-500">
              {branding?.companyName
                ? `Authorised access for ${branding.companyName}.`
                : "Authorised billing staff access."}
            </p>
          </div>

          {params.setup ? (
            <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12px] text-emerald-800">
              Business setup complete. Sign in with the administrator account you created.
            </div>
          ) : null}

          <LoginForm nextPath={params.next} />

          <div className="mt-6 flex items-center gap-2 text-[11px] text-ink-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Protected route access · Role-based permissions · Server-side authorisation
          </div>

          <div className="mt-8 border-t border-ink-200 pt-4 text-[11px] text-ink-400">
            New business installation?{" "}
            <Link href="/setup" className="font-semibold text-gold-700 hover:underline">
              Run initial setup
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
