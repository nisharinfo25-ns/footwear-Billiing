"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  ChevronRight,
  CreditCard,
  FilePlus2,
  FileText,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PackageSearch,
  ReceiptText,
  Settings,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/brand";
import { cn } from "@/lib/cn";
import type { Role } from "@/lib/types";

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ href: string; label: string; icon: React.ComponentType<{ className?: string }>; badge?: "eway"; admin?: boolean }>;
}> = [
  {
    label: "Billing",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/billing", label: "New Billing", icon: FilePlus2 },
      { href: "/invoices", label: "Invoice History", icon: ReceiptText },
      { href: "/eway", label: "E-Way Bill", icon: Truck, badge: "eway" },
    ],
  },
  {
    label: "Masters",
    items: [
      { href: "/products", label: "Products", icon: Package },
      { href: "/customers", label: "Customers", icon: Users },
      { href: "/transporters", label: "Transporters", icon: Truck },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/inventory", label: "Inventory", icon: Boxes },
      { href: "/accounts", label: "Accounts", icon: Wallet },
      { href: "/reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    label: "System",
    items: [{ href: "/settings", label: "Settings", icon: Settings, admin: true }],
  },
];

export function AppShell({
  children,
  userName,
  email,
  role,
  companyName,
  logoUrl,
  gstin,
  pendingEway,
}: {
  children: ReactNode;
  userName: string;
  email: string;
  role: Role;
  companyName: string;
  logoUrl: string | null;
  gstin: string | null;
  pendingEway: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    for (const href of ["/dashboard", "/billing", "/invoices", "/products", "/customers", "/eway"]) {
      router.prefetch(href);
    }
  }, [router]);

  const allItems = NAV_GROUPS.flatMap((g) => g.items);
  const current = allItems.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));

  async function logout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  }

  return (
    <div className="min-h-screen bg-[#f2f3f5]">
      {open ? (
        <button
          className="fixed inset-0 z-40 bg-ink-950/50 lg:hidden"
          onClick={() => setOpen(false)}
          aria-label="Close navigation"
        />
      ) : null}

      <aside
        className={cn(
          "app-sidebar fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col bg-ink-950 text-white transition-transform duration-150 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[66px] items-center justify-between border-b border-white/10 px-4">
          <Link href="/dashboard" className="min-w-0">
            <BrandMark name={companyName} logoUrl={logoUrl} dark compact />
          </Link>
          <button className="rounded p-1.5 text-ink-400 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-white/10 px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-500">Business</div>
          <div className="mt-1 truncate text-[12.5px] font-semibold text-ink-200">{companyName}</div>
          <div className="mt-0.5 text-[10.5px] text-ink-500">{gstin ? `GSTIN ${gstin}` : "GSTIN not configured"}</div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((item) => !item.admin || role === "admin");
            if (!items.length) return null;
            return (
              <div key={group.label} className="mb-1.5">
                <div className="section-label">{group.label}</div>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cn("nav-link", active && "nav-link-active")}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="flex-1">{item.label}</span>
                        {item.badge === "eway" && pendingEway > 0 ? (
                          <span className="rounded-full bg-gold-500 px-1.5 py-0.5 text-[9.5px] font-bold text-ink-950">
                            {pendingEway}
                          </span>
                        ) : null}
                        {active ? <ChevronRight className="h-3.5 w-3.5 text-gold-400/70" /> : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2.5 rounded-md bg-white/[0.04] px-2.5 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gold-500 text-[12px] font-bold text-ink-950">
              {userName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] font-semibold text-white">{userName}</div>
              <div className="truncate text-[10px] text-ink-400">
                {role === "admin" ? "Administrator" : "Billing Staff"}
              </div>
            </div>
            <button
              onClick={logout}
              disabled={signingOut}
              className="rounded p-1.5 text-ink-400 hover:bg-white/10 hover:text-white"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 truncate px-1 text-[9.5px] text-ink-600">{email}</div>
        </div>
      </aside>

      <div className="app-main-wrap min-h-screen lg:pl-[248px]">
        <header className="app-topbar sticky top-0 z-30 flex h-[66px] items-center gap-3 border-b border-ink-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button
            className="btn-ghost -ml-1 p-2 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="hidden text-[12px] text-ink-400 sm:inline">Workspace</span>
            <span className="hidden text-ink-300 sm:inline">/</span>
            <span className="truncate text-[13.5px] font-semibold text-ink-800">
              {current?.label ?? "Billing"}
            </span>
          </div>

          <div className="hidden items-center gap-2 text-[11px] text-ink-500 md:flex">
            <Landmark className="h-3.5 w-3.5 text-gold-600" />
            {role === "admin" ? "Admin access" : "Staff access"}
          </div>
          <Link href="/billing" className="btn-primary btn-sm">
            <FilePlus2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Billing</span>
            <span className="sm:hidden">Bill</span>
          </Link>
        </header>

        <main className="app-content">{children}</main>
      </div>
    </div>
  );
}
