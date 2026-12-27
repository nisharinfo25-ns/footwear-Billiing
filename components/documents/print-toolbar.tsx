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
  const [paperSize, setPaperSize] = useState<"A4" | "A5">("A4");

  useEffect(() => {
    const el = document.getElementById(documentId)?.querySelector(".a4-sheet");
    if (!el) return;
    if (paperSize === "A5") el.classList.add("a5-sheet");
    else el.classList.remove("a5-sheet");
  }, [documentId, paperSize]);

  useEffect(() => {
    if (!autoPrint) return;
    const timer = window.setTimeout(() => window.print(), 700);
    return () => window.clearTimeout(timer);
  }, [autoPrint]);

  async function download() {
    setDownloading(true);
    try {
      await downloadPdf(documentId, filename);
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
        <div className="inline-flex rounded-md border border-ink-200 bg-white p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setPaperSize("A4")}
            className={`rounded px-2 py-1 ${paperSize === "A4" ? "bg-[#081A38] text-white" : "text-ink-600 hover:bg-ink-50"}`}
          >
            A4
          </button>
          <button
            type="button"
            onClick={() => setPaperSize("A5")}
            className={`rounded px-2 py-1 ${paperSize === "A5" ? "bg-[#081A38] text-white" : "text-ink-600 hover:bg-ink-50"}`}
          >
            A5
          </button>
        </div>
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
