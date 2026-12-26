/**
 * Parse CV text into structured evidence records.
 *
 * Port of `src/cv_tailor/evidence.py`. A CV is 50-200 evidence units, not
 * loose chunks: role, employer, dates, skills, quantified outcomes and verb
 * class are what make the coverage matrix and the verification gate
 * enforceable.
 */

import { STANDARD_SECTIONS, findSkills, tokens } from "./text";

export interface QuantifiedOutcome {
  value: string;
  unit: "%" | "years" | "money" | "count" | "other";
  context: string;
}

export interface EvidenceRecord {
  id: string;
  section: string;
  text: string;
  line: number;
  role: string | null;
  employer: string | null;
  dateRange: string | null;
  skills: string[];
  quantified: QuantifiedOutcome[];
  verbClass: string | null;
  /** BM25 relevance to the job, used only for ordering. Not a match score. */
  relevance: number;
  matchedTerms: string[];
}

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";

export const DATE_RANGE = new RegExp(
  `((?:(${MONTHS})\\w*\\.?\\s*)?\\d{4}\\s*(?:[-–—]|to)\\s*(?:(?:(${MONTHS})\\w*\\.?\\s*)?\\d{4}|present|current|now))`,
  "i",
);

const QUANT =
  /(\$\s?\d[\d,]*(?:\.\d+)?[kKmM]?|\d+(?:\.\d+)?\s?(?:%|percent|x\b|k\b|K\b|years?|yrs?|hrs?|hours?|minutes?|users?|engineers?|people|teams?|clients?|projects?|releases?))/g;

const HEADING = /^[A-Z][A-Z &/()-]{1,48}$/;

const VERB_CLASSES: Record<string, Set<string>> = {
  build: new Set(["built", "build", "created", "create", "developed", "develop", "designed", "design", "implemented", "implement", "launched", "launch", "wrote", "write", "authored", "engineered", "architected", "automated", "automate"]),
  improve: new Set(["reduced", "reduce", "improved", "improve", "increased", "increase", "optimized", "optimize", "accelerated", "cut", "raised", "grew", "streamlined", "saved"]),
  lead: new Set(["led", "lead", "managed", "manage", "mentored", "mentor", "coached", "owned", "own", "directed", "headed", "supervised"]),
  deliver: new Set(["delivered", "deliver", "shipped", "ship", "released", "deployed", "deploy", "migrated", "rolled"]),
  analyze: new Set(["analyzed", "analyze", "tested", "test", "measured", "evaluated", "assessed", "audited", "reviewed", "investigated"]),
  support: new Set(["supported", "support", "maintained", "maintain", "collaborated", "partnered", "assisted", "helped", "added", "add"]),
};

export function isSectionHeading(line: string): boolean {
  const clean = line.trim().replace(/:$/, "");
  if (!clean || clean.length > 50) return false;
  if (clean.toLowerCase() in STANDARD_SECTIONS) return true;
  return HEADING.test(clean) && !["dear", "to whom it may concern"].includes(clean.toLowerCase());
}

function sectionKey(heading: string): string {
  return STANDARD_SECTIONS[heading.trim().replace(/:$/, "").toLowerCase()] ?? "other";
}

function verbClass(line: string): string | null {
  const words = (line.toLowerCase().match(/[a-zA-Z]+/g) ?? []).slice(0, 3);
  for (const word of words) {
    for (const [name, verbs] of Object.entries(VERB_CLASSES)) {
      if (verbs.has(word)) return name;
    }
  }
  return null;
}

function quantified(line: string): QuantifiedOutcome[] {
  const found: QuantifiedOutcome[] = [];
  for (const match of line.matchAll(QUANT)) {
    const raw = match[1].trim();
    const low = raw.toLowerCase();
    let unit: QuantifiedOutcome["unit"] = "other";
    if (low.includes("%") || low.includes("percent")) unit = "%";
    else if (low.includes("year") || low.includes("yr")) unit = "years";
    else if (low.startsWith("$")) unit = "money";
    else if (/\d\s?(x|k)\b/.test(low)) unit = "count";
    found.push({ value: raw, unit, context: line.trim() });
  }
  return found;
}

function roleEmployer(line: string): [string | null, string | null] {
  const text = line.replace(DATE_RANGE, "").replace(/^[\s\-–—|,]+|[\s\-–—|,]+$/g, "");
  for (const sep of [" at ", " @ ", " | ", " — ", " – ", " - "]) {
    if (text.includes(sep)) {
      const [left, right] = text.split(sep, 2).map((part) => part.trim());
      if (left && right) return [left, right];
    }
  }
  if (text.includes(", ")) {
    const idx = text.lastIndexOf(", ");
    const left = text.slice(0, idx).trim();
    const right = text.slice(idx + 2).trim();
    if (left && right && right.split(/\s+/).length <= 6) return [left, right];
  }
  return [text || null, null];
}

export function parseEvidence(cv: string): EvidenceRecord[] {
  const records: EvidenceRecord[] = [];
  let section = "header";
  let counter = 0;
  let firstLine = true;

  const add = (text: string, sec: string, line: number) => {
    counter += 1;
    let role: string | null = null;
    let employer: string | null = null;
    let date: string | null = null;
    if (sec === "experience") {
      const match = DATE_RANGE.exec(text);
      if (match) date = match[1].trim();
      if (
        text.length < 120 &&
        (text.includes(" at ") || text.includes(" | ") || text.includes(", ") || DATE_RANGE.test(text))
      ) {
        [role, employer] = roleEmployer(text);
      }
    }
    records.push({
      id: `ev-${counter}`,
      section: sec,
      text: text.trim(),
      line,
      role,
      employer,
      dateRange: date,
      skills: findSkills(text),
      quantified: quantified(text),
      verbClass: verbClass(text),
      relevance: 0,
      matchedTerms: [],
    });
  };

  const lines = cv.split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    if (firstLine) {
      firstLine = false;
      add(line, "header", index + 1);
      return;
    }
    if (isSectionHeading(line)) {
      section = sectionKey(line);
      return;
    }
    add(line.replace(/^[-•*·–—]\s*/, "").trim(), section, index + 1);
  });

  return records;
}

export function contentTokens(text: string): Set<string> {
  return new Set(tokens(text));
}
