"use client";

function normalizeCssColorsForCanvas(doc: Document) {
  const probe = doc.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const ctx = probe.getContext("2d");
  if (!ctx) return;

  const toRgba = (colorStr: string): string => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000000";
    ctx.fillStyle = colorStr;
    return ctx.fillStyle || "#000000";
  };

  // Replace oklab/oklch/lab/lch/color() inside inline <style> sheets
  for (const sheet of Array.from(doc.querySelectorAll("style"))) {
    const css = sheet.textContent || "";
    if (/oklab|oklch|\blab\(|\blch\(|color\(/i.test(css)) {
      sheet.textContent = css.replace(
        /(oklab|oklch|lab|lch|color)\([^)]*\)/gi,
        (match) => toRgba(match),
      );
    }
  }
}

export async function downloadPdf(elementId: string, filename: string) {
  const element = document.getElementById(elementId);
  if (!element) throw new Error("Document not found");

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);

  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: "#ffffff",
    useCORS: true,
    allowTaint: true,
    logging: false,
    windowWidth: element.scrollWidth,
    windowHeight: element.scrollHeight,
    onclone: (clonedDoc) => {
      normalizeCssColorsForCanvas(clonedDoc);
    },
  });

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
}
