/**
 * Turn a job description into structured requirements.
 *
 * Port of `src/cv_tailor/requirements.py`. Applicant tracking is keyword
 * search plus knockout filters, so the honest unit is the requirement, not a
 * single percentage: hard vs preferred, with years-per-skill when stated.
 */

import { findSkills, tokens } from "./text";

export type RequirementKind = "hard" | "preferred";

export interface Requirement {
  id: string;
  text: string;
  kind: RequirementKind;
  skills: string[];
  minYears: number | null;
}

const PREFERRED =
  /\b(preferred|preferably|nice to have|nice-to-have|bonus|a plus|ideally|desired|advantage)\b/i;

const YEARS =
  /(\d+)\s*\+?\s*years?(?:\s+of)?\s+(?:[a-z]+\s){0,2}?(?:experience\s+)?(?:in|with|of\s+)?([A-Za-z][A-Za-z0-9+#/. -]{0,40})/i;

const SPLIT = /(?<=[.!?])\s+|\n+/;

/** Headlines and section labels ("Acme | Senior Engineer", "Requirements:") are not requirements. */
export function isHeading(text: string): boolean {
  if (text.includes("|") || text.trimEnd().endsWith(":")) return true;
  const words = text.match(/[A-Za-z][A-Za-z'&-]*/g) ?? [];
  const small = new Set(["a", "an", "and", "of", "for", "the", "to", "in", "at", "with", "&"]);
  if (words.length === 0 || words.length > 6) return false;
  return words.every((w) => /^[A-Z]/.test(w) || small.has(w.toLowerCase()));
}

export function parseRequirements(jd: string): Requirement[] {
  const requirements: Requirement[] = [];
  let counter = 0;
  for (const chunk of jd.split(SPLIT)) {
    const text = chunk.trim().replace(/^[-•*·–—]\s*/, "").trim();
    if (text.length < 4) continue;
    const skills = findSkills(text);
    if (skills.length === 0 && (tokens(text).length < 2 || isHeading(text))) continue;
    counter += 1;
    let minYears: number | null = null;
    const years = YEARS.exec(text);
    if (years) {
      minYears = Number.parseInt(years[1], 10);
      const span = (years[2] ?? "").trim();
      for (const skill of findSkills(span)) if (!skills.includes(skill)) skills.push(skill);
    }
    requirements.push({
      id: `req-${counter}`,
      text,
      kind: PREFERRED.test(text) ? "preferred" : "hard",
      skills: [...new Set(skills)].sort(),
      minYears,
    });
  }
  return requirements;
}

/** "5+ years" phrases that name no lexicon skill still matter as a knockout filter. */
export function statedYears(text: string): number | null {
  const match = /(\d+)\s*\+?\s*years?/i.exec(text);
  return match ? Number.parseInt(match[1], 10) : null;
}
