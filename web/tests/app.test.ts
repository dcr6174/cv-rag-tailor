import { describe, expect, it } from "vitest";
import { analyze, InputError, MIN_JD_CHARS } from "../src/lib/pipeline";
import { buildDocx, reportMarkdown } from "../src/lib/export";
import sampleCv from "../../samples/base_cv.txt?raw";
import sampleJd from "../../samples/job_description.txt?raw";

const cv = {
  text: sampleCv,
  layout: null,
  pages: 1,
  words: sampleCv.trim().split(/\s+/).length,
  kind: "text" as const,
  label: "sample-resume.txt",
};

describe("the sample pair", () => {
  const analysis = analyze(cv, sampleJd, 1);

  it("reads two requirements from the posting", () => {
    expect(analysis.result.stats.requirements).toBe(2);
  });

  it("covers the named skills the CV has and reports the rest as gaps", () => {
    const row = analysis.result.coverage.rows[0];
    expect(row.coveredSkills).toEqual(expect.arrayContaining(["Python", "Selenium"]));
    expect(row.missingSkills).toEqual(expect.arrayContaining(["Playwright", "performance testing"]));
  });

  it("never writes a missing skill into the draft", () => {
    expect(analysis.result.tailoredCv.toLowerCase()).not.toContain("playwright");
  });

  it("runs every parseability check", () => {
    const ids = analysis.checks.map((check) => check.id);
    expect(ids).toEqual(expect.arrayContaining(["layout", "sections", "contact", "dates", "length"]));
  });

  it("keeps every draft line tied to evidence", () => {
    for (const unit of analysis.result.units) expect(unit.evidenceIds.length).toBeGreaterThan(0);
  });

  it("reports no score field anywhere in the result", () => {
    expect(JSON.stringify(analysis.result)).not.toMatch(/"(score|matchScore|percentage|matchPercent)":/);
  });
});

describe("input checks", () => {
  it("refuses an empty CV", () => {
    expect(() => analyze({ ...cv, text: "   " }, sampleJd, 1)).toThrow(InputError);
  });

  it("refuses a job description shorter than the minimum", () => {
    try {
      analyze(cv, "too short", 1);
      throw new Error("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(InputError);
      expect((error as InputError).field).toBe("jd");
      expect((error as InputError).message).toContain(String(MIN_JD_CHARS));
    }
  });

  it("counts the words in the posting", () => {
    expect(analyze(cv, sampleJd, 1).jdWords).toBeGreaterThan(10);
  });

  it("respects the two-page budget", () => {
    expect(analyze(cv, sampleJd, 2).result.pageBudget).toBe(2);
  });
});

describe("exports", () => {
  const analysis = analyze(cv, sampleJd, 1);

  it("writes a report with counts and the word 'not a score'", () => {
    const markdown = reportMarkdown(analysis);
    expect(markdown).toContain("not a score");
    expect(markdown).toContain("## Missing keywords");
    expect(markdown).toMatch(/Line \d+: /);
  });

  it("lists the missing keywords by group", () => {
    expect(reportMarkdown(analysis)).toContain("Frameworks and libraries");
  });

  it("builds a DOCX in the page", async () => {
    const blob = await buildDocx(analysis);
    expect(blob.size).toBeGreaterThan(1000);
    expect(blob.type).toContain("wordprocessingml");
  });
});
