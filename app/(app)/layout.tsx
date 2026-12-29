import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { AppShell } from "@/components/shell/app-shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <AppShell
      userName={session.user.name}
      email={session.user.email}
      role={session.user.role}
      companyName={session.companyName}
      softwareDisplayName={session.softwareDisplayName}
      logoUrl={session.logoUrl}
      gstin={session.settings.gstin}
    >
      {children}
    </AppShell>
  );
}
