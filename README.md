# Grounded CV RAG Tailor

Compare a CV with a job description and see the evidence behind every line: which requirements your CV actually covers, the exact line that covers each one, and the gaps said plainly. No match percentage, no invented experience.

There are two builds of the same idea, and the rules are the same in both:

- **Browser build** at **https://dcr6174.github.io/cv-rag-tailor/** runs entirely in the page. No install, no upload, no account. This is the one to use.
- **Local Python app** adds DOCX and PDF export, batch ranking of several job descriptions, a page budget, and an application tracker that lives in a local SQLite file.

![The browser build: start screen](docs/screenshot-web-home.png)
![Requirement coverage, with the line that covers each requirement](docs/screenshot-web-desktop.png)
![The same report on a phone](docs/screenshot-web-mobile.png)

## Use it in the browser

1. Open **https://dcr6174.github.io/cv-rag-tailor/**.
2. Drop your CV (PDF, DOCX, TXT or MD, up to 5 MB) and paste the job description.
3. Press **Check my CV**.

The file is read in that tab with `pdf.js` or `JSZip`. Nothing is uploaded: the page's Content-Security-Policy sets `connect-src 'none'`, so the browser blocks any network request the page could try to make.

Prefer to see it working first? Open **https://dcr6174.github.io/cv-rag-tailor/#sample** and the made-up sample pair is loaded and checked for you.

### What you get

- **A requirement coverage matrix.** The posting is split into hard and preferred requirements. Each one shows the line in your CV that answers it, quoted with its line number, or says plainly that no line mentions it.
- **Missing keywords, grouped by what they are.** Languages, frameworks, data, cloud, tools, practices, domain knowledge, working with people, and credentials. Each gap keeps the requirement that asked for it.
- **Parseability checks from the real file.** For a PDF the page reads the text geometry: two text columns, tables and ruling lines, images, rotated text, repeated page headers, unmapped glyphs. For a DOCX it reads the package: tables, text boxes, section columns, headers and footers, images. Plain text files get the character-level checks.
- **A tailored draft with provenance on every line.** Each line is labelled `verbatim` (copied exactly), `rephrased` (same words, reordered) or `reframed` (a new summary sentence built from cited lines). Open a line to see the CV line it came from.
- **A verification gate after generation.** Any line carrying a number or a name that is not already in your CV is removed and listed, with the reason. The gate runs on the output, not in a prompt.
- **Exports.** Copy the draft, copy the full report as Markdown, or download a DOCX built in the tab.

### What it does not do

- It does not score you. An applicant tracking system's ranking depends on the employer's own configuration and cannot be observed from your browser, so there is no percentage here.
- It does not add skills, employers, dates or numbers. It only selects and reorders your own lines.
- It does not rewrite your wording beyond moving a clause to the front of a bullet.
- It matches words and their known short forms. A synonym outside the local list can appear as a gap. Check the quoted evidence before changing anything.
- Batch ranking and the application tracker are in the local app only.

## Try the sample and check the output

The repository ships a made-up CV and a made-up posting in `samples/`. No real person or company is in them.

Click **Load the sample job and CV**, then **Check my CV**. With the sample loaded, the browser build reports:

```text
Requirement coverage
Your CV covers 1 of 2 hard requirements, and partly covers 1.
1 covered   1 partly covered   0 not found

Partly   We need a QA automation engineer skilled in Python, Selenium,
         REST API testing, CI/CD, Playwright, and performance testing.
         Python · Selenium · REST API · CI/CD        (covered)
         Playwright · performance testing           (missing)
         Line 8  Python, Selenium, REST API testing, Postman, CI/CD, Git, pytest
         Line 12 Built Selenium and Python regression tests for web applications.

Covered  The engineer will own regression quality.
         Line 12 Built Selenium and Python regression tests for web applications.

Missing keywords
Frameworks and libraries   Playwright
Practices and methods      performance testing

Tailored draft
QA AUTOMATION ENGINEER
qa.automation@example.com · +91 90000 00000 · Hyderabad, India

TARGETED SUMMARY
QA engineer with four years of experience in API testing and test automation.
Built Selenium and Python regression tests for web applications.

EXPERIENCE
QA Engineer at Northwind Systems, 2021 - Present
Reduced regression time by 30%.
Tested REST APIs with Postman and added tests to CI pipelines.
```

Playwright and performance testing are reported as gaps and never written into the draft. The DOCX download contains the same draft, followed by the coverage report.

## Run the browser build locally

You need Node.js 20 or newer. Check it with:

```bash
node --version
```

Then:

```bash
git clone https://github.com/dcr6174/cv-rag-tailor.git
cd cv-rag-tailor/web
npm install
npm run dev
```

Open the address it prints, usually http://localhost:5173/cv-rag-tailor/.

To build and serve the production files exactly as GitHub Pages does:

```bash
npm run build
npm run preview
```

### Tests

```bash
cd web
npm test        # 104 tests, vitest + jsdom
```

The Python app has its own suite:

```bash
pip install -r requirements-dev.txt
pytest -q       # 93 tests
```

The browser tests cover text normalisation and the skill lexicon, requirement extraction, evidence parsing, the coverage matrix (including requirements that name no skill), BM25 retrieval, the three verification gates, provenance labels, page budgets, the parseability checks, PDF layout geometry, DOCX structure and file intake errors, the end-to-end pipeline on the sample pair, and both exports.

## Which build does what

| | Browser build | Local Python app |
| --- | --- | --- |
| Install | none | Python 3.10+ |
| Your CV stays on your machine | yes, in the tab | yes, in memory |
| Requirement coverage with evidence | yes | yes |
| Provenance on every line | yes | yes |
| Verification gate | yes | yes |
| Parseability checks | from the real PDF or DOCX layout | from extracted text |
| DOCX export | yes | yes |
| PDF export | no | yes |
| Page budget (1 or 2 pages) | yes | yes |
| Batch ranking of several jobs | no | yes |
| Application tracker | no | yes, local SQLite |
| HTTP API | no | yes |

## The local Python app

```bash
git clone https://github.com/dcr6174/cv-rag-tailor.git
cd cv-rag-tailor
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn cv_tailor.api:app --app-dir src
```

Open http://127.0.0.1:8000. On Windows, if PowerShell blocks the activate script, run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` once.

![The local app: coverage matrix](docs/screenshot-results.png)
![The local app: a line and its evidence](docs/screenshot-proof.png)
![The local app: the application tracker](docs/screenshot-tracker.png)

### The local app's extra features

- **Page budget.** Choose a one-page or two-page CV. The strongest evidence is selected to fit, and omissions are logged.
- **Batch ranking.** Paste several job descriptions separated by a line containing only `---` and see which roles your CV fits best, ranked by hard-requirement coverage.
- **Application tracker.** Keep every application in a local SQLite file (`~/.cv-tailor/applications.db`), tailor each against its stored posting, and move it through saved, applied, interview, offer, rejected, or withdrawn. Set `CV_TAILOR_DB` to use another file.
- **DOCX and PDF export** with the coverage report attached.
- **HTTP API** for everything above. Interactive docs at http://127.0.0.1:8000/docs.

| Endpoint | Purpose |
| --- | --- |
| `GET /` | Local browser interface |
| `GET /health` | Health check |
| `GET /samples` | Sample job description and CV |
| `POST /tailor` | Tailor pasted text (`job_description`, `base_cv`, `page_budget` 1-2) |
| `POST /tailor-upload` | Tailor an uploaded CV file (`.txt`, `.md`, `.pdf`, `.docx`, max 5 MB) |
| `POST /rank` | Rank several job descriptions against one CV |
| `POST /export/docx` | Download the tailored CV as DOCX |
| `POST /export/pdf` | Download the tailored CV as PDF |
| `GET /api/applications` | List tracked applications |
| `POST /api/applications/{id}/tailor` | Run the pipeline on a stored posting |
| `GET /api/applications/export.csv` | All applications as CSV |
| `GET /api/stats` | Counts per status, average coverage, follow-ups due |

## How the coverage is decided

1. **The CV becomes evidence.** Every line is a record with its section, skills, dates and numbers, and it keeps the line number it came from.
2. **The posting becomes requirements.** Sentences and bullets are split, hard and preferred are separated, stated years are read per requirement, and headings like `Requirements:` or `Acme | Senior Engineer` are not treated as requirements.
3. **Each requirement is matched.** A requirement is covered only when a line carries every skill it names, partly covered when it carries some, and not found when no line does. A requirement that names nothing in the local skill list is matched on its own words and labelled as such, so it is never quietly called missing.
4. **The draft is composed from your own lines.** The most relevant evidence comes first inside the page budget. A clause can move to the front of a bullet, which is why that line is labelled `rephrased`.
5. **The gate runs last.** Numbers must exist in your CV, names must exist in your CV, and every non-copied sentence must be backed by the evidence it cites. Failures are removed, not warned about.

## Privacy

- No accounts, no analytics, no third-party scripts, no fonts fetched from a CDN.
- The browser build makes no network requests at all: the page is served with `connect-src 'none'`, and the only fetches are the page's own files.
- The file you drop is read in the tab and dropped when you close it. It is never written to disk by the app.
- The local app keeps uploaded text in memory and stores only what you add to the tracker, in your own SQLite file. Job URLs are saved as text and never fetched.

## Project layout

```text
web/                 browser build (Vite, TypeScript, no framework)
  src/lib/           text, requirements, evidence, retrieval, coverage, tailor, verify, parseability
  src/lib/extract/   pdf.js extraction, DOCX package reading, file intake
  tests/             vitest suites
src/cv_tailor/       Python service and its local UI
samples/             the made-up CV and posting used by both builds
docs/                screenshots
```

## Common errors

| Error | Fix |
| --- | --- |
| `npm: command not found` | Install Node.js 20 or newer from https://nodejs.org and reopen the terminal. |
| `This PDF has no text layer` | The PDF is a scan or an image export. Export it again as a text PDF, or upload the DOCX. |
| `This PDF is password protected` | Remove the password in your PDF reader, then upload it again. |
| `"doc" files cannot be read here` | Save the file as `.docx` and upload that. |
| `That file is larger than 5 MB` | Export a smaller file. A CV should be well under 1 MB. |
| `Paste the whole job description` | The box needs the posting text, at least 40 characters. |
| `python is not recognized` (Windows) | Reinstall Python and tick **Add python.exe to PATH**, then reopen PowerShell. |
| `No module named 'cv_tailor'` | Start the local app with `--app-dir src` from the repository folder. |
| `port 8000 is already in use` | Use another port: `uvicorn cv_tailor.api:app --app-dir src --port 8001`. |

## License

MIT. Built by [Chandrashekhar Reddy](https://github.com/dcr6174).
