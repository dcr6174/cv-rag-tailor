/**
 * Score every evidence unit against one job description.
 *
 * Port of `src/cv_tailor/retrieval.py`. A CV is 50-200 units: BM25 over all
 * of them plus a deterministic skill-hit boost is cheaper and more accurate
 * at this scale than an approximate nearest-neighbour index.
 */

import type { EvidenceRecord } from "./evidence";
import { findSkills, tokens } from "./text";

const K1 = 1.5;
const B = 0.75;

export function bm25Scores(queryTerms: string[], units: EvidenceRecord[]): Map<string, number> {
  const docs = new Map<string, string[]>();
  for (const unit of units) docs.set(unit.id, tokens(unit.text));
  const scores = new Map<string, number>();
  if (docs.size === 0) return scores;

  let totalLength = 0;
  for (const doc of docs.values()) totalLength += doc.length;
  const avgLength = totalLength / docs.size;

  const docFreq = new Map<string, number>();
  for (const doc of docs.values()) {
    for (const term of new Set(doc)) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  }

  const nDocs = docs.size;
  for (const [id, doc] of docs) {
    const counts = new Map<string, number>();
    for (const term of doc) counts.set(term, (counts.get(term) ?? 0) + 1);
    let score = 0;
    for (const term of queryTerms) {
      const tf = counts.get(term) ?? 0;
      if (!tf) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (nDocs - df + 0.5) / (df + 0.5));
      const denom = tf + K1 * (1 - B + (B * doc.length) / Math.max(avgLength, 1e-9));
      score += (idf * (tf * (K1 + 1))) / denom;
    }
    scores.set(id, score);
  }
  return scores;
}

/** Attach BM25 + exact-skill rerank scores to every unit, best first. */
export function scoreEvidence(units: EvidenceRecord[], jd: string): EvidenceRecord[] {
  const query = tokens(jd);
  const querySet = new Set(query);
  const jdSkills = new Set(findSkills(jd));
  const base = bm25Scores(query, units);

  const scored: EvidenceRecord[] = [];
  for (const unit of units) {
    const overlap = [...new Set(tokens(unit.text))].filter((t) => querySet.has(t)).sort();
    const exact = unit.skills.filter((s) => jdSkills.has(s));
    const final = (base.get(unit.id) ?? 0) + 1.5 * Math.log1p(exact.length);
    if (final <= 0) continue;
    unit.relevance = Math.round(final * 10000) / 10000;
    unit.matchedTerms = overlap;
    scored.push(unit);
  }
  return scored.sort((a, b) => b.relevance - a.relevance || a.id.localeCompare(b.id));
}
