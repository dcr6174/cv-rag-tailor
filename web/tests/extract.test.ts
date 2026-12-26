import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { extractFile, ExtractError } from "../src/lib/extract/index";
import { extractDocxText } from "../src/lib/extract/docx";

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

function paragraph(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

async function makeDocx(options: { table?: boolean; columns?: number; header?: string } = {}): Promise<ArrayBuffer> {
  const body = [
    paragraph("QA AUTOMATION ENGINEER"),
    paragraph("qa.automation@example.com +91 90000 00000"),
    paragraph("SUMMARY"),
    paragraph("QA engineer with four years of experience in API testing."),
    options.table
      ? "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Skill</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Years</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"
      : paragraph("EXPERIENCE"),
    paragraph("QA Engineer at Northwind Systems, 2021 - Present"),
    paragraph("Built Selenium and Python regression tests."),
  ].join("");
  const cols = options.columns ? `<w:sectPr><w:cols w:num="${options.columns}"/></w:sectPr>` : "";
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}${cols}</w:body></w:document>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", RELS);
  zip.file("word/document.xml", documentXml);
  if (options.header) {
    zip.file(
      "word/header1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${paragraph(options.header)}</w:hdr>`,
    );
  }
  return zip.generateAsync({ type: "arraybuffer" });
}

function file(buffer: ArrayBuffer | string, name: string): File {
  return new File([buffer], name);
}

describe("file intake", () => {
  it("reads a plain text CV", async () => {
    const result = await extractFile(file("QA AUTOMATION ENGINEER\nBuilt tests.", "cv.txt"));
    expect(result.kind).toBe("text");
    expect(result.text).toContain("Built tests");
    expect(result.words).toBe(5);
  });

  it("rejects a file type it cannot read", async () => {
    await expect(extractFile(file("x", "cv.rtf"))).rejects.toBeInstanceOf(ExtractError);
    await expect(extractFile(file("x", "cv.rtf"))).rejects.toMatchObject({ code: "unsupported" });
  });

  it("rejects an empty file", async () => {
    await expect(extractFile(new File([], "cv.txt"))).rejects.toMatchObject({ code: "empty" });
  });

  it("rejects a file over 5 MB", async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    await expect(extractFile(new File([big], "cv.txt"))).rejects.toMatchObject({ code: "too-large" });
  });

  it("rejects a DOCX that is not a package", async () => {
    await expect(extractFile(file("not a zip", "cv.docx"))).rejects.toMatchObject({ code: "corrupt" });
  });
});

describe("DOCX structure", () => {
  it("pulls the paragraphs out", async () => {
    const result = await extractDocxText(await makeDocx());
    expect(result.text).toContain("QA AUTOMATION ENGINEER");
    expect(result.text).toContain("Built Selenium and Python regression tests.");
    expect(result.kind).toBe("docx");
  });

  it("reports a table", async () => {
    const result = await extractDocxText(await makeDocx({ table: true }));
    expect(result.layout?.tables).toBe(true);
  });

  it("reports section columns", async () => {
    const result = await extractDocxText(await makeDocx({ columns: 2 }));
    expect(result.layout?.columns).toBe(2);
  });

  it("reports text stored in a header", async () => {
    const result = await extractDocxText(await makeDocx({ header: "QA AUTOMATION ENGINEER" }));
    expect(result.layout?.headerFooterText.join(" ")).toContain("QA AUTOMATION ENGINEER");
  });

  it("reports no table in a plain document", async () => {
    const result = await extractDocxText(await makeDocx());
    expect(result.layout?.tables).toBe(false);
  });
});
