import { describe, expect, it } from "vitest";
import { checkTextParseability, type LayoutFacts } from "../src/lib/parseability";
import { buildLines, detectColumns, detectTables, repeatedText, type PdfTextItem } from "../src/lib/extract/pdfLayout";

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

function layout(overrides: Partial<LayoutFacts> = {}): LayoutFacts {
  return {
    kind: "pdf",
    pages: 1,
    columns: 1,
    tables: false,
    images: 0,
    repeatedHeaderFooter: [],
    rotatedTextLines: 0,
    glyphProblems: 0,
    headerFooterText: [],
    ...overrides,
  };
}

const byId = (checks: ReturnType<typeof checkTextParseability>) =>
  Object.fromEntries(checks.map((check) => [check.id, check]));

describe("text checks", () => {
  it("passes a clean CV", () => {
    const checks = byId(checkTextParseability(CV, null));
    expect(checks.layout.status).toBe("pass");
    expect(checks.contact.status).toBe("pass");
    expect(checks.dates.status).toBe("pass");
    expect(checks.sections.status).toBe("pass");
  });

  it("fails a table drawn with pipes", () => {
    const checks = byId(checkTextParseability("Name | Role | Years\nA | B | C", null));
    expect(checks.layout.status).toBe("fail");
  });

  it("warns when the contact details are missing", () => {
    const checks = byId(checkTextParseability("SUMMARY\nQA engineer.", null));
    expect(checks.contact.status).toBe("warn");
  });

  it("warns about a heading a parser does not know", () => {
    const checks = byId(checkTextParseability("QA AUTOMATION ENGINEER\nMY JOURNEY\nQA engineer at a company.", null));
    expect(checks.sections.status).toBe("warn");
    expect(checks.sections.detail).toContain("MY JOURNEY");
  });

  it("warns when no date range is present", () => {
    const checks = byId(checkTextParseability("EXPERIENCE\nBuilt tests.", null));
    expect(checks.dates.status).toBe("warn");
  });
});

describe("PDF layout checks", () => {
  it("fails two text columns", () => {
    const checks = byId(checkTextParseability(CV, layout({ columns: 2 })));
    expect(checks.columns.status).toBe("fail");
    expect(checks.columns.detail).toContain("2 text columns");
  });

  it("fails a table", () => {
    expect(byId(checkTextParseability(CV, layout({ tables: true }))).tables.status).toBe("fail");
  });

  it("warns about images", () => {
    const checks = byId(checkTextParseability(CV, layout({ images: 2 })));
    expect(checks.graphics.status).toBe("warn");
    expect(checks.graphics.detail).toContain("2 images");
  });

  it("warns about a repeated page header", () => {
    const checks = byId(checkTextParseability(CV, layout({ pages: 2, repeatedHeaderFooter: ["QA AUTOMATION ENGINEER"] })));
    expect(checks.headerfooter.status).toBe("warn");
  });

  it("warns about rotated text", () => {
    expect(byId(checkTextParseability(CV, layout({ rotatedTextLines: 3 }))).rotation.status).toBe("warn");
  });

  it("warns about unmapped glyphs", () => {
    expect(byId(checkTextParseability(CV, layout({ glyphProblems: 5 }))).glyphs.status).toBe("warn");
  });

  it("warns about a three-page CV", () => {
    expect(byId(checkTextParseability(CV, layout({ pages: 3 }))).length.status).toBe("warn");
  });

  it("warns about text in a DOCX header", () => {
    const checks = byId(checkTextParseability(CV, layout({ kind: "docx", headerFooterText: ["QA engineer"] })));
    expect(checks.headerfooter.status).toBe("warn");
  });
});

function item(str: string, x: number, y: number, width = str.length * 5): PdfTextItem {
  return { str, x, y, width, height: 10, rotated: false };
}

describe("PDF geometry", () => {
  it("joins text on the same baseline", () => {
    const lines = buildLines([item("QA", 10, 700), item("Engineer", 40, 700)]);
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toContain("QA");
    expect(lines[0].text).toContain("Engineer");
  });

  it("keeps separate baselines apart", () => {
    expect(buildLines([item("one", 10, 700), item("two", 10, 680)])).toHaveLength(2);
  });

  it("sees a second column when lines start far right at the same heights", () => {
    const items: PdfTextItem[] = [];
    for (let i = 0; i < 8; i += 1) {
      items.push(item(`left column line ${i}`, 40, 700 - i * 14));
      items.push(item(`right column line ${i}`, 320, 700 - i * 14));
    }
    expect(detectColumns(buildLines(items), 600)).toBe(2);
  });

  it("sees one column in a normal page", () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`a single column line ${i}`, 40, 700 - i * 14));
    expect(detectColumns(buildLines(items), 600)).toBe(1);
  });

  it("reads a table from wide gaps inside lines", () => {
    const lines = buildLines([
      item("Role", 40, 700),
      item("Years", 240, 700),
      item("Company", 400, 700),
      item("Role", 40, 680),
      item("Years", 240, 680),
      item("Company", 400, 680),
      item("Role", 40, 660),
      item("Years", 240, 660),
      item("Company", 400, 660),
    ]);
    expect(detectTables(lines, 0)).toBe(true);
  });

  it("does not call a plain page a table", () => {
    const lines = buildLines([item("Built Selenium tests for the checkout flow", 40, 700)]);
    expect(detectTables(lines, 1)).toBe(false);
  });

  it("finds text repeated at the top of every page", () => {
    const page = buildLines([item("QA AUTOMATION ENGINEER", 40, 760), item("Built tests", 40, 700)]);
    expect(repeatedText([page, page, page])).toContain("QA AUTOMATION ENGINEER");
  });

  it("does not report a repeated line from a single page", () => {
    const page = buildLines([item("QA AUTOMATION ENGINEER", 40, 760)]);
    expect(repeatedText([page])).toEqual([]);
  });
});
