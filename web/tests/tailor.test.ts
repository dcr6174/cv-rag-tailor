import { describe, expect, it } from "vitest";
import { parseEvidence } from "../src/lib/evidence";
import { buildCoverage } from "../src/lib/coverage";
import { parseRequirements } from "../src/lib/requirements";
import { scoreEvidence } from "../src/lib/retrieval";
import {
  checkEntities,
  checkEntailment,
  checkNumbers,
  entityAllowlist,
  numberAllowlist,
  provenance,
  runGate,
} from "../src/lib/verify";
import { groupGaps, render, reorderForImpact, tailorCv } from "../src/lib/tailor";
import type { TailoredUnit } from "../src/lib/tailor";

const CV = `QA AUTOMATION ENGINEER
qa.automation@example.com +91 98765 43210

SUMMARY
QA engineer experienced in API testing and test automation.

EXPERIENCE
QA Engineer at TestLabs, 2020 - 2023
Built Selenium and Python regression tests for web applications.
Reduced regression time by 30%.
Tested REST APIs with Postman and added tests to CI pipelines.

EDUCATION
B.Tech in Computer Science, 2016 - 2020
`;

const JD =
  "We need a QA automation engineer skilled in Python, Selenium, REST API testing, CI/CD, Playwright, and performance testing. The engineer will own regression quality.";

const BIG_CV = CV.replace(
  "\n\nEDUCATION",
  `\n${Array.from({ length: 90 }, (_, i) => `Built automation suite ${i + 1} for client projects.`).join("\n")}\n\nEDUCATION`,
);

describe("verification gate", () => {
  it("blocks a number that is not in the CV", () => {
    expect(checkNumbers("Improved by 99%", numberAllowlist(CV))).toEqual(["99%"]);
  });

  it("allows a number the CV already has", () => {
    expect(checkNumbers("Improved by 30%", numberAllowlist(CV))).toEqual([]);
  });

  it("blocks a tool the CV never mentions", () => {
    expect(checkEntities("Used Kubernetes daily", entityAllowlist(CV))).toContain("Kubernetes");
  });

  it("allows a tool the CV does mention", () => {
    expect(checkEntities("Used Selenium daily", entityAllowlist(CV))).toEqual([]);
  });

  it("requires every content word to come from the CV", () => {
    expect(checkEntailment("Reduced regression time by 30%.", ["Reduced regression time by 30%."], CV)).toBe(true);
    expect(checkEntailment("Scaled Kubernetes clusters.", ["Built Selenium tests."], CV)).toBe(false);
  });

  it("requires at least half the words to come from the cited line", () => {
    expect(checkEntailment("Built regression tests.", ["Built Selenium and Python regression tests."], CV)).toBe(true);
    expect(checkEntailment("Built quality tests.", ["Reduced regression time by 30%."], CV)).toBe(false);
  });

  it("labels a copied line verbatim", () => {
    expect(provenance("Reduced regression time by 30%.", CV)).toBe("verbatim");
  });

  it("labels the same words in a new order as rephrased", () => {
    expect(provenance("Added tests to CI pipelines and tested REST APIs with Postman.", CV)).toBe("rephrased");
  });

  it("labels a new sentence as reframed", () => {
    expect(provenance("A testing professional.", CV)).toBe("reframed");
  });

  it("drops a blocked line and records which gate caught it", () => {
    const units: TailoredUnit[] = [
      { id: "t-1", section: "summary", text: "Scaled Kubernetes to 99 clusters.", provenance: "reframed", evidenceIds: ["ev-2"] },
    ];
    const { passed, blocked } = runGate(units, new Map([["ev-2", "Built Selenium tests."]]), CV);
    expect(passed).toHaveLength(0);
    expect(blocked[0].gate).toBe("number-allowlist");
  });

  it("drops a sentence that its evidence does not back", () => {
    const units: TailoredUnit[] = [
      { id: "t-1", section: "summary", text: "engineer.", provenance: "reframed", evidenceIds: ["ev-9"] },
    ];
    const { passed, blocked } = runGate(units, new Map(), CV);
    expect(passed).toHaveLength(0);
    expect(blocked[0].gate).toBe("entailment");
  });
});

describe("retrieval", () => {
  it("scores every line that overlaps the job", () => {
    expect(scoreEvidence(parseEvidence(CV), JD).length).toBeGreaterThanOrEqual(3);
  });

  it("returns nothing when no line overlaps", () => {
    expect(scoreEvidence(parseEvidence("cooking baking"), "kubernetes terraform")).toEqual([]);
  });
});

describe("tailor", () => {
  const result = tailorCv(CV, JD, 1);

  it("keeps the header first", () => {
    expect(result.tailoredCv.startsWith("QA AUTOMATION ENGINEER")).toBe(true);
  });

  it("gives every line evidence and a provenance label", () => {
    for (const unit of result.units) {
      expect(unit.evidenceIds.length).toBeGreaterThan(0);
      expect(["verbatim", "rephrased", "reframed"]).toContain(unit.provenance);
    }
  });

  it("never repeats a line", () => {
    const texts = result.units.map((unit) => unit.text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("reports Playwright as a gap and never writes it into the draft", () => {
    const gapSkills = result.gaps.flatMap((group) => group.items.map((item) => item.skill));
    expect(gapSkills).toContain("Playwright");
    expect(result.tailoredCv.toLowerCase()).not.toContain("playwright");
  });

  it("groups gaps by what they are", () => {
    const labels = result.gaps.map((group) => group.label);
    expect(labels).toContain("Frameworks and libraries");
    expect(labels).toContain("Practices and methods");
  });

  it("trims to the page budget and logs what it left out", () => {
    const one = tailorCv(BIG_CV, JD, 1);
    const two = tailorCv(BIG_CV, JD, 2);
    expect(two.tailoredCv.length).toBeGreaterThan(one.tailoredCv.length);
    expect(one.changeLog.some((change) => change.kind === "omit")).toBe(true);
  });

  it("moves the job-relevant clause first when both clauses are verb-led", () => {
    const reordered = reorderForImpact(
      "Tested APIs with Postman and reduced regression time by 30%.",
      new Set(["regression", "reduced", "time"]),
    );
    expect(reordered?.startsWith("Reduced regression time")).toBe(true);
  });

  it("leaves a sentence alone when it cannot be split cleanly", () => {
    expect(reorderForImpact("Built tests.", new Set(["tests"]))).toBeNull();
  });

  it("renders section headings", () => {
    expect(render(result.units)).toContain("EXPERIENCE");
  });

  it("reports the requirement counts it worked from", () => {
    expect(result.stats.requirements).toBe(2);
    expect(result.stats.hard).toBe(2);
    expect(result.stats.evidenceUnits).toBeGreaterThan(5);
  });

  it("checks a requirement that names no skill on its own words", () => {
    const coverage = buildCoverage(parseRequirements("Keep web applications fast."), parseEvidence(CV));
    expect(coverage.rows[0].note).toContain("matched on its own words");
  });

  it("returns no gap groups when the CV covers every named skill", () => {
    const perfect = tailorCv(CV, "Must have Python and Selenium experience.");
    expect(groupGaps(perfect.coverage)).toEqual([]);
  });
});
