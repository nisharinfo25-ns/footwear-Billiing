import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign In" };

export default async function SetupPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");
  redirect("/login");
}
