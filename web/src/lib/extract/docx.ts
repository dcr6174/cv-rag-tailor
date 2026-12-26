/**
 * DOCX text and structure extraction, in the page.
 *
 * The package is opened with JSZip and read directly: paragraph text from
 * word/document.xml, plus the structure a parser cares about - tables, text
 * boxes, section columns, headers and footers, and embedded images.
 */

import JSZip from "jszip";
import type { LayoutFacts } from "../parseability";
import { estimatePages } from "./common";
import type { ExtractResult } from "./common";

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

function decode(text: string): string {
  return text
    .replace(/&(amp|lt|gt|quot|apos);/g, (match) => XML_ENTITIES[match] ?? match)
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}

function countMatches(xml: string, pattern: RegExp): number {
  return (xml.match(pattern) ?? []).length;
}

/** Text of one paragraph, in order, with tabs and line breaks kept. */
function paragraphText(xml: string): string {
  let text = "";
  const tokens = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g;
  for (const match of xml.matchAll(tokens)) {
    if (match[1] !== undefined) text += decode(match[1]);
    else if (match[0].startsWith("<w:tab")) text += "\t";
    else text += "\n";
  }
  return text;
}

export function documentText(documentXml: string): string {
  const paragraphs: string[] = [];
  for (const match of documentXml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    const text = paragraphText(match[1]).trimEnd();
    if (text.trim()) paragraphs.push(text);
  }
  return paragraphs.join("\n");
}

function headerFooterText(xml: string): string {
  return documentText(xml).replace(/\s+/g, " ").trim().slice(0, 60);
}

export async function extractDocxText(buffer: ArrayBuffer): Promise<ExtractResult> {
  const zip = await JSZip.loadAsync(buffer);
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) throw new Error("word/document.xml is missing");
  const documentXml = await documentFile.async("string");

  const text = documentText(documentXml);
  if (!text.trim()) throw new Error("the document has no paragraphs");

  const headers: string[] = [];
  for (const name of Object.keys(zip.files)) {
    if (!/^word\/(header|footer)\d*\.xml$/.test(name)) continue;
    const xml = await zip.file(name)?.async("string");
    const plain = xml ? headerFooterText(xml) : "";
    if (plain.length > 1) headers.push(plain);
  }

  const columnSettings = [...documentXml.matchAll(/<w:cols[^>]*w:num="(\d+)"/g)].map((m) => Number(m[1]));
  const columns = columnSettings.length ? Math.max(...columnSettings) : 1;

  const layout: LayoutFacts = {
    kind: "docx",
    pages: estimatePages(text),
    columns,
    tables:
      countMatches(documentXml, /<w:tbl[\s>]/g) > 0 ||
      countMatches(documentXml, /<w:txbxContent[\s>]/g) > 0,
    images: countMatches(documentXml, /<w:drawing[\s>]/g) + countMatches(documentXml, /<w:pict[\s>]/g),
    repeatedHeaderFooter: [],
    rotatedTextLines: 0,
    glyphProblems: 0,
    headerFooterText: headers,
  };

  return {
    text,
    layout,
    pages: layout.pages,
    words: text.trim().split(/\s+/).length,
    kind: "docx",
  };
}
