"use client";

import { toast } from "@/components/ui/toast";

let pdfInFlight = false;

function createColorConverter(doc: Document): (val: string) => string {
  const canvas = doc.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return () => "#101828";

  return (colorStr: string): string => {
    try {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0, 0, 0, 0)";
      ctx.fillStyle = colorStr;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a === 0) return "rgba(0, 0, 0, 0)";
      if (a === 255) return `rgb(${r}, ${g}, ${b})`;
      return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
    } catch {
      return "#101828";
    }
  };
}

function normalizeCssText(css: string, toRgba: (val: string) => string): string {
  let out = css;
  // Iteratively resolve nested color functions from innermost outward (handles color-mix(in oklab, oklch(...), ...))
  for (let pass = 0; pass < 3; pass++) {
    const next = out.replace(
      /(oklab|oklch|lab|lch|color-mix|color)\((?:[^()]+|\([^()]*\))*\)/gi,
      (match) => {
        if (/var\(/i.test(match)) return "#101828";
        return toRgba(match);
      },
    );
    if (next === out) break;
    out = next;
  }
  return out;
}

function collectCssRulesText(rules: CSSRuleList | undefined): string {
  if (!rules) return "";
  let out = "";
  for (const rule of Array.from(rules)) {
    const anyRule = rule as unknown as { cssRules?: CSSRuleList; cssText: string };
    if (anyRule.cssRules && anyRule.cssRules.length > 0) {
      out += collectCssRulesText(anyRule.cssRules) + "\n";
    } else {
      out += rule.cssText + "\n";
    }
  }
  return out;
}

function prepareClonedDocument(
  liveDoc: Document,
  clonedDoc: Document,
  targetId: string,
) {
  const toRgba = createColorConverter(liveDoc);

  // 1. Collect & normalize ALL live stylesheets (including external Tailwind v4 <link> CSS)
  let allNormalizedCss = "";
  for (const sheet of Array.from(liveDoc.styleSheets)) {
    try {
      const raw = collectCssRulesText(sheet.cssRules);
      if (raw) allNormalizedCss += normalizeCssText(raw, toRgba) + "\n";
    } catch {
      // Cross-origin stylesheet: ignore
    }
  }

  // Remove all <link rel="stylesheet"> and <style> from clonedDoc so html2canvas never parses raw oklch()
  for (const el of Array.from(clonedDoc.querySelectorAll('link[rel="stylesheet"], style'))) {
    el.remove();
  }
  const cleanStyle = clonedDoc.createElement("style");
  cleanStyle.textContent = allNormalizedCss;
  clonedDoc.head.appendChild(cleanStyle);

  // 2. Also normalize computed color properties directly on the target subtree
  const liveRoot = liveDoc.getElementById(targetId);
  const clonedRoot = clonedDoc.getElementById(targetId);
  if (liveRoot && clonedRoot) {
    clonedRoot.style.backgroundColor = "#ffffff";
    clonedRoot.style.color = "#101828";

    const liveEls = [liveRoot, ...Array.from(liveRoot.querySelectorAll<HTMLElement>("*"))];
    const clonedEls = [clonedRoot, ...Array.from(clonedRoot.querySelectorAll<HTMLElement>("*"))];
    const colorProps = [
      "color",
      "backgroundColor",
      "borderTopColor",
      "borderRightColor",
      "borderBottomColor",
      "borderLeftColor",
      "outlineColor",
    ] as const;

    for (let i = 0; i < Math.min(liveEls.length, clonedEls.length); i++) {
      const orig = liveEls[i];
      const clone = clonedEls[i];
      const cs = liveDoc.defaultView?.getComputedStyle(orig);
      if (!cs) continue;
      for (const prop of colorProps) {
        const val = cs[prop];
        if (val && /oklab|oklch|\blab\(|\blch\(|color-mix|color\(/i.test(val)) {
          clone.style[prop] = toRgba(val);
        }
      }
      if (cs.boxShadow && /oklab|oklch|\blab\(|\blch\(|color-mix|color\(/i.test(cs.boxShadow)) {
        clone.style.boxShadow = "none";
      }
    }

    for (const el of Array.from(clonedRoot.querySelectorAll<HTMLElement>(".no-print"))) {
      el.style.display = "none";
    }
    for (const img of Array.from(clonedRoot.querySelectorAll("img"))) {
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
        prepareClonedDocument(document, clonedDoc, elementId);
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
