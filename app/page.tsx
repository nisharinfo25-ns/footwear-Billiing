import { redirect } from "next/navigation";
import { getSession, hasAnyAccounts } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function RootPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");
  const accounts = await hasAnyAccounts();
  redirect(accounts ? "/login" : "/setup");
}
