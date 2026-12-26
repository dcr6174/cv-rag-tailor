/** Shared types and small helpers for file extraction. */

import type { LayoutFacts } from "../parseability";

export type ExtractErrorCode =
  | "unsupported"
  | "empty"
  | "too-large"
  | "encrypted"
  | "no-text"
  | "corrupt";

export class ExtractError extends Error {
  code: ExtractErrorCode;

  constructor(code: ExtractErrorCode, message: string) {
    super(message);
    this.name = "ExtractError";
    this.code = code;
  }
}

export interface ExtractResult {
  text: string;
  layout: LayoutFacts | null;
  pages: number;
  words: number;
  kind: "pdf" | "docx" | "text";
}

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_CHARS = 200_000;
export const SUPPORTED = [".pdf", ".docx", ".txt", ".md"];

export function extensionOf(filename: string): string {
  const name = filename.split(/[\\/]/).pop() ?? filename;
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot).toLowerCase();
}

export function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function estimatePages(text: string): number {
  const rows = text.split(/\r?\n/).filter((line) => line.trim());
  const wrapped = rows.reduce((sum, line) => sum + Math.max(1, Math.floor(line.length / 95) + 1), 0);
  return Math.max(1, Math.round(wrapped / 48));
}
