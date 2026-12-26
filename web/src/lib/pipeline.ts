/**
 * One entry point for the browser build: validate, check, tailor.
 *
 * The Python service and this page run the same rules. What differs is where
 * the work happens: here it all happens in the tab, on text already in memory.
 */

import type { ExtractResult } from "./extract/common";
import { checkTextParseability, type ParseabilityCheck } from "./parseability";
import { tailorCv, type TailorResult } from "./tailor";

export const MIN_JD_CHARS = 40;

export class InputError extends Error {
  field: "cv" | "jd";

  constructor(field: "cv" | "jd", message: string) {
    super(message);
    this.name = "InputError";
    this.field = field;
  }
}

export interface CvInput {
  text: string;
  layout: ExtractResult["layout"];
  pages: number;
  words: number;
  kind: ExtractResult["kind"];
  label: string;
}

export interface Analysis {
  result: TailorResult;
  checks: ParseabilityCheck[];
  cv: CvInput;
  jdWords: number;
  elapsedMs: number;
}

export function analyze(cv: CvInput, jdText: string, pageBudget: 1 | 2): Analysis {
  const jd = jdText.trim();
  if (!cv.text.trim()) throw new InputError("cv", "Add your CV first: drop a PDF or DOCX file, or load the sample.");
  if (jd.length < MIN_JD_CHARS) {
    throw new InputError(
      "jd",
      `Paste the whole job description, at least ${MIN_JD_CHARS} characters. A single line is not enough to find requirements in.`,
    );
  }

  const started = performance.now();
  const result = tailorCv(cv.text, jd, pageBudget);
  const checks = checkTextParseability(cv.text, cv.layout);
  const elapsedMs = Math.round(performance.now() - started);

  return {
    result,
    checks,
    cv,
    jdWords: jd.split(/\s+/).length,
    elapsedMs,
  };
}
