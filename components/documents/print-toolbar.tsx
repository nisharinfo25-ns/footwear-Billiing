"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Download, Printer } from "lucide-react";
import Link from "next/link";
import { Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { downloadPdf } from "@/lib/pdf";

export function PrintToolbar({
  documentId,
  filename,
  backHref,
  backLabel = "Back",
  autoPrint = false,
  children,
}: {
  documentId: string;
  filename: string;
  backHref: string;
  backLabel?: string;
  autoPrint?: boolean;
  children?: React.ReactNode;
}) {
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!autoPrint) return;
    const timer = window.setTimeout(() => window.print(), 700);
    return () => window.clearTimeout(timer);
  }, [autoPrint]);

  async function download() {
    setDownloading(true);
    try {
      await downloadPdf(documentId, filename);
      toast("PDF downloaded.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not generate PDF.", "error");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={backHref} className="btn-outline btn-sm">
          <ArrowLeft className="h-3.5 w-3.5" /> {backLabel}
        </Link>
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => window.print()} className="btn-dark btn-sm">
          <Printer className="h-3.5 w-3.5" /> Print
        </button>
        <button type="button" onClick={download} className="btn-primary btn-sm" disabled={downloading}>
          {downloading ? <Spinner /> : <Download className="h-3.5 w-3.5" />}
          {downloading ? "Preparing..." : "Download PDF"}
        </button>
      </div>
    </div>
  );
}
