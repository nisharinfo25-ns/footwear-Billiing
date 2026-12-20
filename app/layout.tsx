import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./print.css";
import { Toaster } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: {
    default: "Footwear Billing & GST Software",
    template: "%s | Footwear Billing",
  },
  description: "Wholesale & retail footwear billing, GST invoicing, purchase, inventory and credit ledger software.",
};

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
