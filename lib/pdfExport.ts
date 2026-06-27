import { jsPDF } from "jspdf";
import type { PageAudit } from "./checklistSchema";

export function exportAuditToPdf(audit: PageAudit) {
  const doc = new jsPDF();
  const lineHeight = 6;
  let y = 15;

  doc.setFontSize(16);
  doc.text("Webflow QA Report", 14, y);
  y += lineHeight + 2;

  doc.setFontSize(10);
  doc.text(`Page: ${audit.pageName}`, 14, y);
  y += lineHeight;
  doc.text(`URL: ${audit.pageUrl}`, 14, y);
  y += lineHeight;
  doc.text(`Built by: ${audit.builtBy}    Date: ${audit.date}`, 14, y);
  y += lineHeight + 4;

  const sections = [...new Set(audit.items.map((i) => i.section))];

  for (const section of sections) {
    if (y > 270) {
      doc.addPage();
      y = 15;
    }
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(section, 14, y);
    y += lineHeight;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);

    for (const item of audit.items.filter((i) => i.section === section)) {
      if (y > 280) {
        doc.addPage();
        y = 15;
      }
      const mark =
        item.status === "pass"
          ? "[PASS]"
          : item.status === "fail"
            ? "[FAIL]"
            : item.status === "skipped"
              ? "[SKIPPED]"
              : "[NOT CHECKED]";
      const line = `${mark} ${item.label}`;
      doc.text(line, 16, y);
      y += lineHeight;
      if (item.result) {
        const wrapped = doc.splitTextToSize(`  - ${item.result}`, 175);
        doc.text(wrapped, 18, y);
        y += lineHeight * wrapped.length;
      }
      if (item.notes) {
        const wrapped = doc.splitTextToSize(`  Note: ${item.notes}`, 175);
        doc.text(wrapped, 18, y);
        y += lineHeight * wrapped.length;
      }
    }
    y += 4;
  }

  const safeName = audit.pageName.replace(/[^a-z0-9\-_]+/gi, "_") || "page";
  doc.save(`webflow-qa-${safeName}.pdf`);
}
