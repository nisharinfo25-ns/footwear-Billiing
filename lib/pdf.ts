"use client";

import { toast } from "@/components/ui/toast";

let pdfInFlight = false;

function normalizeCssText(css: string, toRgba: (val: string) => string): string {
  return css.replace(
    /(oklab|oklch|lab|lch|color-mix|color)\((?:[^()]+|\([^()]*\))*\)/gi,
    (match) => toRgba(match),
  );
}

function normalizeCssColorsForCanvas(doc: Document, targetId: string) {
  const probe = doc.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const ctx = probe.getContext("2d");
  if (!ctx) return;

  const toRgba = (colorStr: string): string => {
    try {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#101828";
      ctx.fillStyle = colorStr;
      return ctx.fillStyle || "#101828";
    } catch {
      return "#101828";
    }
  };

  // 1. Normalize inline <style> tags
  for (const sheet of Array.from(doc.querySelectorAll("style"))) {
    const css = sheet.textContent || "";
    if (/oklab|oklch|\blab\(|\blch\(|color-mix|color\(/i.test(css)) {
      sheet.textContent = normalizeCssText(css, toRgba);
    }
  }

  // 2. Normalize external <link rel="stylesheet"> stylesheets (Tailwind v4 production CSS)
  for (const link of Array.from(doc.querySelectorAll('link[rel="stylesheet"]'))) {
    const sheet = (link as HTMLLinkElement).sheet;
    if (!sheet) continue;
    try {
      const rules = Array.from(sheet.cssRules || []);
      const combined = rules.map((r) => r.cssText).join("\n");
      const replacement = doc.createElement("style");
      replacement.textContent = normalizeCssText(combined, toRgba);
      link.parentNode?.replaceChild(replacement, link);
    } catch {
      // Cross-origin stylesheet: skip safely
    }
  }

  // 3. Hide .no-print inside clone & drop broken images that could taint/abort canvas
  for (const el of Array.from(doc.querySelectorAll(".no-print"))) {
    (el as HTMLElement).style.display = "none";
  }
  const root = doc.getElementById(targetId);
  if (root) {
    root.style.backgroundColor = "#ffffff";
    root.style.color = "#101828";
    for (const img of Array.from(root.querySelectorAll("img"))) {
      if (!img.complete || img.naturalWidth === 0) {
        img.remove();
      }
    }
  }
}

export async function downloadPdf(elementId: string, filename: string) {
  if (pdfInFlight) {
    toast("PDF generation already in progress...", "info");
    return;
  }
  const element = document.getElementById(elementId);
  if (!element) {
    toast("Printable report section not found on this page.", "error");
    return;
  }

  pdfInFlight = true;
  toast("Generating PDF...", "info");
  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import("html2canvas"),
      import("jspdf"),
    ]);

    const width = Math.max(element.scrollWidth, element.offsetWidth, 794);
    const height = Math.max(element.scrollHeight, element.offsetHeight, 200);

    const canvas = await html2canvas(element, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      allowTaint: true,
      logging: false,
      width,
      height,
      windowWidth: width,
      windowHeight: height,
      onclone: (clonedDoc) => {
        normalizeCssColorsForCanvas(clonedDoc, elementId);
      },
    });

    if (!canvas.width || !canvas.height) {
      throw new Error("Rendered document canvas is empty.");
    }

    const orientation = canvas.width > canvas.height * 1.15 ? "landscape" : "portrait";
    const pdf = new jsPDF({ orientation, unit: "mm", format: "a4", compress: true });
    const pageWidth = orientation === "landscape" ? 297 : 210;
    const pageHeight = orientation === "landscape" ? 210 : 297;
    const imageWidth = pageWidth;
    const imageHeight = (canvas.height * imageWidth) / canvas.width;

    if (imageHeight <= pageHeight + 1) {
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, imageWidth, imageHeight);
    } else {
      const pageHeightPx = Math.floor((canvas.width * pageHeight) / pageWidth);
      let offset = 0;
      let page = 0;
      while (offset < canvas.height) {
        const sliceHeight = Math.min(pageHeightPx, canvas.height - offset);
        const slice = document.createElement("canvas");
        slice.width = canvas.width;
        slice.height = sliceHeight;
        const ctx = slice.getContext("2d");
        if (!ctx) break;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, slice.width, slice.height);
        ctx.drawImage(canvas, 0, offset, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
        if (page > 0) pdf.addPage();
        const sliceHeightMm = (sliceHeight * pageWidth) / canvas.width;
        pdf.addImage(slice.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, pageWidth, sliceHeightMm);
        offset += sliceHeight;
        page += 1;
      }
    }

    pdf.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
    toast("PDF downloaded.");
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not generate PDF. Please try again.", "error");
  } finally {
    pdfInFlight = false;
  }
}
