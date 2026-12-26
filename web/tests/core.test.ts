import { describe, expect, it } from "vitest";
import { CATEGORY_LABEL, findSkills, normalize, skillCategory, tokens } from "../src/lib/text";
import { isHeading, parseRequirements, statedYears } from "../src/lib/requirements";
import { parseEvidence } from "../src/lib/evidence";
import { buildCoverage, rowFraction, wordOverlap } from "../src/lib/coverage";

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

describe("text", () => {
  it("lowercases and expands long-form aliases", () => {
    expect(normalize("Continuous Integration pipelines")).toContain("ci");
  });

  it("drops stopwords and single characters from tokens", () => {
    const words = tokens("The Python engineer and a team");
    expect(words).toContain("python");
    expect(words).not.toContain("the");
    expect(words.every((word) => word.length > 1)).toBe(true);
  });

  it("finds a skill in any case", () => {
    expect(findSkills("PYTHON and selenium")).toEqual(expect.arrayContaining(["Python", "Selenium"]));
  });

  it("tolerates a plural on a skill", () => {
    expect(findSkills("Tested REST APIs daily")).toContain("REST API");
  });

  it("does not report Java for javascript", () => {
    const found = findSkills("javascript developer");
    expect(found).toContain("JavaScript");
    expect(found).not.toContain("Java");
  });

  it("does not report Go from an ordinary verb", () => {
    expect(findSkills("go to market quickly")).not.toContain("Go");
    expect(findSkills("services written in Go")).toContain("Go");
  });

  it("reads short forms", () => {
    expect(findSkills("k8s cluster")).toContain("Kubernetes");
    expect(findSkills("a postgres database")).toContain("PostgreSQL");
    expect(findSkills("built on .net")).toContain("C#");
  });

  it("matches CI/CD as one skill", () => {
    const found = findSkills("CI/CD pipelines");
    expect(found).toContain("CI/CD");
    expect(found).not.toContain("CD");
  });

  it("groups every skill into a category with a label", () => {
    expect(skillCategory("Python")).toBe("language");
    expect(skillCategory("ISTQB")).toBe("credential");
    expect(skillCategory("Terraform")).toBe("cloud");
    expect(CATEGORY_LABEL.cloud).toBe("Cloud and infrastructure");
  });
});

describe("requirements", () => {
  it("splits the sample job into two requirements", () => {
    expect(parseRequirements(JD)).toHaveLength(2);
  });

  it("reads the skills of the first requirement", () => {
    const [first] = parseRequirements(JD);
    expect(first.kind).toBe("hard");
    expect(first.skills).toEqual(
      expect.arrayContaining(["Python", "Selenium", "REST API", "CI/CD", "Playwright", "performance testing"]),
    );
  });

  it("marks a nice-to-have as preferred", () => {
    const reqs = parseRequirements("Kubernetes would be a plus.");
    expect(reqs[0].kind).toBe("preferred");
  });

  it("reads stated years per requirement", () => {
    const reqs = parseRequirements("Must have 5+ years of Python experience.");
    expect(reqs[0].minYears).toBe(5);
    expect(reqs[0].skills).toContain("Python");
  });

  it("drops a title line with a pipe", () => {
    expect(isHeading("Larkspur Labs | Senior Test Engineer")).toBe(true);
    expect(parseRequirements("Larkspur Labs | Senior Test Engineer")).toHaveLength(0);
  });

  it("drops a section label", () => {
    expect(parseRequirements("Requirements:")).toHaveLength(0);
  });

  it("keeps a plain sentence that names no skill", () => {
    const reqs = parseRequirements("Must be eligible to work in the UK.");
    expect(reqs).toHaveLength(1);
    expect(reqs[0].skills).toEqual([]);
  });

  it("strips a bullet marker", () => {
    expect(parseRequirements("- Must know Python")[0].text).toBe("Must know Python");
  });

  it("reads years without a skill", () => {
    expect(statedYears("At least 7 years in the industry")).toBe(7);
    expect(statedYears("No number here")).toBeNull();
  });
});

describe("evidence", () => {
  const records = parseEvidence(CV);

  it("numbers records from ev-1", () => {
    expect(records[0].id).toBe("ev-1");
  });

  it("treats the opening line as the header, not a section", () => {
    expect(records[0].section).toBe("header");
    expect(records[0].text).toBe("QA AUTOMATION ENGINEER");
  });

  it("files lines under the heading above them", () => {
    const built = records.find((record) => record.text.startsWith("Built Selenium"));
    expect(built?.section).toBe("experience");
  });

  it("keeps the source line number", () => {
    const built = records.find((record) => record.text.startsWith("Built Selenium"));
    expect(CV.split("\n")[built!.line - 1].trim()).toBe(built!.text);
  });

  it("reads role, employer and dates", () => {
    const record = records.find((r) => r.text.startsWith("QA Engineer at TestLabs"));
    expect(record?.role).toBe("QA Engineer");
    expect(record?.employer).toContain("TestLabs");
    expect(record?.dateRange).toContain("2020");
  });

  it("reads a quantified outcome with its unit", () => {
    const record = records.find((r) => r.text.includes("30%"));
    expect(record?.quantified[0].unit).toBe("%");
    expect(record?.quantified[0].value).toBe("30%");
  });

  it("classifies the leading verb", () => {
    expect(records.find((r) => r.text.startsWith("Reduced"))?.verbClass).toBe("improve");
    expect(records.find((r) => r.text.startsWith("Built"))?.verbClass).toBe("build");
  });

  it("attaches skills to the line that names them", () => {
    const record = records.find((r) => r.text.startsWith("Built"));
    expect(record?.skills).toEqual(expect.arrayContaining(["Python", "Selenium"]));
  });
});

describe("coverage", () => {
  const records = parseEvidence(CV);
  const requirements = parseRequirements(JD);
  const coverage = buildCoverage(requirements, records);

  it("covers a requirement only when every named skill has a line", () => {
    const partial = coverage.rows[0];
    expect(partial.status).toBe("partial");
    expect(partial.coveredSkills).toEqual(expect.arrayContaining(["Python", "Selenium"]));
    expect(partial.missingSkills).toEqual(expect.arrayContaining(["Playwright", "performance testing"]));
  });

  it("quotes the line that covers a requirement", () => {
    expect(coverage.rows[0].evidenceLines.length).toBeGreaterThan(0);
    expect(coverage.rows[0].evidenceLines[0].text.length).toBeGreaterThan(10);
  });

  it("never lists a skill as both covered and missing", () => {
    for (const row of coverage.rows) {
      expect(row.coveredSkills.filter((skill) => row.missingSkills.includes(skill))).toEqual([]);
    }
  });

  it("counts hard and preferred separately", () => {
    expect(coverage.hardTotal).toBe(2);
    expect(coverage.preferredTotal).toBe(0);
    expect(coverage.covered + coverage.partial + coverage.missing).toBe(coverage.rows.length);
  });

  it("matches a requirement with no named skill on its own words", () => {
    const rows = buildCoverage(parseRequirements("Keep web applications fast."), records);
    expect(rows.rows[0].status).toBe("partial");
    expect(rows.rows[0].note).toContain("matched on its own words");
    expect(rows.rows[0].evidenceLines[0].text).toContain("web applications");
  });

  it("treats a named regression requirement as a skill match", () => {
    expect(coverage.rows[1].status).toBe("covered");
    expect(coverage.rows[1].coveredSkills).toContain("regression testing");
  });

  it("calls an unmatched requirement not found, and says why", () => {
    const rows = buildCoverage(parseRequirements("Must be eligible to work in the UK."), records);
    expect(rows.rows[0].status).toBe("missing");
    expect(rows.rows[0].note).toContain("Read it yourself");
  });

  it("measures word overlap between a requirement and a line", () => {
    expect(wordOverlap("regression quality", "Reduced regression time by 30%.")).toBeGreaterThan(0);
    expect(wordOverlap("regression quality", "Built Selenium tests.")).toBe(0);
  });

  it("sorts a fully covered row above a partly covered one", () => {
    const covered = buildCoverage(parseRequirements("Python and Selenium"), records).rows[0];
    expect(rowFraction(covered)).toBe(1);
  });
});
