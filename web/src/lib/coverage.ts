/**
 * Match every requirement against the CV's evidence records.
 *
 * Port of `src/cv_tailor/pipeline.py::build_coverage`, with one addition:
 * each row keeps the evidence line numbers so the report can quote the line
 * that covers a requirement instead of only naming an internal record id.
 */

import type { EvidenceRecord } from "./evidence";
import type { Requirement } from "./requirements";
import { tokens } from "./text";

export type CoverageStatus = "covered" | "partial" | "missing";

export interface CoverageRow {
  requirement: Requirement;
  status: CoverageStatus;
  evidenceIds: string[];
  /** The lines that cover the requirement, in CV order. */
  evidenceLines: { line: number; text: string; skills: string[] }[];
  coveredSkills: string[];
  missingSkills: string[];
  note: string;
}

export interface CoverageMatrix {
  rows: CoverageRow[];
  hardCovered: number;
  hardPartial: number;
  hardTotal: number;
  preferredCovered: number;
  preferredPartial: number;
  preferredTotal: number;
  covered: number;
  partial: number;
  missing: number;
}

/** Job titles that say who the role is, not what the work needs. */
const GENERIC_ROLE_WORDS = new Set([
  "engineer", "engineers", "developer", "developers", "manager", "managers",
  "specialist", "professional", "consultant", "analyst",
]);

/** Requirement words that can carry evidence, minus generic job titles. */
export function contentWords(text: string): Set<string> {
  const words = new Set(tokens(text));
  for (const word of GENERIC_ROLE_WORDS) words.delete(word);
  return words;
}

/** How many lines use each word, so a rare match outranks a common one. */
export function documentFrequency(units: EvidenceRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const unit of units) {
    for (const word of new Set(tokens(unit.text))) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

export function wordWeight(requirementText: string, unitText: string, docFreq: Map<string, number>): number {
  const present = new Set(tokens(unitText));
  let weight = 0;
  for (const word of contentWords(requirementText)) {
    if (present.has(word)) weight += 1 / Math.max(docFreq.get(word) ?? 1, 1);
  }
  return weight;
}

/** Share of a requirement's own content words that appear in one line. */
export function wordOverlap(requirementText: string, unitText: string): number {
  const wanted = contentWords(requirementText);
  if (wanted.size === 0) return 0;
  const present = new Set(tokens(unitText));
  let shared = 0;
  for (const word of wanted) if (present.has(word)) shared += 1;
  return shared / wanted.size;
}

export function buildCoverage(requirements: Requirement[], scored: EvidenceRecord[]): CoverageMatrix {
  const rows: CoverageRow[] = [];

  for (const req of requirements) {
    const hits = scored.filter((unit) => unit.skills.some((skill) => req.skills.includes(skill)));
    const coveredSkills = new Set<string>();
    for (const unit of hits) {
      for (const skill of unit.skills) if (req.skills.includes(skill)) coveredSkills.add(skill);
    }

    let status: CoverageStatus;
    let note = "";
    let rowHits = hits;

    if (req.skills.length === 0) {
      // A requirement that names nothing in the skill list ("must be eligible
      // to work in the UK") still has to be shown. Match it on its own words
      // and say so, instead of calling it missing.
      const body = scored.filter((unit) => unit.section !== "header");
      const docFreq = documentFrequency(body);
      const ratios = body.map((unit) => [unit, wordOverlap(req.text, unit.text)] as const);
      const best = ratios.reduce((max, [, ratio]) => Math.max(max, ratio), 0);
      const enoughWords = contentWords(req.text).size >= 2;
      rowHits = ratios
        .filter(([, ratio]) => ratio >= 0.25)
        .sort((a, b) => wordWeight(req.text, b[0].text, docFreq) - wordWeight(req.text, a[0].text, docFreq))
        .map(([unit]) => unit);
      status = best >= 0.6 && enoughWords ? "covered" : best >= 0.25 ? "partial" : "missing";
      note =
        status === "missing"
          ? "This requirement names nothing in the local skill list. Read it yourself: it may still be a knockout filter."
          : "This requirement names nothing in the local skill list, so it is matched on its own words.";
    } else {
      status = coveredSkills.size >= req.skills.length ? "covered" : coveredSkills.size > 0 ? "partial" : "missing";
    }

    if (req.minYears && status !== "missing") {
      note = `The job asks for ${req.minYears}+ years here. Check that your dates support it; this tool does not add years.`;
    }

    rows.push({
      requirement: req,
      status,
      evidenceIds: rowHits.slice(0, 4).map((u) => u.id),
      evidenceLines: rowHits
        .slice(0, 3)
        .map((u) => ({ line: u.line, text: u.text, skills: u.skills.filter((s) => req.skills.includes(s)) })),
      coveredSkills: [...coveredSkills].sort(),
      missingSkills: req.skills.filter((s) => !coveredSkills.has(s)).sort(),
      note,
    });
  }

  const hard = rows.filter((r) => r.requirement.kind === "hard");
  const preferred = rows.filter((r) => r.requirement.kind === "preferred");

  return {
    rows,
    hardCovered: hard.filter((r) => r.status === "covered").length,
    hardPartial: hard.filter((r) => r.status === "partial").length,
    hardTotal: hard.length,
    preferredCovered: preferred.filter((r) => r.status === "covered").length,
    preferredPartial: preferred.filter((r) => r.status === "partial").length,
    preferredTotal: preferred.length,
    covered: rows.filter((r) => r.status === "covered").length,
    partial: rows.filter((r) => r.status === "partial").length,
    missing: rows.filter((r) => r.status === "missing").length,
  };
}

/** Share of one requirement that is covered, used only for sorting. */
export function rowFraction(row: CoverageRow): number {
  const total = row.requirement.skills.length;
  if (total > 0) return row.coveredSkills.length / total;
  return row.status === "covered" ? 1 : row.status === "partial" ? 0.5 : 0;
}
