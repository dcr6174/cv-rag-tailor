# Grounded CV RAG Tailor

Compare a CV with a job description, inspect the evidence for each suggestion and download a DOCX or PDF. After [setup](#setup), choose **Load the sample job + CV → Tailor my CV**. Click a suggested line to see the original evidence. Review the gaps before exporting.

![Start screen](docs/screenshot-home.png)
![Requirement coverage matrix](docs/screenshot-results.png)
![Click a line, see its evidence](docs/screenshot-proof.png)
![Job application tracker](docs/screenshot-tracker.png)
![On a phone](docs/screenshot-mobile.png)

## What it does

- **Requirement-coverage matrix, not a fake ATS score.** Real applicant tracking systems run keyword searches and knockout filters; they do not hand candidates a percentage. The app parses the job description into hard and preferred requirements (including years-per-skill) and shows coverage per requirement, with evidence links.
- **ATS parseability check.** Flags tables, multi-column layouts, non-standard section names, missing contact details, unparseable dates, and over-length CVs - the things that actually break parsers.
- **A verification gate, not a prompt.** After generation, every line must pass three deterministic checks or it is blocked and removed:
  1. **Number allowlist** - any number not present in your base CV is blocked.
  2. **Entity allowlist** - any tool, certification, employer, or title not present in your base CV is blocked.
  3. **Entailment** - every generated sentence must be entailed by the evidence it cites.
- **Provenance labels.** Every tailored line is labeled **verbatim** (copied exactly), **rephrased** (same words, reordered), or **reframed** (a new framing of cited evidence). Click any line to see its source evidence, connected visually.
- **Structured evidence records.** Your CV is parsed into records with role, employer, date range, skills, quantified outcomes, and action-verb class - structure is what makes the guards enforceable.
- **Page budget.** Choose a 1-page or 2-page CV; the strongest evidence is selected to fit, and omissions are logged.
- **Batch JD ranking.** Paste several job descriptions and see which roles your CV already fits best, ranked by hard-requirement coverage.
- **Private by design.** Everything runs locally. Uploaded files (.txt, .md, .pdf, .docx) are processed in memory and never written to disk or sent anywhere. The optional tracker saves only what you add to it, in a local SQLite file.
- **Export** the reviewed result as DOCX or PDF, with the coverage report attached.
- **Job application tracker.** Keep every application in a local SQLite file, tailor each one against its stored JD, and move it through saved, applied, interview, offer, rejected, or withdrawn.

## Prerequisites

- Python 3.10 or newer
- Windows, macOS, or Linux

Check your Python:

```powershell
python --version
```

If that fails on Windows, install Python from https://www.python.org/downloads/ and tick **Add python.exe to PATH** during setup.

## Setup

**Windows (PowerShell):**

```powershell
git clone https://github.com/dcr6174/cv-rag-tailor.git
cd cv-rag-tailor
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn cv_tailor.api:app --app-dir src
```

If PowerShell blocks the activate script, run this once first:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

**macOS / Linux:**

```bash
git clone https://github.com/dcr6174/cv-rag-tailor.git
cd cv-rag-tailor
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn cv_tailor.api:app --app-dir src
```

Then open http://127.0.0.1:8000 in your browser.

## Try it in one click

1. Start the app and open http://127.0.0.1:8000.
2. Click **Load the sample job + CV**.
3. Click **Tailor my CV**.
4. Click any tailored line to see the evidence it came from, connected by a line. Check the coverage matrix, the parseability checks, and the provenance labels.
5. Click **Download DOCX** or **Download PDF**.

The sample pair covers 1 of 2 hard requirements fully, reports Playwright, CI/CD, and performance testing as honest gaps, and never inserts them into the tailored CV.

## Batch ranking

Open the **Batch rank JDs** tab, paste your base CV and several job descriptions separated by a line containing only `---`, and click **Rank these jobs**. You get a sorted table: weighted coverage, hard/preferred requirement counts, and top gaps for each role.

## Tracker

CSV export prefixes formula-like text with an apostrophe, even after leading spaces. This affects the exported cells only. Your saved application keeps the original text.

The **Tracker** tab (or http://127.0.0.1:8000/#tracker) is a small job-hunt board built on the same pipeline.

- **Add an application.** Paste the job description, plus an optional job URL. The URL is only stored; nothing is fetched. If you leave company and role blank, they are guessed from the JD text (for example "Acme | Backend Developer" or "Globex is hiring a data analyst"). Anything it cannot work out stays "Unknown company" or "Untitled role" for you to edit.
- **Tailor per job.** Click **Tailor for this job** to run the normal pipeline on the stored JD and your base CV. The tracker saves the full result: coverage matrix, tailored lines, gaps, and a **match score**. That score is the weighted share of JD requirements your CV covers (hard requirements count fully, preferred ones half). It summarises the matrix, which is always shown next to it. It does not predict how an ATS will rank you.
- **Re-export any time.** **Download DOCX** and **Download PDF** rebuild the files from the saved result with the same exporters.
- **Move cards with the keyboard.** Each card has a **Move to...** menu that lists only the allowed next statuses. Nothing is drag-only. You can't skip from saved straight to offer, and a rejected or withdrawn application can be reopened as saved.
- **Follow-ups, notes, stats.** Set a follow-up date and notes on each application. The header shows how many you track, how many are active, the average match score, and follow-ups due in the next 14 days, including overdue ones.
- **Export CSV.** **Export CSV** downloads every application. Cells that start with `=`, `+`, `-`, or `@` are escaped so spreadsheets don't run them as formulas.

**Where the data lives.** Everything goes into one SQLite file, by default `~/.cv-tailor/applications.db`. To use a different file, set `CV_TAILOR_DB`:

```bash
CV_TAILOR_DB=./my-hunt.db uvicorn cv_tailor.api:app --app-dir src
```

```powershell
$env:CV_TAILOR_DB = "C:\Users\me\job-hunt.db"; uvicorn cv_tailor.api:app --app-dir src
```

The tracker form remembers the last base CV you pasted in your browser's local storage, so you don't have to paste it again for every application. To back up your data, copy the `.db` file. To wipe it, delete the file.

## Common errors

| Error | Fix |
| --- | --- |
| `python is not recognized` (Windows) | Reinstall Python and tick **Add python.exe to PATH**, then reopen PowerShell. |
| `cannot be loaded because running scripts is disabled` | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` once. |
| `No module named 'cv_tailor'` | Start the server with `--app-dir src` from the repo folder, as shown above. |
| `port 8000 is already in use` | Use another port: `uvicorn cv_tailor.api:app --app-dir src --port 8001`. |
| `Unsupported file type` | Upload .txt, .md, .pdf, or .docx only. |
| `No readable text was found` | The PDF may be a scanned image; export it as text first. |

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /` | Browser interface |
| `GET /health` | Health check |
| `GET /samples` | Sample job description and CV |
| `POST /tailor` | Tailor pasted text (`job_description`, `base_cv`, `page_budget` 1-2) |
| `POST /tailor-upload` | Tailor an uploaded CV file (`.txt`, `.md`, `.pdf`, `.docx`, max 5 MB) |
| `POST /rank` | Rank several job descriptions against one CV |
| `POST /export/docx` | Download the tailored CV as DOCX |
| `POST /export/pdf` | Download the tailored CV as PDF |
| `GET /api/applications` | List tracked applications (optional `?status=`) |
| `POST /api/applications` | Create an application (`jd_text`, optional `job_url`, `company`, `role`, `base_cv`, `notes`, `follow_up`) |
| `GET /api/applications/{id}` | One application, including the stored tailored output |
| `PATCH /api/applications/{id}` | Edit fields or change status (invalid transitions return 409) |
| `DELETE /api/applications/{id}` | Delete an application |
| `POST /api/applications/{id}/tailor` | Run the pipeline on the stored JD + base CV (optional `base_cv`, `page_budget`) and save the result and match score |
| `GET /api/applications/{id}/export/docx` / `pdf` | Re-export the saved tailored CV |
| `GET /api/applications/export.csv` | All applications as CSV |
| `GET /api/stats` | Counts per status, average match score, upcoming and overdue follow-ups |

Interactive API docs: http://127.0.0.1:8000/docs

## Tests

```bash
pip install -r requirements-dev.txt
pytest
```

The tests cover evidence parsing, requirement extraction, BM25 retrieval, the verification gates, provenance labels, page budgets, batch ranking, the API, and both export formats. For the tracker they also cover the SQLite repository, status transitions, stats, CSV export, company/role detection, and its API endpoints. Each tracker test uses its own temporary database.

## Privacy

- No accounts, no tracking, no external API calls.
- Uploaded files are read into memory, text is extracted, and the bytes are discarded. (The tracker stores the JD and base CV text you save with an application.)
- Nothing you paste or upload leaves your computer.
- Tracked applications are stored only in your local SQLite file (`CV_TAILOR_DB`). Job URLs are saved as text and never fetched.
