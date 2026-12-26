/**
 * Layout heuristics for one PDF page, kept apart from pdf.js so they can be
 * tested on their own. Every function takes text geometry, not a document.
 */

export const ROTATION_EPSILON = 0.01;

/** A horizontal gap wider than this starts a new block on the same baseline. */
export const COLUMN_GAP = 24;

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
}

export interface Line {
  y: number;
  x0: number;
  x1: number;
  text: string;
  rotated: boolean;
  /** How many wide gaps this baseline was split on (0 = one run of text). */
  gaps: number;
}

export function buildLines(items: PdfTextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: PdfTextItem[][] = [];
  for (const item of sorted) {
    const row = rows.find((candidate) => Math.abs(candidate[0].y - item.y) <= Math.max(2, item.height * 0.5));
    if (row) row.push(item);
    else rows.push([item]);
  }

  const lines: Line[] = [];
  for (const row of rows) {
    const ordered = [...row].sort((a, b) => a.x - b.x);
    let segment: PdfTextItem[] = [];
    let splits = 0;

    const flush = () => {
      if (!segment.length) return;
      let text = "";
      let previousEnd: number | null = null;
      for (const item of segment) {
        if (previousEnd !== null) {
          const gap = item.x - previousEnd;
          if (gap > 1.5 && !text.endsWith(" ") && !item.str.startsWith(" ")) text += " ";
        }
        text += item.str;
        previousEnd = item.x + item.width;
      }
      const trimmed = text.replace(/\s+$/g, "");
      if (trimmed.trim()) {
        lines.push({
          y: segment[0].y,
          x0: segment[0].x,
          x1: Math.max(...segment.map((item) => item.x + item.width)),
          text: trimmed,
          rotated: segment.some((item) => item.rotated),
          gaps: splits,
        });
      }
      segment = [];
    };

    for (const item of ordered) {
      if (segment.length) {
        const previous = segment[segment.length - 1];
        if (item.x - (previous.x + previous.width) > COLUMN_GAP) {
          splits += 1;
          flush();
        }
      }
      segment.push(item);
    }
    flush();
  }
  return lines;
}

/** Two blocks of text side by side on the same baselines: a real second column. */
export function detectColumns(lines: Line[], width: number): number {
  const body = lines.filter((line) => line.text.trim().length > 12);
  if (body.length < 8) return 1;
  const left = body.filter((line) => line.x0 < width * 0.16);
  const right = body.filter((line) => line.x0 > width * 0.4 && line.x0 < width * 0.92);
  if (left.length < 4 || right.length < 4) return 1;
  let overlapping = 0;
  for (const line of right) {
    if (left.some((other) => Math.abs(other.y - line.y) < 18)) overlapping += 1;
  }
  return overlapping >= 4 ? 2 : 1;
}

export function detectTables(lines: Line[], ruledShapes: number): boolean {
  if (ruledShapes >= 8) return true;
  const splitRows = lines.filter((line) => line.gaps >= 2);
  return splitRows.length >= 3;
}

/** Text repeated at the top or bottom of most pages: a running header or footer. */
export function repeatedText(pages: Line[][]): string[] {
  if (pages.length < 2) return [];
  const counts = new Map<string, number>();
  for (const lines of pages) {
    const edges = [...lines.slice(0, 2), ...lines.slice(-2)];
    for (const line of edges) {
      const key = line.text.trim().replace(/\s+/g, " ");
      if (key.length < 4 || key.length > 80) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const threshold = Math.max(2, Math.ceil(pages.length * 0.6));
  return [...counts.entries()]
    .filter(([, count]) => count >= threshold)
    .map(([text]) => text)
    .slice(0, 4);
}

/**
 * Reading order for one page: when there are two columns, finish the left
 * column before starting the right one, instead of interleaving the baselines.
 */
export function readingOrder(lines: Line[], width: number): Line[] {
  if (detectColumns(lines, width) < 2) return lines;
  const middle = width * 0.38;
  const left = lines.filter((line) => line.x0 < middle);
  const right = lines.filter((line) => line.x0 >= middle);
  return [...left, ...right];
}
