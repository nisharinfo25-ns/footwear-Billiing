import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./print.css";
import { Toaster } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: {
    default: "Footwear GST Billing",
    template: "%s | Footwear GST Billing",
  },
  description: "Wholesale footwear GST billing, inventory, accounts and demo e-way bill software.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0b0d",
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
