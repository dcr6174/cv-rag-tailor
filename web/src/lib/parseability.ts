/**
 * ATS parseability checks.
 *
 * Text checks are a port of `src/cv_tailor/parseability.py`. The browser build
 * adds layout checks because it can see the actual file: text columns, ruling
 * lines, images, repeated page headers, rotated text and broken glyph maps in
 * a PDF, or tables, text boxes and section columns in a DOCX.
 *
 * These checks answer one question: will this file survive parsing into
 * fields? They do not predict a ranking, and nothing here is a score.
 */

import { DATE_RANGE } from "./evidence";
import { EMAIL, PHONE, STANDARD_SECTIONS } from "./text";

export type CheckStatus = "pass" | "warn" | "fail";

export interface ParseabilityCheck {
  id: string;
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface LayoutFacts {
  kind: "pdf" | "docx" | "text";
  pages: number;
  /** Widest number of text columns found on any page. */
  columns: number;
  tables: boolean;
  images: number;
  /** Text repeated at the top or bottom of most pages. */
  repeatedHeaderFooter: string[];
  rotatedTextLines: number;
  /** Characters that did not map to a real Unicode character. */
  glyphProblems: number;
  /** DOCX only: text stored in headers or footers. */
  headerFooterText: string[];
}

const TABLE_CHARS = /\|{1,}| {3,}\S+ {3,}\S+/;

function lines(cv: string): string[] {
  return cv.split(/\r?\n/).filter((line) => line.trim().length > 0);
}

function standardHeadings(cv: string): { found: string[]; nonStandard: string[] } {
  const found: string[] = [];
  const nonStandard: string[] = [];
  const rows = lines(cv);
  const first = rows[0]?.trim() ?? "";
  for (const row of rows) {
    const clean = row.trim().replace(/:$/, "");
    if (!clean || clean.length > 50) continue;
    const upper = clean === clean.toUpperCase() && /[A-Z]/.test(clean);
    if (upper || clean.toLowerCase() in STANDARD_SECTIONS) {
      found.push(clean);
      if (!(clean.toLowerCase() in STANDARD_SECTIONS) && clean !== first) nonStandard.push(clean);
    }
  }
  return { found, nonStandard };
}

function estimatedPages(cv: string): number {
  const rows = lines(cv);
  const wrapped = rows.reduce((sum, line) => sum + Math.max(1, Math.floor(line.length / 95) + 1), 0);
  return Math.max(1, Math.round(wrapped / 48));
}

export function checkTextParseability(cv: string, layout: LayoutFacts | null): ParseabilityCheck[] {
  const checks: ParseabilityCheck[] = [];
  const rows = lines(cv);
  const kind = layout?.kind ?? "text";

  // Layout: real geometry for PDF and DOCX, character hints for plain text.
  if (layout && kind !== "text") {
    checks.push({
      id: "columns",
      name: "Single-column layout",
      status: layout.columns >= 2 ? "fail" : "pass",
      detail:
        layout.columns >= 2
          ? `${layout.columns} text columns found. Parsers read across the page and interleave the columns, so the order of your lines breaks.`
          : "One text column. Parsers read it top to bottom in the order you wrote it.",
    });
    checks.push({
      id: "tables",
      name: "No tables or text boxes",
      status: layout.tables ? "fail" : "pass",
      detail: layout.tables
        ? "A table or text box was found. Cell text often comes out in the wrong order, or is dropped entirely."
        : "No tables or text boxes. Everything sits in normal paragraphs.",
    });
    checks.push({
      id: "graphics",
      name: "Nothing trapped in images",
      status: layout.images === 0 ? "pass" : "warn",
      detail:
        layout.images === 0
          ? "No images found. All of your text is real text."
          : `${layout.images} image${layout.images === 1 ? "" : "s"} found. Any text inside them is invisible to a parser; keep contact details and skills as typed text.`,
    });
    checks.push({
      id: "headerfooter",
      name: "No repeated page headers or footers",
      status: layout.repeatedHeaderFooter.length || layout.headerFooterText.length ? "warn" : "pass",
      detail:
        layout.repeatedHeaderFooter.length || layout.headerFooterText.length
          ? `Repeated text outside the body: ${[...layout.repeatedHeaderFooter, ...layout.headerFooterText]
              .slice(0, 3)
              .map((t) => `"${t.slice(0, 40)}"`)
              .join(", ")}. Some parsers glue it to the first job on every page.`
          : "Nothing repeats at the top or bottom of pages.",
    });
    checks.push({
      id: "rotation",
      name: "No rotated text",
      status: layout.rotatedTextLines > 0 ? "warn" : "pass",
      detail:
        layout.rotatedTextLines > 0
          ? `${layout.rotatedTextLines} rotated line${layout.rotatedTextLines === 1 ? "" : "s"} found, usually a sidebar. Parsers commonly skip these.`
          : "All text runs left to right.",
    });
    checks.push({
      id: "glyphs",
      name: "Characters extract cleanly",
      status: layout.glyphProblems > 2 ? "warn" : "pass",
      detail:
        layout.glyphProblems > 2
          ? `${layout.glyphProblems} characters came out unmapped or as replacement marks. A custom font encoding can turn words into gibberish in the parsed copy.`
          : "Every character mapped to a real letter.",
    });
    checks.push({
      id: "length",
      name: "Length within two pages",
      status: layout.pages <= 2 ? "pass" : "warn",
      detail: `The file has ${layout.pages} page${layout.pages === 1 ? "" : "s"}.`,
    });
  } else {
    const tableLines = rows.filter((line) => line.includes("|") || line.includes("\t") || TABLE_CHARS.test(line));
    checks.push({
      id: "layout",
      name: "Single-column layout",
      status: tableLines.length ? "fail" : "pass",
      detail: tableLines.length
        ? `${tableLines.length} line${tableLines.length === 1 ? "" : "s"} use table or column characters. Export to PDF or DOCX and check again, because parsers often scramble these.`
        : "No tables, tabs or multi-column markers found.",
    });
    checks.push({
      id: "length",
      name: "Length within two pages",
      status: estimatedPages(cv) <= 2 ? "pass" : "warn",
      detail: `Estimated at about ${estimatedPages(cv)} page${estimatedPages(cv) === 1 ? "" : "s"} of plain text.`,
    });
  }

  const { found, nonStandard } = standardHeadings(cv);
  if (found.length === 0) {
    checks.push({
      id: "sections",
      name: "Standard section names",
      status: "warn",
      detail: "No recognizable section headings. Parsers look for Summary, Experience, Education and Skills.",
    });
  } else if (nonStandard.length) {
    checks.push({
      id: "sections",
      name: "Standard section names",
      status: "warn",
      detail: `Non-standard headings: ${nonStandard.slice(0, 5).join(", ")}. A parser may file those lines under "other".`,
    });
  } else {
    checks.push({
      id: "sections",
      name: "Standard section names",
      status: "pass",
      detail: "All headings use names parsers recognize.",
    });
  }

  const hasEmail = EMAIL.test(cv);
  const hasPhone = PHONE.test(cv);
  checks.push({
    id: "contact",
    name: "Machine-readable contact details",
    status: hasEmail && hasPhone ? "pass" : "warn",
    detail:
      hasEmail && hasPhone
        ? "Email and phone found as plain text."
        : `Missing ${!hasEmail ? "an email address" : "a phone number"} as plain text. Parsers need both typed out, not inside an image or a header.`,
  });

  const dateLines = rows.filter((line) => DATE_RANGE.test(line));
  checks.push({
    id: "dates",
    name: "Parseable date ranges",
    status: dateLines.length ? "pass" : "warn",
    detail: dateLines.length
      ? `${dateLines.length} line${dateLines.length === 1 ? "" : "s"} use clear date ranges.`
      : "No date ranges like '2021 - 2023' found. Roles without dates parse poorly.",
  });

  return checks;
}
