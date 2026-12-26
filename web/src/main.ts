/**
 * The page: file intake, the check, and the report.
 *
 * All text from a CV or a job description is inserted with textContent, never
 * as markup, because a resume is untrusted input.
 */

import sampleCv from "../../samples/base_cv.txt?raw";
import sampleJd from "../../samples/job_description.txt?raw";
import { extractFile, ExtractError } from "./lib/extract/index";
import { analyze, InputError, type Analysis, type CvInput } from "./lib/pipeline";
import { buildDocx, downloadBlob, reportMarkdown } from "./lib/export";
import type { CoverageRow } from "./lib/coverage";
import type { ParseabilityCheck } from "./lib/parseability";
import type { TailoredUnit } from "./lib/tailor";

const $ = <T extends HTMLElement>(selector: string): T => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
};

const drop = $("#drop") as HTMLDivElement;
const fileInput = $("#file") as HTMLInputElement;
const cvChip = $("#cv-chip") as HTMLDivElement;
const cvName = $("#cv-name") as HTMLSpanElement;
const cvMeta = $("#cv-meta") as HTMLSpanElement;
const cvReplace = $("#cv-replace") as HTMLButtonElement;
const cvError = $("#cv-error") as HTMLParagraphElement;
const cvPreview = $("#cv-preview") as HTMLPreElement;
const jd = $("#jd") as HTMLTextAreaElement;
const jdCount = $("#jd-count") as HTMLSpanElement;
const jdError = $("#jd-error") as HTMLParagraphElement;
const sampleButton = $("#load-sample") as HTMLButtonElement;
const runButton = $("#run") as HTMLButtonElement;
const status = $("#status") as HTMLParagraphElement;
const results = $("#results") as HTMLElement;
const ready = $("#ready") as HTMLParagraphElement;

let cv: CvInput | null = null;
let current: Analysis | null = null;
let busy = false;
let fromHash = false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function showError(node: HTMLElement, message: string | null): void {
  if (!message) {
    node.hidden = true;
    node.textContent = "";
    return;
  }
  node.hidden = false;
  node.textContent = message;
}

function pageBudget(): 1 | 2 {
  const checked = document.querySelector<HTMLInputElement>('input[name="budget"]:checked');
  return checked && checked.value === "2" ? 2 : 1;
}

function updateJdCount(): void {
  const words = jd.value.trim() ? jd.value.trim().split(/\s+/).length : 0;
  jdCount.textContent = `${words} word${words === 1 ? "" : "s"}`;
}

/** The one action stays disabled until both inputs are in, and says what is missing. */
function updateRunState(): void {
  const hasCv = cv !== null;
  const hasJd = jd.value.trim().length > 0;
  runButton.disabled = busy || !hasCv || !hasJd;
  const done = hasCv && hasJd;
  ready.textContent = !hasCv
    ? "Add your CV to start."
    : !hasJd
      ? "Now paste the job description."
      : "Both are in. Nothing leaves this tab.";
  ready.classList.toggle("ok", done);
}

function showCvChip(label: string, meta: string, text: string): void {
  cvName.textContent = label;
  cvMeta.textContent = meta;
  cvChip.hidden = false;
  drop.hidden = true;
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 9);
  cvPreview.textContent = lines.join("\n");
  cvPreview.hidden = lines.length === 0;
}

function setBusy(value: boolean, label = "Checking your CV"): void {
  busy = value;
  runButton.disabled = value;
  runButton.classList.toggle("busy", value);
  runButton.querySelector(".btn-label")!.textContent = value ? label : "Check my CV";
  if (!value) updateRunState();
}

async function acceptFile(file: File): Promise<void> {
  showError(cvError, null);
  showError(jdError, null);
  status.hidden = false;
  status.textContent = `Reading ${file.name} in this tab…`;
  try {
    const extracted = await extractFile(file);
    cv = {
      text: extracted.text,
      layout: extracted.layout,
      pages: extracted.pages,
      words: extracted.words,
      kind: extracted.kind,
      label: file.name,
    };
    const parts = [
      `${extracted.pages} page${extracted.pages === 1 ? "" : "s"}`,
      `${extracted.words} words`,
      extracted.kind.toUpperCase(),
    ];
    showCvChip(file.name, parts.join(" · "), extracted.text);
    status.textContent = `${file.name} is ready. ${parts.join(", ")}.`;
    updateRunState();
  } catch (error) {
    cv = null;
    cvChip.hidden = true;
    cvPreview.hidden = true;
    drop.hidden = false;
    status.hidden = true;
    showError(cvError, error instanceof ExtractError ? error.message : "That file could not be read.");
    updateRunState();
  }
}

function loadSample(): void {
  showError(cvError, null);
  showError(jdError, null);
  cv = {
    text: sampleCv,
    layout: null,
    pages: 1,
    words: sampleCv.trim().split(/\s+/).length,
    kind: "text",
    label: "sample-resume.txt",
  };
  showCvChip("sample-resume.txt", `sample · ${cv.words} words · TXT`, cv.text);
  jd.value = sampleJd;
  updateJdCount();
  status.hidden = false;
  status.textContent = "Sample loaded. Press Check my CV.";
  updateRunState();
  runButton.focus();
}

async function run(): Promise<void> {
  if (busy) return;
  showError(cvError, null);
  showError(jdError, null);
  if (!cv) {
    showError(cvError, "Add your CV first: drop a PDF or DOCX, or load the sample.");
    drop.focus();
    return;
  }
  setBusy(true);
  status.hidden = false;
  status.textContent = "Reading the job description and matching it to your CV…";
  // Let the browser paint the busy state before the synchronous work starts.
  await new Promise((resolve) => setTimeout(resolve, 16));
  try {
    const analysis = analyze(cv, jd.value, pageBudget());
    current = analysis;
    render(analysis);
    status.hidden = true;
    results.hidden = false;
    if (!fromHash && window.matchMedia("(max-width: 719px)").matches) {
      results.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } catch (error) {
    if (error instanceof InputError) {
      showError(error.field === "cv" ? cvError : jdError, error.message);
      status.hidden = true;
    } else {
      status.hidden = false;
      status.textContent = `Something went wrong while checking: ${
        error instanceof Error ? error.message : String(error)
      }. Reload the page and try again.`;
    }
  } finally {
    setBusy(false);
  }
}

function render(analysis: Analysis): void {
  renderVerdict(analysis);
  renderCoverage(analysis);
  renderGaps(analysis);
  renderParseability(analysis.checks);
  renderDraft(analysis);
  renderLimits();
}

function renderVerdict(analysis: Analysis): void {
  const box = $("#verdict");
  clear(box);
  const { coverage, stats } = analysis.result;

  box.append(el("p", "kicker", "The result"));
  const line = el("p", "verdict-line");
  if (coverage.hardTotal > 0) {
    line.append(document.createTextNode("Your CV covers "));
    line.append(el("b", undefined, String(coverage.hardCovered)));
    line.append(document.createTextNode(" of "));
    line.append(el("b", undefined, String(coverage.hardTotal)));
    line.append(document.createTextNode(" hard requirements."));
  } else {
    line.append(document.createTextNode("This posting states no hard requirements, so every line below is marked preferred."));
  }
  box.append(line);

  const statsRow = el("div", "stats");
  const addStat = (kind: string, value: number, label: string) => {
    const cell = el("div", `stat ${kind}`);
    cell.append(el("b", undefined, String(value)));
    cell.append(el("span", undefined, label));
    statsRow.append(cell);
  };
  addStat("covered", coverage.covered, "covered");
  addStat("partial", coverage.partial, "partly covered");
  addStat("missing", coverage.missing, "not in your CV");
  box.append(statsRow);

  box.append(
    el(
      "p",
      "verdict-note",
      `${stats.requirements} requirement${stats.requirements === 1 ? "" : "s"} read from the posting ` +
        `(${stats.hard} hard, ${stats.preferred} preferred). These are counts, not a score: a ranking ` +
        `depends on the employer's own system and cannot be observed from here.`,
    ),
  );
}

function statusLabel(row: CoverageRow): string {
  return row.status === "covered" ? "Covered" : row.status === "partial" ? "Partly" : "Not found";
}

function renderRow(row: CoverageRow): HTMLElement {
  const article = el("article", `row ${row.status}`);
  const head = el("div", "row-head");
  head.append(el("span", `pill ${row.status}`, statusLabel(row)));
  head.append(el("p", "req", row.requirement.text));
  article.append(head);

  if (row.requirement.skills.length) {
    const skills = el("div", "skills");
    for (const skill of row.coveredSkills) skills.append(el("span", "chip", skill));
    for (const skill of row.missingSkills) {
      const chip = el("span", "chip miss", skill);
      chip.title = "The job asks for this and no line in your CV shows it.";
      skills.append(chip);
    }
    article.append(skills);
  }

  if (row.evidenceLines.length) {
    const evidence = el("div", "evidence");
    for (const line of row.evidenceLines) {
      const button = el("button", "ev") as HTMLButtonElement;
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      button.append(el("span", "ln", `Line ${line.line} of your CV`));
      button.append(el("span", "txt", line.text));
      button.addEventListener("click", () => {
        const open = button.getAttribute("aria-expanded") === "true";
        button.setAttribute("aria-expanded", String(!open));
      });
      evidence.append(button);
    }
    article.append(evidence);
  } else {
    article.append(el("p", "none", "No line in your CV mentions this."));
  }

  if (row.note) article.append(el("p", "note", row.note));
  return article;
}

function renderCoverage(analysis: Analysis): void {
  const box = $("#coverage");
  clear(box);
  box.append(el("h2", undefined, "Requirement by requirement"));
  box.id = "coverage";
  const heading = box.querySelector("h2")!;
  heading.id = "coverage-title";
  box.append(el("p", "sub", "Every requirement the posting states, and the line in your CV that answers it."));

  const { coverage } = analysis.result;
  const groups: [string, CoverageRow[]][] = [
    ["Hard requirements", coverage.rows.filter((row) => row.requirement.kind === "hard")],
    ["Preferred", coverage.rows.filter((row) => row.requirement.kind === "preferred")],
  ];

  for (const [title, rows] of groups) {
    if (!rows.length) continue;
    const covered = rows.filter((row) => row.status === "covered").length;
    const groupTitle = el("div", "group-title");
    groupTitle.append(el("span", undefined, title));
    groupTitle.append(el("span", undefined, `${covered} / ${rows.length} covered`));
    box.append(groupTitle);
    for (const row of rows) box.append(renderRow(row));
  }
}

function renderGaps(analysis: Analysis): void {
  const box = $("#gaps");
  clear(box);
  const heading = el("h2", undefined, "Missing keywords");
  heading.id = "gaps-title";
  box.append(heading);
  box.append(el("p", "sub", "Grouped by what they are. Each one is named in the posting and does not appear in your CV."));

  if (!analysis.result.gaps.length) {
    box.append(el("p", "gap-empty", "Nothing is missing from the vocabulary the posting uses. The rows above still show what is only partly covered."));
    return;
  }

  for (const group of analysis.result.gaps) {
    const wrapper = el("div", "gapgroup");
    wrapper.append(el("h3", undefined, group.label));
    const skills = el("div", "skills");
    for (const item of group.items) {
      const chip = el("span", "chip miss", item.skill);
      chip.title = item.requirement;
      skills.append(chip);
    }
    wrapper.append(skills);
    box.append(wrapper);
  }
}

function renderParseability(checks: ParseabilityCheck[]): void {
  const box = $("#parse");
  clear(box);
  const heading = el("h2", undefined, "Will a parser read this file?");
  heading.id = "parse-title";
  box.append(heading);
  box.append(el("p", "sub", "Checks on the file itself, separate from what is in it."));

  for (const check of checks) {
    const row = el("div", `check ${check.status}`);
    const icon = el("span", "check-icon", check.status === "pass" ? "✓" : check.status === "warn" ? "!" : "×");
    icon.setAttribute("aria-hidden", "true");
    const body = el("div");
    body.append(el("p", "check-name", check.name));
    body.append(el("p", "check-detail", check.detail));
    row.append(icon, body);
    box.append(row);
  }
}

function renderDraft(analysis: Analysis): void {
  const box = $("#draft");
  clear(box);
  const head = el("div", "draft-head");
  const title = el("h2", undefined, "Tailored draft");
  title.id = "draft-title";
  head.append(title);

  const actions = el("div", "actions");
  const copy = el("button", "ghost small", "Copy draft") as HTMLButtonElement;
  copy.type = "button";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(analysis.result.tailoredCv);
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy draft"), 1600);
    } catch {
      copy.textContent = "Copy failed";
      setTimeout(() => (copy.textContent = "Copy draft"), 1600);
    }
  });

  const docx = el("button", "ghost small", "Download DOCX") as HTMLButtonElement;
  docx.type = "button";
  docx.addEventListener("click", async () => {
    docx.disabled = true;
    docx.textContent = "Building…";
    try {
      const blob = await buildDocx(analysis);
      downloadBlob(blob, "tailored-cv.docx");
      docx.textContent = "Downloaded";
    } catch {
      docx.textContent = "Could not build";
    } finally {
      docx.disabled = false;
      setTimeout(() => (docx.textContent = "Download DOCX"), 1800);
    }
  });

  const report = el("button", "ghost small", "Copy report") as HTMLButtonElement;
  report.type = "button";
  report.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(reportMarkdown(analysis));
      report.textContent = "Copied";
      setTimeout(() => (report.textContent = "Copy report"), 1600);
    } catch {
      report.textContent = "Copy failed";
      setTimeout(() => (report.textContent = "Copy report"), 1600);
    }
  });

  actions.append(copy, docx, report);
  head.append(actions);
  box.append(head);
  box.append(el("p", "sub", "Your own lines, selected and ordered for this job. Open a line to see the CV line it came from."));

  const legend = el("div", "legend");
  for (const [kind, text] of [
    ["verbatim", "copied exactly"],
    ["rephrased", "same words, reordered"],
    ["reframed", "new summary sentence, from cited lines"],
  ]) {
    const item = el("span");
    item.append(el("i", `dot ${kind}`), document.createTextNode(text));
    legend.append(item);
  }
  box.append(legend);

  const body = el("div", "draft-body");
  const evidenceById = new Map(analysis.result.evidence.map((unit) => [unit.id, unit] as const));
  let section = "";

  for (const unit of analysis.result.units) {
    if (unit.section !== section) {
      section = unit.section;
      if (section !== "header") body.append(el("h3", undefined, sectionTitle(section)));
    }
    body.append(renderUnit(unit, evidenceById));
  }
  box.append(body);

  if (analysis.result.blocked.length) {
    const details = el("details", "blocked");
    details.append(
      el(
        "summary",
        undefined,
        `${analysis.result.blocked.length} line${analysis.result.blocked.length === 1 ? "" : "s"} removed by the verification gate`,
      ),
    );
    const list = el("ul");
    for (const item of analysis.result.blocked) {
      list.append(el("li", undefined, `${item.text} · ${item.reason}`));
    }
    details.append(list);
    box.append(details);
  }
}

function sectionTitle(section: string): string {
  const titles: Record<string, string> = {
    summary: "Targeted summary",
    experience: "Experience",
    projects: "Projects",
    skills: "Skills",
    education: "Education",
    other: "Other",
  };
  return titles[section] ?? section;
}

function renderUnit(
  unit: TailoredUnit,
  evidenceById: Map<string, { line: number; text: string }>,
): HTMLElement {
  const wrapper = el("div", "unit");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "button");
  wrapper.setAttribute("aria-expanded", "false");
  wrapper.append(el("span", "prov", unit.provenance));
  wrapper.append(document.createTextNode(unit.text));

  const source = el("div", "src");
  for (const id of unit.evidenceIds) {
    const record = evidenceById.get(id);
    if (!record) continue;
    source.append(el("b", undefined, `Line ${record.line} of your CV`));
    source.append(document.createTextNode(record.text));
    source.append(document.createElement("br"));
  }
  if (!source.childNodes.length) source.append(document.createTextNode("This line is your own text."));
  wrapper.append(source);

  const toggle = () => {
    const open = wrapper.getAttribute("aria-expanded") === "true";
    wrapper.setAttribute("aria-expanded", String(!open));
  };
  wrapper.addEventListener("click", toggle);
  wrapper.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle();
    }
  });
  return wrapper;
}

function renderLimits(): void {
  const box = $("#limits");
  clear(box);
  const heading = el("h2", undefined, "What this does not do");
  box.append(heading);
  const list = el("ul");
  const items = [
    "It does not score you. There is no percentage here because an applicant tracking system's ranking depends on the employer's own configuration and cannot be observed from your browser.",
    "It does not add skills, employers, dates or numbers. The draft only selects and reorders your own lines, and a gate removes any line carrying something your CV does not contain.",
    "It does not rewrite your wording beyond moving a clause to the front of a bullet.",
    "It matches words and their known short forms. If your CV says something the same way a different word does, and that word is not in the local list, it can appear as a gap. Check the quoted evidence before you change anything.",
    "PDF export, batch ranking and the application tracker stay in the local Python app, linked below.",
  ];
  for (const text of items) list.append(el("li", undefined, text));
  box.append(list);
}

/* Wiring */
drop.addEventListener("click", () => fileInput.click());
drop.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void acceptFile(file);
  fileInput.value = "";
});
cvReplace.addEventListener("click", () => fileInput.click());

for (const type of ["dragenter", "dragover"]) {
  drop.addEventListener(type, (event) => {
    event.preventDefault();
    drop.classList.add("over");
  });
}
for (const type of ["dragleave", "drop"]) {
  drop.addEventListener(type, (event) => {
    event.preventDefault();
    drop.classList.remove("over");
  });
}
drop.addEventListener("drop", (event) => {
  const file = (event as DragEvent).dataTransfer?.files?.[0];
  if (file) void acceptFile(file);
});

jd.addEventListener("input", () => {
  updateJdCount();
  showError(jdError, null);
  updateRunState();
});
sampleButton.addEventListener("click", loadSample);
runButton.addEventListener("click", () => void run());
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault();
    void run();
  }
});

updateJdCount();
updateRunState();

// A shareable one-click demo: /#sample loads the made-up pair and runs it.
if (window.location.hash === "#sample") {
  fromHash = true;
  loadSample();
  void run();
}
