/**
 * PDF text and layout extraction with pdf.js, in the page.
 *
 * Layout facts come from the real text geometry and the page's drawing
 * operators, not from guessing at characters: columns, ruling lines, images,
 * rotated text, repeated page headers and unmapped glyphs.
 */

import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { LayoutFacts } from "../parseability";
import { estimatePages } from "./common";
import type { ExtractResult } from "./common";
import {
  ROTATION_EPSILON,
  buildLines,
  detectColumns,
  detectTables,
  readingOrder,
  repeatedText,
  type Line,
  type PdfTextItem,
} from "./pdfLayout";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function extractPdfText(buffer: ArrayBuffer): Promise<ExtractResult> {
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  }).promise;

  const pages: Line[][] = [];
  let text = "";
  let columns = 1;
  let tables = false;
  let images = 0;
  let rotated = 0;
  let glyphProblems = 0;

  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: PdfTextItem[] = [];
    for (const raw of content.items as Array<Record<string, unknown>>) {
      if (typeof raw.str !== "string" || raw.str.trim().length === 0) continue;
      const transform = raw.transform as number[];
      items.push({
        str: raw.str,
        x: transform[4],
        y: transform[5],
        width: Number(raw.width ?? 0),
        height: Number(raw.height ?? 10),
        rotated:
          Math.abs(transform[1]) > ROTATION_EPSILON || Math.abs(transform[2]) > ROTATION_EPSILON,
      });
    }

    const rawLines = buildLines(items);
    pages.push(rawLines);
    text += `${readingOrder(rawLines, viewport.width).map((line) => line.text).join("\n")}\n\n`;

    columns = Math.max(columns, detectColumns(rawLines, viewport.width));
    rotated += rawLines.filter((line) => line.rotated).length;

    const ops = await page.getOperatorList();
    let ruledShapes = 0;
    for (const fn of ops.fnArray) {
      if (fn === pdfjs.OPS.paintImageXObject) images += 1;
      else if (fn === pdfjs.OPS.paintInlineImageXObject || fn === pdfjs.OPS.paintImageMaskXObject) images += 1;
      else if (fn === pdfjs.OPS.constructPath) ruledShapes += 1;
    }
    if (detectTables(rawLines, ruledShapes)) tables = true;
  }

  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\uFFFD" || (code >= 0xe000 && code <= 0xf8ff)) glyphProblems += 1;
  }

  const layout: LayoutFacts = {
    kind: "pdf",
    pages: doc.numPages,
    columns,
    tables,
    images,
    repeatedHeaderFooter: repeatedText(pages),
    rotatedTextLines: rotated,
    glyphProblems,
    headerFooterText: [],
  };

  return {
    text,
    layout,
    pages: doc.numPages || estimatePages(text),
    words: text.trim() ? text.trim().split(/\s+/).length : 0,
    kind: "pdf",
  };
}
