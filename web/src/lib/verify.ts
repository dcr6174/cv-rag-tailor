/**
 * Post-generation verification gate.
 *
 * Port of `src/cv_tailor/verify.py`. Fabrication control is a deterministic
 * gate that runs after generation, not a prompt:
 *
 * 1. Number allowlist - every number in the output must exist in the base CV.
 * 2. Entity allowlist - every proper noun in the output must exist in the base CV.
 * 3. Entailment - every generated sentence must be backed by its cited evidence:
 *    all content words come from the base CV and at least half come from the
 *    cited units themselves.
 */

import { STANDARD_SECTIONS, STOP, tokens } from "./text";
import type { TailoredUnit } from "./tailor";

export interface BlockedItem {
  text: string;
  reason: string;
  gate: "number-allowlist" | "entity-allowlist" | "entailment";
}

const NUMBER = /\$?\d+(?:\.\d+)?%?/g;
const CAPITALIZED = /\b[A-Z][A-Za-z0-9+#.]*\b/g;

const ALLOWED_HEADINGS = new Set<string>([
  ...Object.keys(STANDARD_SECTIONS).flatMap((s) => s.toUpperCase().split(/\s+/)),
  "TARGETED", "SELECTED", "CV", "NAME", "CONTACT",
]);

export function numberAllowlist(baseCv: string): Set<string> {
  return new Set(baseCv.match(NUMBER) ?? []);
}

export function entityAllowlist(baseCv: string): Set<string> {
  return new Set((baseCv.match(CAPITALIZED) ?? []).map((t) => t.toLowerCase()));
}

export function numbersIn(text: string): string[] {
  return text.match(NUMBER) ?? [];
}

export function entitiesIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(CAPITALIZED)) {
    const token = match[0];
    const before = text.slice(0, match.index).trimEnd();
    const sentenceStart = !before || ".!?\n:•-".includes(before.slice(-1));
    if (sentenceStart) {
      if (token === token.toUpperCase() && token.length > 1 && !STOP.has(token.toLowerCase())) {
        found.push(token);
      }
    } else if (!STOP.has(token.toLowerCase())) {
      found.push(token);
    }
  }
  return found;
}

export function checkNumbers(text: string, allowed: Set<string>): string[] {
  return numbersIn(text).filter((n) => !allowed.has(n));
}

export function checkEntities(text: string, allowed: Set<string>): string[] {
  const bad: string[] = [];
  for (const token of entitiesIn(text)) {
    if (ALLOWED_HEADINGS.has(token.toUpperCase())) continue;
    if (!allowed.has(token.toLowerCase())) bad.push(token);
  }
  return bad;
}

export function checkEntailment(sentence: string, cited: string[], baseCv: string): boolean {
  const content = new Set(tokens(sentence));
  if (content.size === 0) return false;
  const base = new Set(tokens(baseCv));
  for (const word of content) if (!base.has(word)) return false;
  const citedTokens = new Set<string>();
  for (const text of cited) for (const word of tokens(text)) citedTokens.add(word);
  if (citedTokens.size === 0) return false;
  let overlap = 0;
  for (const word of content) if (citedTokens.has(word)) overlap += 1;
  return overlap / content.size >= 0.5;
}

/** verbatim (copied exactly), rephrased (same words, reordered), reframed (new sentence). */
export function provenance(generated: string, baseCv: string): "verbatim" | "rephrased" | "reframed" {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  if (norm(generated) && norm(baseCv).includes(norm(generated))) return "verbatim";
  const generatedTokens = tokens(generated).sort();
  for (const block of baseCv.split(/\n+|(?<=[.!?])\s+/)) {
    const blockTokens = tokens(block).sort();
    if (generatedTokens.length > 0 && blockTokens.join(" ") === generatedTokens.join(" ")) return "rephrased";
  }
  return "reframed";
}

export function runGate(
  units: TailoredUnit[],
  evidenceById: Map<string, string>,
  baseCv: string,
): { passed: TailoredUnit[]; blocked: BlockedItem[] } {
  const numbers = numberAllowlist(baseCv);
  const entities = entityAllowlist(baseCv);
  const passed: TailoredUnit[] = [];
  const blocked: BlockedItem[] = [];

  for (const unit of units) {
    const badNumbers = checkNumbers(unit.text, numbers);
    if (badNumbers.length) {
      blocked.push({
        text: unit.text,
        reason: `Numbers not present in your CV: ${[...new Set(badNumbers)].sort().join(", ")}`,
        gate: "number-allowlist",
      });
      continue;
    }
    const badEntities = checkEntities(unit.text, entities);
    if (badEntities.length) {
      blocked.push({
        text: unit.text,
        reason: `Names not present in your CV: ${[...new Set(badEntities)].sort().join(", ")}`,
        gate: "entity-allowlist",
      });
      continue;
    }
    const cited = unit.evidenceIds.map((id) => evidenceById.get(id)).filter((t): t is string => Boolean(t));
    if (unit.provenance !== "verbatim" && !checkEntailment(unit.text, cited, baseCv)) {
      blocked.push({
        text: unit.text,
        reason: "The sentence is not backed by the evidence it cites.",
        gate: "entailment",
      });
      continue;
    }
    passed.push(unit);
  }
  return { passed, blocked };
}
