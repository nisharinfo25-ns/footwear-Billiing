import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./print.css";
import { Toaster } from "@/components/ui/toast";
import { getPublicBranding } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  let title = "Footwear Billing Software";
  try {
    const branding = await getPublicBranding();
    if (branding?.softwareDisplayName) {
      title = branding.softwareDisplayName;
    }
  } catch {
    // keep default
  }
  return {
    title: {
      default: title,
      template: `%s | ${title}`,
    },
    description: "Wholesale & retail footwear billing, purchase, inventory and credit ledger software.",
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#081A38",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN">
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
