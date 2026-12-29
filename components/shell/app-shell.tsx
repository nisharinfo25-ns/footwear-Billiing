"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  Building2,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/brand";
import { cn } from "@/lib/cn";
import type { Role } from "@/lib/types";

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  admin?: boolean;
}> = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/billing", label: "Billing", icon: FilePlus2 },
  { href: "/purchases", label: "Purchase", icon: ShoppingBag },
  { href: "/inventory", label: "Inventory", icon: Boxes },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/suppliers", label: "Suppliers", icon: Building2 },
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings, admin: true },
];

export function AppShell({
  children,
  userName,
  email,
  role,
  companyName,
  softwareDisplayName,
  logoUrl,
  gstin,
}: {
  children: ReactNode;
  userName: string;
  email: string;
  role: Role;
  companyName: string;
  softwareDisplayName: string;
  logoUrl: string | null;
  gstin: string | null;
  pendingEway?: number;
}) {
  const displayName = (softwareDisplayName || "").trim() || companyName || "Footwear Billing Software";
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    for (const item of NAV_ITEMS) {
      router.prefetch(item.href);
    }
  }, [router]);

  const visibleItems = NAV_ITEMS.filter((item) => !item.admin || role === "admin");
  const current = visibleItems.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));

  async function logout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#101828]">
      {open ? (
        <button
          className="fixed inset-0 z-40 bg-[#081A38]/50 lg:hidden"
          onClick={() => setOpen(false)}
          aria-label="Close navigation"
        />
      ) : null}

      <aside
        className={cn(
          "app-sidebar fixed inset-y-0 left-0 z-50 flex flex-col bg-[#081A38] text-white transition-all duration-150 lg:translate-x-0",
          collapsed ? "w-[68px]" : "w-[236px]",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[60px] items-center justify-between border-b border-white/10 px-3">
          {!collapsed ? (
            <Link href="/dashboard" className="min-w-0 flex-1">
              <BrandMark name={displayName} logoUrl={logoUrl} dark compact />
            </Link>
          ) : (
            <Link href="/dashboard" className="mx-auto flex h-9 w-9 items-center justify-center rounded-md bg-[#155EEF] text-xs font-bold text-white">
              {displayName.slice(0, 2).toUpperCase()}
            </Link>
          )}
          <button
            type="button"
            className="hidden rounded p-1 text-slate-300 hover:bg-white/10 lg:inline-flex"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <button className="rounded p-1.5 text-slate-300 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {!collapsed ? (
          <div className="border-b border-white/10 px-3.5 py-2.5">
            <div className="truncate text-[12px] font-semibold text-slate-100">{displayName}</div>
            <div className="mt-0.5 truncate text-[10.5px] text-slate-400">
              {companyName !== displayName ? companyName : gstin ? `GSTIN: ${gstin}` : "Wholesale Billing"}
            </div>
          </div>
        ) : null}

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-[#155EEF] text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white",
                  collapsed && "justify-center px-0",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed ? <span className="flex-1 truncate">{item.label}</span> : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-2.5">
          <div className={cn("flex items-center gap-2 rounded-md bg-white/[0.06] px-2 py-1.5", collapsed && "justify-center")}>
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#155EEF] text-[11px] font-bold text-white">
              {userName.slice(0, 1).toUpperCase()}
            </div>
            {!collapsed ? (
              <>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold text-white">{userName}</div>
                  <div className="truncate text-[10px] text-slate-400">{role === "admin" ? "Administrator" : "Staff"}</div>
                </div>
                <button
                  onClick={logout}
                  disabled={signingOut}
                  className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : null}
          </div>
          {!collapsed ? <div className="mt-1.5 truncate px-1 text-[9.5px] text-slate-400">{email}</div> : null}
        </div>
      </aside>

      <div className={cn("app-main-wrap min-h-screen transition-all duration-150", collapsed ? "lg:pl-[68px]" : "lg:pl-[236px]")}>
        <header className="app-topbar sticky top-0 z-30 flex h-[60px] items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button
            className="btn-ghost -ml-1 p-2 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="hidden text-[12px] font-medium text-slate-500 sm:inline">{displayName}</span>
            <span className="hidden text-slate-300 sm:inline">/</span>
            <span className="truncate text-[13.5px] font-semibold text-[#101828]">
              {current?.label ?? "Dashboard"}
            </span>
          </div>

          <div className="hidden items-center gap-1.5 text-[11px] text-slate-500 md:flex">
            <Landmark className="h-3.5 w-3.5 text-[#155EEF]" />
            {role === "admin" ? "Admin" : "Staff"}
          </div>
          <Link href="/billing" className="btn-primary btn-sm">
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>New Sales Bill</span>
          </Link>
        </header>

        <main
          className="app-content"
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.defaultPrevented || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
            const target = e.target as HTMLElement | null;
            if (!target) return;
            const tag = target.tagName;
            if (tag !== "INPUT" && tag !== "SELECT") return;
            if (target instanceof HTMLInputElement) {
              const t = target.type;
              if (t === "submit" || t === "button" || t === "checkbox" || t === "radio" || t === "file") return;
            }
            if (target.dataset.enterHandled === "true") return;
            const scope = target.closest("form, [role='dialog'], section, main") ?? document;
            const fields = Array.from(
              scope.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
                "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='file']):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled]):not([readonly])",
              ),
            ).filter((el) => el.offsetParent !== null && el.tabIndex !== -1);
            const idx = fields.indexOf(target as HTMLInputElement | HTMLSelectElement);
            if (idx >= 0 && idx + 1 < fields.length) {
              e.preventDefault();
              const next = fields[idx + 1];
              next.focus();
              if (next instanceof HTMLInputElement && typeof next.select === "function") {
                next.select();
              }
            }
          }}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
