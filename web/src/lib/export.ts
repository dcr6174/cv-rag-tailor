/**
 * Client-side exports. The DOCX is built in the tab with the same library the
 * local app uses for its own DOCX output, so nothing is sent anywhere.
 */

import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import type { Analysis } from "./pipeline";
import type { CoverageStatus } from "./coverage";

const STATUS_WORD: Record<CoverageStatus, string> = {
  covered: "Covered",
  partial: "Partly covered",
  missing: "Not found",
};

export function reportMarkdown(analysis: Analysis): string {
  const { result, checks } = analysis;
  const out: string[] = [];
  out.push("# Requirement coverage");
  out.push("");
  out.push(`Job description: ${analysis.jdWords} words. CV: ${analysis.cv.words} words.`);
  out.push("");
  out.push(
    `Covered ${result.coverage.covered}, partly covered ${result.coverage.partial}, not found ${result.coverage.missing}. ` +
      "These are counts of requirements, not a score.",
  );
  out.push("");
  for (const row of result.coverage.rows) {
    out.push(`## ${STATUS_WORD[row.status]}: ${row.requirement.text}`);
    out.push(`Kind: ${row.requirement.kind}`);
    if (row.coveredSkills.length) out.push(`Skills found: ${row.coveredSkills.join(", ")}`);
    if (row.missingSkills.length) out.push(`Skills missing: ${row.missingSkills.join(", ")}`);
    for (const evidence of row.evidenceLines) out.push(`Line ${evidence.line}: ${evidence.text}`);
    if (row.note) out.push(row.note);
    out.push("");
  }
  out.push("## Missing keywords");
  for (const group of result.gaps) {
    out.push(`- ${group.label}: ${group.items.map((item) => item.skill).join(", ")}`);
  }
  out.push("");
  out.push("## Parseability");
  for (const check of checks) out.push(`- ${check.status.toUpperCase()} ${check.name}: ${check.detail}`);
  out.push("");
  out.push("## Tailored draft");
  out.push("");
  out.push(result.tailoredCv);
  return out.join("\n");
}

export async function buildDocx(analysis: Analysis): Promise<Blob> {
  const { result } = analysis;
  const children: Paragraph[] = [];

  const title = result.units.find((unit) => unit.section === "header");
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: title ? title.text : "Tailored CV", bold: true, size: 32 })],
    }),
  );

  let current = "header";
  for (const unit of result.units) {
    if (unit.section !== current) {
      current = unit.section;
      const label = current === "summary" ? "TARGETED SUMMARY" : current.toUpperCase();
      children.push(new Paragraph({ text: label, heading: HeadingLevel.HEADING_2, spacing: { before: 240 } }));
    }
    if (unit.section === "header") continue;
    children.push(new Paragraph({ text: unit.text, spacing: { after: 80 } }));
  }

  children.push(new Paragraph({ text: "REQUIREMENT COVERAGE", heading: HeadingLevel.HEADING_2, spacing: { before: 320 } }));
  children.push(
    new Paragraph({
      text:
        `Covered ${result.coverage.covered}, partly covered ${result.coverage.partial}, ` +
        `not found ${result.coverage.missing}. Counts of requirements, not a score.`,
      spacing: { after: 120 },
    }),
  );
  for (const row of result.coverage.rows) {
    children.push(
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: `${STATUS_WORD[row.status]}: `, bold: true }),
          new TextRun({ text: row.requirement.text }),
        ],
      }),
    );
    for (const evidence of row.evidenceLines) {
      children.push(new Paragraph({ text: `Line ${evidence.line}: ${evidence.text}`, indent: { left: 360 } }));
    }
    if (row.missingSkills.length) {
      children.push(new Paragraph({ text: `Missing: ${row.missingSkills.join(", ")}`, indent: { left: 360 } }));
    }
  }

  if (result.gaps.length) {
    children.push(new Paragraph({ text: "MISSING KEYWORDS", heading: HeadingLevel.HEADING_2, spacing: { before: 320 } }));
    for (const group of result.gaps) {
      children.push(
        new Paragraph({
          text: `${group.label}: ${group.items.map((item) => item.skill).join(", ")}`,
          spacing: { after: 60 },
        }),
      );
    }
  }

  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
