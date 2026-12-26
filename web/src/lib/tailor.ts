/**
 * Compose a tailored draft inside a page budget, then gate it.
 *
 * Port of `src/cv_tailor/pipeline.py`. Every line that reaches the preview is
 * either copied from the CV or reordered from it, and every line carries its
 * provenance and the evidence it came from.
 */

import { buildCoverage, type CoverageMatrix } from "./coverage";
import { parseEvidence, type EvidenceRecord } from "./evidence";
import { parseRequirements } from "./requirements";
import { scoreEvidence } from "./retrieval";
import { CATEGORY_LABEL, skillCategory, type SkillCategory } from "./text";
import { provenance, runGate, type BlockedItem } from "./verify";

export type Provenance = "verbatim" | "rephrased" | "reframed";

export interface TailoredUnit {
  id: string;
  section: string;
  text: string;
  provenance: Provenance;
  evidenceIds: string[];
}

export interface Change {
  kind: "add" | "rephrase" | "omit";
  original: string | null;
  replacement: string | null;
  evidenceIds: string[];
  reason: string;
  provenance: Provenance | null;
}

export interface GapGroup {
  category: SkillCategory;
  label: string;
  items: { skill: string; requirement: string }[];
}

export interface TailorResult {
  tailoredCv: string;
  units: TailoredUnit[];
  evidence: EvidenceRecord[];
  coverage: CoverageMatrix;
  gaps: GapGroup[];
  changeLog: Change[];
  blocked: BlockedItem[];
  warnings: string[];
  pageBudget: number;
  stats: {
    requirements: number;
    hard: number;
    preferred: number;
    evidenceUnits: number;
  };
}

const LINES_PER_PAGE = 48;
const WRAP = 95;

function lineCost(text: string): number {
  return Math.max(1, Math.floor(text.length / WRAP) + 1);
}

const VERB_LED_SUFFIXES = ["ed", "ing"];
const VERB_WORDS = new Set([
  "built", "build", "created", "create", "developed", "develop", "designed", "design", "implemented",
  "launched", "wrote", "engineered", "automated", "reduced", "improved", "increased", "optimized",
  "cut", "raised", "grew", "saved", "led", "managed", "mentored", "owned", "directed", "delivered",
  "shipped", "released", "deployed", "migrated", "tested", "measured", "reviewed", "maintained",
  "supported", "collaborated", "added",
]);

function verbLed(clause: string): boolean {
  const first = clause.match(/[a-zA-Z]+/);
  if (!first) return false;
  const word = first[0].toLowerCase();
  return VERB_LED_SUFFIXES.some((suffix) => word.endsWith(suffix)) || VERB_WORDS.has(word);
}

/** Move the JD-relevant clause first when a sentence splits into two verb-led clauses. */
export function reorderForImpact(text: string, jdTerms: Set<string>): string | null {
  for (const sep of [" and ", ", "]) {
    if (!text.includes(sep)) continue;
    const idx = text.indexOf(sep);
    const left = text.slice(0, idx).trim();
    const right = text.slice(idx + sep.length).trim();
    if (left.length < 12 || right.length < 12) continue;
    if (!verbLed(left) || !verbLed(right)) continue;
    const overlap = (part: string) => {
      const words = new Set((part.toLowerCase().match(/[a-z]+/g) ?? []));
      let hits = 0;
      for (const word of words) if (jdTerms.has(word)) hits += 1;
      return hits;
    };
    const leftOverlap = overlap(left);
    const rightOverlap = overlap(right);
    if (rightOverlap > leftOverlap && rightOverlap > 0) {
      let joined = right[0].toUpperCase() + right.slice(1) + sep + left[0].toLowerCase() + left.slice(1);
      if (!joined.endsWith(".")) joined += ".";
      return joined;
    }
  }
  return null;
}

export function groupGaps(coverage: CoverageMatrix): GapGroup[] {
  const groups = new Map<SkillCategory, Map<string, string>>();
  for (const row of coverage.rows) {
    for (const skill of row.missingSkills) {
      const category = skillCategory(skill) ?? "practice";
      if (!groups.has(category)) groups.set(category, new Map());
      const bucket = groups.get(category)!;
      if (!bucket.has(skill)) bucket.set(skill, row.requirement.text);
    }
  }
  const order: SkillCategory[] = [
    "language", "framework", "data", "cloud", "tool", "practice", "domain", "credential", "soft",
  ];
  return order
    .filter((category) => groups.has(category))
    .map((category) => ({
      category,
      label: CATEGORY_LABEL[category],
      items: [...groups.get(category)!.entries()].map(([skill, requirement]) => ({ skill, requirement })),
    }));
}

export function tailorCv(baseCv: string, jd: string, pageBudget = 1): TailorResult {
  const allUnits = parseEvidence(baseCv);
  const requirements = parseRequirements(jd);
  const scored = scoreEvidence(allUnits, jd);
  const coverage = buildCoverage(requirements, scored);
  const evidenceById = new Map(allUnits.map((u) => [u.id, u.text] as const));
  const jdTerms = new Set(jd.toLowerCase().match(/[a-z]+/g) ?? []);

  const units: TailoredUnit[] = [];
  const changes: Change[] = [];
  let used = 0;
  const budget = LINES_PER_PAGE * pageBudget;

  const spend = (unit: TailoredUnit): boolean => {
    const cost = lineCost(unit.text);
    if (used + cost > budget) return false;
    units.push(unit);
    used += cost;
    return true;
  };

  for (const unit of allUnits) {
    if (unit.section === "header") {
      spend({ id: `t-header-${unit.id}`, section: "header", text: unit.text, provenance: "verbatim", evidenceIds: [unit.id] });
    }
  }

  const top = scored.filter((u) => ["experience", "summary", "projects"].includes(u.section)).slice(0, 4);
  if (top.length) {
    const sentences = top
      .slice(0, 3)
      .flatMap((u) => u.text.split(/(?<=[.!?])\s+|\n+/))
      .map((s) => s.trim())
      .filter((s) => s.length > 20)
      .sort((a, b) => {
        const score = (s: string) => {
          const words = new Set(s.toLowerCase().match(/[a-z]+/g) ?? []);
          let hits = 0;
          for (const word of words) if (jdTerms.has(word)) hits += 1;
          return hits;
        };
        return score(b) - score(a);
      })
      .slice(0, 2);
    if (sentences.length) {
      const summaryText = sentences.map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(" ");
      const summary: TailoredUnit = {
        id: "t-summary",
        section: "summary",
        text: summaryText,
        provenance: provenance(summaryText, baseCv),
        evidenceIds: top.slice(0, 3).map((u) => u.id),
      };
      if (spend(summary)) {
        changes.push({
          kind: "add",
          original: null,
          replacement: summaryText,
          evidenceIds: summary.evidenceIds,
          reason: "Surfaces job-relevant experience that is already in your CV.",
          provenance: summary.provenance,
        });
      }
    }
  }

  const body = [
    ...scored.filter((u) => ["experience", "projects", "summary"].includes(u.section) && u.relevance > 0),
    ...allUnits.filter((u) => ["experience", "projects"].includes(u.section) && u.relevance <= 0),
  ];
  const summaryUnit = units.find((u) => u.id === "t-summary");
  const summaryNorm = summaryUnit ? summaryUnit.text.toLowerCase().replace(/\s+/g, " ") : "";
  const seen = new Set<string>();

  for (const unit of body) {
    if (seen.has(unit.text)) continue;
    seen.add(unit.text);
    const normalised = unit.text.toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");
    if (summaryNorm && summaryNorm.includes(normalised)) continue;

    let text = unit.text;
    let prov: Provenance = "verbatim";
    const reordered = reorderForImpact(unit.text, jdTerms);
    if (reordered && reordered !== unit.text) {
      text = reordered;
      prov = "rephrased";
    }
    const tailored: TailoredUnit = { id: `t-${unit.id}`, section: unit.section, text, provenance: prov, evidenceIds: [unit.id] };
    if (spend(tailored)) {
      if (prov === "rephrased") {
        changes.push({
          kind: "rephrase",
          original: unit.text,
          replacement: text,
          evidenceIds: [unit.id],
          reason: "Moved the job-relevant clause first. No words added or removed.",
          provenance: "rephrased",
        });
      }
    } else {
      changes.push({
        kind: "omit",
        original: unit.text,
        replacement: null,
        evidenceIds: [unit.id],
        reason: `A strong match, but it does not fit the ${pageBudget}-page budget.`,
        provenance: null,
      });
    }
  }

  const { passed, blocked } = runGate(units, evidenceById, baseCv);
  const warnings: string[] = [];
  const gaps = groupGaps(coverage);
  if (gaps.length) {
    warnings.push("Missing requirements are reported as gaps. They are never inserted as claimed experience.");
  }
  if (blocked.length) {
    warnings.push(`${blocked.length} generated line${blocked.length === 1 ? "" : "s"} failed the verification gate and were removed.`);
  }

  return {
    tailoredCv: render(passed),
    units: passed,
    evidence: scored,
    coverage,
    gaps,
    changeLog: changes,
    blocked,
    warnings,
    pageBudget,
    stats: {
      requirements: requirements.length,
      hard: requirements.filter((r) => r.kind === "hard").length,
      preferred: requirements.filter((r) => r.kind === "preferred").length,
      evidenceUnits: allUnits.length,
    },
  };
}

const SECTION_TITLES: Record<string, string> = {
  header: "",
  summary: "TARGETED SUMMARY",
  experience: "EXPERIENCE",
  projects: "PROJECTS",
  skills: "SKILLS",
  education: "EDUCATION",
  other: "OTHER",
};

export function render(units: TailoredUnit[]): string {
  const out: string[] = [];
  let current: string | null = null;
  for (const unit of units) {
    if (unit.section !== current) {
      current = unit.section;
      const title = SECTION_TITLES[current] ?? current.toUpperCase();
      if (title) out.push(out.length ? `\n${title}` : title);
    }
    out.push(unit.text);
  }
  return out.join("\n").trim();
}
