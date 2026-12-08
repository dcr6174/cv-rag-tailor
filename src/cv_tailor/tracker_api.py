"""HTTP routes for the local application tracker (mounted by api.py)."""
from __future__ import annotations

from datetime import date
from functools import lru_cache
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .exports import build_docx, build_pdf
from .jobmeta import extract_company_role
from .models import TailorResponse
from .pipeline import match_score, tailor_cv
from .tracker import (
    STATUSES,
    TRANSITIONS,
    ApplicationRepository,
    NotFoundError,
    TrackerError,
    TransitionError,
    default_db_path,
)

router = APIRouter(prefix="/api", tags=["tracker"])

Status = Literal["saved", "applied", "interview", "offer", "rejected", "withdrawn"]


@lru_cache(maxsize=8)
def _repo_for(path: str) -> ApplicationRepository:
    return ApplicationRepository(path)


def get_repo() -> ApplicationRepository:
    """Resolve the DB path on every request so CV_TAILOR_DB can change (tests)."""
    return _repo_for(str(default_db_path()))


class ApplicationCreate(BaseModel):
    jd_text: str = Field(min_length=20)
    job_url: str | None = Field(default=None, max_length=2000)
    company: str | None = Field(default=None, max_length=200)
    role: str | None = Field(default=None, max_length=200)
    base_cv: str | None = None
    notes: str = ""
    follow_up: date | None = None
    status: Status = "saved"


class ApplicationUpdate(BaseModel):
    company: str | None = Field(default=None, min_length=1, max_length=200)
    role: str | None = Field(default=None, min_length=1, max_length=200)
    job_url: str | None = Field(default=None, max_length=2000)
    jd_text: str | None = Field(default=None, min_length=20)
    base_cv: str | None = None
    notes: str | None = None
    follow_up: date | None = None
    status: Status | None = None


class TailorApplicationRequest(BaseModel):
    base_cv: str | None = Field(default=None, min_length=20)
    page_budget: int | None = Field(default=None, ge=1, le=2)


class ApplicationOut(BaseModel):
    id: int
    company: str
    role: str
    job_url: str | None
    jd_text: str
    base_cv: str | None
    status: Status
    match_score: float | None
    notes: str
    follow_up: date | None
    tailored: TailorResponse | None
    page_budget: int
    created_at: str
    updated_at: str
    allowed_transitions: list[Status]


class ApplicationSummary(BaseModel):
    id: int
    company: str
    role: str
    job_url: str | None
    status: Status
    match_score: float | None
    follow_up: date | None
    has_tailored: bool
    created_at: str
    updated_at: str
    allowed_transitions: list[Status]


class FollowUp(BaseModel):
    id: int
    company: str
    role: str
    status: Status
    follow_up: date


class StatsOut(BaseModel):
    total: int
    by_status: dict[str, int]
    average_match_score: float | None
    scored: int
    upcoming_follow_ups: list[FollowUp]
    overdue_follow_ups: int


def _load(repo: ApplicationRepository, app_id: int):
    try:
        return repo.get(app_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _summary(app) -> dict[str, Any]:
    data = app.to_dict()
    data["has_tailored"] = app.tailored is not None
    return data


@router.get("/applications", response_model=list[ApplicationSummary])
def list_applications(
    status: Status | None = Query(default=None),
    repo: ApplicationRepository = Depends(get_repo),
) -> list[dict[str, Any]]:
    return [_summary(a) for a in repo.list(status)]


@router.post("/applications", response_model=ApplicationOut, status_code=201)
def create_application(body: ApplicationCreate,
                       repo: ApplicationRepository = Depends(get_repo)) -> dict[str, Any]:
    guessed_company, guessed_role = extract_company_role(body.jd_text)
    company = (body.company or "").strip() or guessed_company or "Unknown company"
    role = (body.role or "").strip() or guessed_role or "Untitled role"
    app = repo.create(
        company=company, role=role, jd_text=body.jd_text, job_url=(body.job_url or None),
        base_cv=body.base_cv or None, notes=body.notes,
        follow_up=body.follow_up.isoformat() if body.follow_up else None, status=body.status,
    )
    return app.to_dict()


@router.get("/applications/export.csv")
def export_applications_csv(repo: ApplicationRepository = Depends(get_repo)) -> Response:
    return Response(
        content=repo.export_csv(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="applications.csv"'},
    )


@router.get("/applications/{app_id}", response_model=ApplicationOut)
def get_application(app_id: int, repo: ApplicationRepository = Depends(get_repo)) -> dict[str, Any]:
    return _load(repo, app_id).to_dict()


@router.patch("/applications/{app_id}", response_model=ApplicationOut)
def update_application(app_id: int, body: ApplicationUpdate,
                       repo: ApplicationRepository = Depends(get_repo)) -> dict[str, Any]:
    _load(repo, app_id)
    fields = {k: getattr(body, k) for k in body.model_fields_set}
    for required in ("company", "role", "jd_text", "status"):
        if required in fields and fields[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} cannot be empty.")
    if fields.get("follow_up") is not None:
        fields["follow_up"] = fields["follow_up"].isoformat()
    try:
        return repo.update(app_id, **fields).to_dict()
    except TransitionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except TrackerError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.delete("/applications/{app_id}", status_code=204)
def delete_application(app_id: int, repo: ApplicationRepository = Depends(get_repo)) -> Response:
    try:
        repo.delete(app_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(status_code=204)


@router.post("/applications/{app_id}/tailor", response_model=ApplicationOut)
def tailor_application(app_id: int, body: TailorApplicationRequest | None = None,
                       repo: ApplicationRepository = Depends(get_repo)) -> dict[str, Any]:
    app = _load(repo, app_id)
    body = body or TailorApplicationRequest()
    base_cv = body.base_cv or app.base_cv
    if not base_cv or len(base_cv.strip()) < 20:
        raise HTTPException(status_code=422,
                            detail="Add a base CV (at least 20 characters) before tailoring.")
    page_budget = body.page_budget or app.page_budget or 1
    result = tailor_cv(base_cv, app.jd_text, page_budget)
    saved = repo.save_tailored(app_id, result.model_dump(), match_score(result.coverage),
                               base_cv, page_budget)
    return saved.to_dict()


@router.get("/applications/{app_id}/export/{kind}")
def export_application(app_id: int, kind: Literal["docx", "pdf"],
                       repo: ApplicationRepository = Depends(get_repo)) -> Response:
    app = _load(repo, app_id)
    if not app.tailored:
        raise HTTPException(status_code=409, detail="Tailor this application before exporting.")
    result = TailorResponse.model_validate(app.tailored)
    cov = result.coverage
    matched = sorted({s for row in cov.rows for s in row.covered_skills})
    args = (result.tailored_cv, cov.hard_covered, cov.hard_total, cov.preferred_covered,
            cov.preferred_total, matched, result.gaps)
    if kind == "docx":
        payload = build_docx(*args)
        media = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    else:
        payload = build_pdf(*args)
        media = "application/pdf"
    stem = _slug(f"{app.company}-{app.role}") or f"application-{app.id}"
    return Response(content=payload, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{stem}.{kind}"'})


@router.get("/stats", response_model=StatsOut)
def stats(repo: ApplicationRepository = Depends(get_repo)) -> dict[str, Any]:
    return repo.stats()


@router.get("/statuses")
def statuses() -> dict[str, Any]:
    return {"statuses": list(STATUSES),
            "transitions": {k: sorted(v, key=STATUSES.index) for k, v in TRANSITIONS.items()}}


def _slug(text: str) -> str:
    keep = "".join(c.lower() if c.isalnum() else "-" for c in text)
    return "-".join(p for p in keep.split("-") if p)[:60]

