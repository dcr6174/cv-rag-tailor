"""Tracker tests: heuristics, repository layer, transitions, stats, CSV, API."""
from __future__ import annotations

import csv
import io
import sqlite3
import zipfile
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cv_tailor.api import app
from cv_tailor.jobmeta import extract_company_role
from cv_tailor.pipeline import match_score, tailor_cv
from cv_tailor.tracker import (
    STATUSES,
    TRANSITIONS,
    ApplicationRepository,
    NotFoundError,
    TrackerError,
    TransitionError,
    can_transition,
    default_db_path,
)

SAMPLES = Path(__file__).resolve().parents[1] / "samples"
JD = (SAMPLES / "job_description.txt").read_text()
CV = (SAMPLES / "base_cv.txt").read_text()


@pytest.fixture
def repo(tmp_path) -> ApplicationRepository:
    return ApplicationRepository(tmp_path / "apps.db")


@pytest.fixture
def client(tmp_path, monkeypatch) -> TestClient:
    monkeypatch.setenv("CV_TAILOR_DB", str(tmp_path / "api.db"))
    return TestClient(app)


def _make(repo: ApplicationRepository, **kw):
    data = {"company": "Northwind", "role": "QA Engineer", "jd_text": JD}
    data.update(kw)
    return repo.create(**data)


# --- heuristics ---------------------------------------------------------
@pytest.mark.parametrize(
    ("text", "company", "role"),
    [
        (JD, None, "QA Automation Engineer"),
        ("Senior Data Engineer - Northwind Analytics\nWe build pipelines.", "Northwind Analytics", "Senior Data Engineer"),
        ("Fabrikam | Backend Developer\nPython please.", "Fabrikam", "Backend Developer"),
        ("Company: Contoso Ltd\nJob title: Staff SRE\nDetails follow.", "Contoso Ltd", "Staff SRE"),
        ("Tailspin Toys is hiring a senior frontend developer to own our design system.", "Tailspin Toys", "Senior Frontend Developer"),
        ("Join Globex as a Machine Learning Engineer, working on search.", "Globex", "Machine Learning Engineer"),
        ("At Initech, we are looking for a product designer who loves research.", "Initech", "Product Designer"),
        ("About Umbrella Health\nWe are seeking an experienced data analyst with SQL skills.", "Umbrella Health", "Data Analyst"),
        ("Quillfeather Games is hiring an SDET with 5+ years of C# experience.", "Quillfeather Games", "SDET"),
        ("We want someone great. Lots of text with no names at all.", None, None),
        ("", None, None),
    ],
)
def test_extract_company_role(text, company, role) -> None:
    assert extract_company_role(text) == (company, role)


def test_extract_keeps_acronyms_and_never_invents() -> None:
    company, role = extract_company_role("We are hiring an iOS developer to build our app.")
    assert role == "iOS Developer"
    assert company is None


# --- repository -----------------------------------------------------------
def test_default_db_path_uses_env(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("CV_TAILOR_DB", str(tmp_path / "x.db"))
    assert default_db_path() == tmp_path / "x.db"
    monkeypatch.delenv("CV_TAILOR_DB")
    assert default_db_path() == Path.home() / ".cv-tailor" / "applications.db"


def test_create_get_list_delete(repo) -> None:
    a = _make(repo, job_url="https://example.com/job/1", follow_up="2027-01-05", notes="ref: Sam")
    assert a.id == 1 and a.status == "saved" and a.match_score is None
    assert a.created_at == a.updated_at
    assert repo.get(a.id).follow_up == "2027-01-05"
    _make(repo, company="Fabrikam", status="applied")
    assert [x.company for x in repo.list("applied")] == ["Fabrikam"]
    assert len(repo.list()) == 2
    repo.delete(a.id)
    with pytest.raises(NotFoundError):
        repo.get(a.id)
    with pytest.raises(NotFoundError):
        repo.delete(a.id)


def test_creates_parent_directory(tmp_path) -> None:
    repo = ApplicationRepository(tmp_path / "nested" / "dir" / "apps.db")
    _make(repo)
    assert (tmp_path / "nested" / "dir" / "apps.db").exists()


def test_update_fields_and_validation(repo) -> None:
    a = _make(repo)
    b = repo.update(a.id, notes="Called recruiter", follow_up="2027-02-01", company="Contoso")
    assert (b.notes, b.follow_up, b.company) == ("Called recruiter", "2027-02-01", "Contoso")
    assert repo.update(a.id, follow_up=None).follow_up is None
    with pytest.raises(TrackerError):
        repo.update(a.id, follow_up="next tuesday")
    with pytest.raises(TrackerError):
        repo.update(a.id, created_at="2000-01-01")
    with pytest.raises(TrackerError):
        repo.create(company="x", role="y", jd_text=JD, status="ghosted")


def test_save_tailored_round_trips_output(repo) -> None:
    a = _make(repo)
    result = tailor_cv(CV, JD, 1)
    score = match_score(result.coverage)
    saved = repo.save_tailored(a.id, result.model_dump(), score, CV, 1)
    assert saved.match_score == score
    assert saved.tailored["tailored_cv"] == result.tailored_cv
    assert saved.tailored["coverage"]["hard_total"] == result.coverage.hard_total
    assert saved.base_cv == CV


def test_match_score_is_bounded_and_derived_from_matrix() -> None:
    result = tailor_cv(CV, JD, 1)
    score = match_score(result.coverage)
    assert 0 < score < 100
    perfect = tailor_cv(CV, "Must have Python and Selenium experience for regression tests.", 1)
    assert match_score(perfect.coverage) == 100.0


# --- transitions ----------------------------------------------------------
def test_transition_table_covers_every_status() -> None:
    assert set(TRANSITIONS) == set(STATUSES)
    for targets in TRANSITIONS.values():
        assert targets <= set(STATUSES)


@pytest.mark.parametrize(("src", "dst", "ok"), [
    ("saved", "applied", True), ("applied", "interview", True), ("interview", "offer", True),
    ("offer", "withdrawn", True), ("rejected", "saved", True), ("applied", "applied", True),
    ("saved", "offer", False), ("saved", "interview", False), ("offer", "saved", False),
    ("rejected", "offer", False), ("interview", "applied", False),
])
def test_can_transition(src, dst, ok) -> None:
    assert can_transition(src, dst) is ok


def test_repository_enforces_transitions(repo) -> None:
    a = _make(repo)
    with pytest.raises(TransitionError):
        repo.update(a.id, status="offer")
    for step in ("applied", "interview", "offer"):
        a = repo.update(a.id, status=step)
    assert a.status == "offer"
    assert a.allowed_transitions == ["rejected", "withdrawn"]


# --- stats & CSV ----------------------------------------------------------
def test_stats(repo) -> None:
    today = date(2026, 12, 8)
    a = _make(repo, follow_up=(today + timedelta(days=3)).isoformat())
    _make(repo, company="B", status="applied", follow_up=(today - timedelta(days=1)).isoformat())
    _make(repo, company="C", status="applied", follow_up=(today + timedelta(days=30)).isoformat())
    _make(repo, company="D", status="rejected", follow_up=today.isoformat())
    repo.save_tailored(a.id, {"x": 1}, 80.0, CV, 1)
    repo.save_tailored(2, {"x": 1}, 60.0, CV, 1)
    s = repo.stats(today=today)
    assert s["total"] == 4
    assert s["by_status"] == {"saved": 1, "applied": 2, "interview": 0, "offer": 0,
                              "rejected": 1, "withdrawn": 0}
    assert s["average_match_score"] == 70.0 and s["scored"] == 2
    assert [f["company"] for f in s["upcoming_follow_ups"]] == ["Northwind"]  # closed + far ones excluded
    assert s["overdue_follow_ups"] == 1


def test_stats_empty(repo) -> None:
    s = repo.stats()
    assert s["total"] == 0 and s["average_match_score"] is None and s["upcoming_follow_ups"] == []


def test_export_csv_is_parseable_and_injection_safe(repo) -> None:
    _make(repo, notes="line one\nline, two")
    _make(repo, company="=HYPERLINK(\"http://evil\")", role="@SUM(A1)")
    rows = list(csv.DictReader(io.StringIO(repo.export_csv())))
    assert list(rows[0].keys())[:4] == ["id", "company", "role", "status"]
    assert rows[0]["notes"] == "line one\nline, two"
    assert rows[1]["company"].startswith("'=") and rows[1]["role"].startswith("'@")
    assert rows[0]["match_score"] == ""


def test_data_is_plain_sqlite(repo) -> None:
    _make(repo)
    with sqlite3.connect(repo.path) as conn:
        assert conn.execute("SELECT company FROM applications").fetchone() == ("Northwind",)


# --- API --------------------------------------------------------------------
def test_api_create_extracts_company_and_role(client) -> None:
    res = client.post("/api/applications", json={
        "jd_text": "Tailspin Toys is hiring a senior frontend developer to own our design system.",
        "job_url": "https://example.com/jobs/42"})
    assert res.status_code == 201
    body = res.json()
    assert (body["company"], body["role"]) == ("Tailspin Toys", "Senior Frontend Developer")
    assert body["status"] == "saved" and body["tailored"] is None
    assert body["allowed_transitions"] == ["applied", "rejected", "withdrawn"]


def test_api_create_explicit_values_win_and_fallbacks(client) -> None:
    body = client.post("/api/applications", json={"jd_text": JD, "company": "Acme"}).json()
    assert (body["company"], body["role"]) == ("Acme", "QA Automation Engineer")
    body = client.post("/api/applications", json={"jd_text": "x" * 30}).json()
    assert (body["company"], body["role"]) == ("Unknown company", "Untitled role")
    assert client.post("/api/applications", json={"jd_text": "short"}).status_code == 422
    assert client.post("/api/applications", json={"jd_text": JD, "status": "ghosted"}).status_code == 422


def test_api_crud_and_transitions(client) -> None:
    app_id = client.post("/api/applications", json={"jd_text": JD, "base_cv": CV}).json()["id"]
    assert client.get(f"/api/applications/{app_id}").json()["base_cv"] == CV
    res = client.patch(f"/api/applications/{app_id}", json={"status": "offer"})
    assert res.status_code == 409 and "Allowed" in res.json()["detail"]
    res = client.patch(f"/api/applications/{app_id}",
                       json={"status": "applied", "notes": "Sent via portal", "follow_up": "2027-01-10"})
    assert res.status_code == 200
    assert res.json()["status"] == "applied" and res.json()["follow_up"] == "2027-01-10"
    assert client.patch(f"/api/applications/{app_id}", json={"follow_up": None}).json()["follow_up"] is None
    assert client.patch(f"/api/applications/{app_id}", json={"follow_up": "soon"}).status_code == 422
    assert client.patch(f"/api/applications/{app_id}", json={"company": None}).status_code == 422
    listed = client.get("/api/applications", params={"status": "applied"}).json()
    assert [a["id"] for a in listed] == [app_id] and listed[0]["has_tailored"] is False
    assert "jd_text" not in listed[0]
    assert client.delete(f"/api/applications/{app_id}").status_code == 204
    assert client.get(f"/api/applications/{app_id}").status_code == 404
    assert client.delete(f"/api/applications/{app_id}").status_code == 404
    assert client.patch(f"/api/applications/{app_id}", json={"notes": "x"}).status_code == 404


def test_api_tailor_saves_result_and_score_then_exports(client) -> None:
    app_id = client.post("/api/applications", json={"jd_text": JD}).json()["id"]
    res = client.post(f"/api/applications/{app_id}/tailor")
    assert res.status_code == 422  # no base CV yet
    assert client.get(f"/api/applications/{app_id}/export/pdf").status_code == 409

    res = client.post(f"/api/applications/{app_id}/tailor", json={"base_cv": CV, "page_budget": 2})
    assert res.status_code == 200
    body = res.json()
    expected = tailor_cv(CV, JD, 2)
    assert body["tailored"]["tailored_cv"] == expected.tailored_cv
    assert body["match_score"] == match_score(expected.coverage)
    assert body["base_cv"] == CV and body["page_budget"] == 2
    # Re-tailor uses the stored CV without resending it.
    assert client.post(f"/api/applications/{app_id}/tailor").status_code == 200

    docx = client.get(f"/api/applications/{app_id}/export/docx")
    assert docx.status_code == 200 and "attachment" in docx.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(docx.content)) as zf:
        assert "word/document.xml" in zf.namelist()
    pdf = client.get(f"/api/applications/{app_id}/export/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert client.get(f"/api/applications/{app_id}/export/txt").status_code == 422


def test_api_csv_and_stats(client) -> None:
    a = client.post("/api/applications", json={"jd_text": JD, "base_cv": CV,
                                               "follow_up": (date.today() + timedelta(days=2)).isoformat()}).json()
    client.post("/api/applications", json={"jd_text": JD, "company": "Fabrikam", "status": "applied"})
    client.post(f"/api/applications/{a['id']}/tailor")
    res = client.get("/api/applications/export.csv")
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/csv")
    rows = list(csv.DictReader(io.StringIO(res.text)))
    assert {r["company"] for r in rows} == {"Unknown company", "Fabrikam"}
    stats = client.get("/api/stats").json()
    assert stats["total"] == 2
    assert stats["by_status"]["saved"] == 1 and stats["by_status"]["applied"] == 1
    assert stats["average_match_score"] is not None
    assert [f["id"] for f in stats["upcoming_follow_ups"]] == [a["id"]]
    meta = client.get("/api/statuses").json()
    assert meta["statuses"] == list(STATUSES)


def test_api_uses_isolated_db(client, tmp_path) -> None:
    client.post("/api/applications", json={"jd_text": JD})
    assert (tmp_path / "api.db").exists()


def test_home_page_has_tracker_view(client) -> None:
    body = client.get("/").text
    for needle in ("Tracker", "tracker-board", "Export CSV", "Follow-up"):
        assert needle in body


def test_csv_protects_leading_whitespace_without_changing_stored_fields(repo) -> None:
    original = "  =1+1"
    app = _make(repo, company=original, role="\n+2", notes="  ordinary note")
    row = next(csv.DictReader(io.StringIO(repo.export_csv())))
    assert row["company"] == "'" + original
    assert row["role"] == "'\n+2"
    assert row["notes"] == "  ordinary note"
    assert repo.get(app.id).company == original
