/**
 * File intake for the browser build.
 *
 * Every format is read in this tab. Nothing is uploaded, and no request is
 * made while a file is parsed: the page's Content-Security-Policy sets
 * connect-src to 'none'.
 */

import { MAX_BYTES, MAX_CHARS, SUPPORTED, ExtractError, estimatePages, extensionOf, wordCount } from "./common";
import type { ExtractResult } from "./common";

export { ExtractError, SUPPORTED, MAX_BYTES } from "./common";
export type { ExtractResult, ExtractErrorCode } from "./common";

export async function extractFile(file: File): Promise<ExtractResult> {
  const ext = extensionOf(file.name);
  if (!SUPPORTED.includes(ext)) {
    throw new ExtractError(
      "unsupported",
      `${ext ? `"${ext}" files` : "That file type"} cannot be read here. Use a PDF, DOCX, TXT or MD file.`,
    );
  }
  if (file.size === 0) throw new ExtractError("empty", "That file is empty.");
  if (file.size > MAX_BYTES) {
    throw new ExtractError(
      "too-large",
      `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 5 MB.`,
    );
  }

  let result: ExtractResult;
  if (ext === ".pdf") result = await extractPdf(await file.arrayBuffer());
  else if (ext === ".docx") result = await extractDocx(await file.arrayBuffer());
  else {
    const text = new TextDecoder("utf-8").decode(await file.arrayBuffer());
    result = { text, layout: null, pages: estimatePages(text), words: wordCount(text), kind: "text" };
  }

  const text = result.text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim().slice(0, MAX_CHARS);
  if (!text) {
    throw new ExtractError(
      "no-text",
      result.kind === "pdf"
        ? "This PDF has no text layer. It is probably a scan or an image export, so there is nothing for a parser to read. Export it again as a text PDF, or use the DOCX file."
        : "No readable text was found in that file.",
    );
  }
  return { ...result, text, words: wordCount(text) };
}

async function extractPdf(buffer: ArrayBuffer): Promise<ExtractResult> {
  const { extractPdfText } = await import("./pdf");
  try {
    return await extractPdfText(buffer);
  } catch (error) {
    const name = (error as { name?: string })?.name ?? "";
    if (name === "PasswordException") {
      throw new ExtractError("encrypted", "This PDF is password protected. Remove the password, then try again.");
    }
    if (error instanceof ExtractError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new ExtractError("corrupt", `This PDF could not be read (${detail}). Try exporting it again.`);
  }
}

async function extractDocx(buffer: ArrayBuffer): Promise<ExtractResult> {
  const { extractDocxText } = await import("./docx");
  try {
    return await extractDocxText(buffer);
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new ExtractError(
      "corrupt",
      `This DOCX could not be read (${detail}). If it is an old .doc file, save it as .docx first.`,
    );
  }
}
