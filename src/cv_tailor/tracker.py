"""Local job-application tracker, stored in a single SQLite file.

Nothing leaves the machine: the database lives at ``$CV_TAILOR_DB`` or
``~/.cv-tailor/applications.db``. Each application keeps the pasted job
description, the base CV it was tailored from, and the full tailored
output (coverage matrix, tailored lines, gaps) as JSON, so DOCX/PDF can be
re-exported later with the same exporters as the main tailoring flow.
"""
from __future__ import annotations

import csv
import io
import json
import os
import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

STATUSES = ("saved", "applied", "interview", "offer", "rejected", "withdrawn")
ACTIVE_STATUSES = ("saved", "applied", "interview", "offer")

# Forward moves through the hunt, plus "reopen" for closed applications.
TRANSITIONS: dict[str, frozenset[str]] = {
    "saved": frozenset({"applied", "rejected", "withdrawn"}),
    "applied": frozenset({"interview", "offer", "rejected", "withdrawn"}),
    "interview": frozenset({"offer", "rejected", "withdrawn"}),
    "offer": frozenset({"withdrawn", "rejected"}),
    "rejected": frozenset({"saved"}),
    "withdrawn": frozenset({"saved"}),
}

CSV_COLUMNS = ("id", "company", "role", "status", "match_score", "follow_up", "job_url",
               "created_at", "updated_at", "notes")
EDITABLE = ("company", "role", "job_url", "jd_text", "base_cv", "notes", "follow_up")

SCHEMA = """
CREATE TABLE IF NOT EXISTS applications (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    company      TEXT NOT NULL,
    role         TEXT NOT NULL,
    job_url      TEXT,
    jd_text      TEXT NOT NULL,
    base_cv      TEXT,
    status       TEXT NOT NULL DEFAULT 'saved',
    match_score  REAL,
    notes        TEXT NOT NULL DEFAULT '',
    follow_up    TEXT,
    tailored     TEXT,
    page_budget  INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
"""


class TrackerError(Exception):
    """Base class for tracker errors."""


class NotFoundError(TrackerError):
    pass


class TransitionError(TrackerError):
    pass


def default_db_path() -> Path:
    env = os.environ.get("CV_TAILOR_DB", "").strip()
    return Path(env).expanduser() if env else Path.home() / ".cv-tailor" / "applications.db"


def can_transition(current: str, new: str) -> bool:
    """Same-status updates are a no-op and always allowed."""
    return current == new or new in TRANSITIONS.get(current, frozenset())


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _validate_date(value: str | None) -> str | None:
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value)).isoformat()
    except ValueError as exc:
        raise TrackerError(f"Follow-up date must be YYYY-MM-DD, got {value!r}.") from exc


@dataclass
class Application:
    id: int
    company: str
    role: str
    job_url: str | None
    jd_text: str
    base_cv: str | None
    status: str
    match_score: float | None
    notes: str
    follow_up: str | None
    tailored: dict[str, Any] | None
    page_budget: int
    created_at: str
    updated_at: str
    allowed_transitions: list[str] = field(default_factory=list)

    @classmethod
    def from_row(cls, row: sqlite3.Row) -> Application:
        data = dict(row)
        data["tailored"] = json.loads(data["tailored"]) if data["tailored"] else None
        app = cls(**data)
        app.allowed_transitions = sorted(TRANSITIONS.get(app.status, frozenset()),
                                         key=STATUSES.index)
        return app

    def to_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


class ApplicationRepository:
    """Thin data-access layer. One short-lived connection per operation,
    which keeps it safe under FastAPI's threadpool."""

    _init_lock = threading.Lock()

    def __init__(self, path: str | Path):
        self.path = Path(path)
        with self._init_lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self._connect() as conn:
                conn.executescript(SCHEMA)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.path, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    # --- CRUD -------------------------------------------------------------
    def create(self, *, company: str, role: str, jd_text: str, job_url: str | None = None,
               base_cv: str | None = None, notes: str = "", follow_up: str | None = None,
               status: str = "saved") -> Application:
        if status not in STATUSES:
            raise TrackerError(f"Unknown status {status!r}.")
        now = _now()
        with self._connect() as conn:
            cur = conn.execute(
                "INSERT INTO applications (company, role, job_url, jd_text, base_cv, status, notes,"
                " follow_up, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (company, role, job_url, jd_text, base_cv, status, notes or "",
                 _validate_date(follow_up), now, now),
            )
            new_id = cur.lastrowid
        return self.get(int(new_id))

    def get(self, app_id: int) -> Application:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM applications WHERE id = ?", (app_id,)).fetchone()
        if row is None:
            raise NotFoundError(f"Application {app_id} not found.")
        return Application.from_row(row)

    def list(self, status: str | None = None) -> list[Application]:
        query = "SELECT * FROM applications"
        params: tuple[Any, ...] = ()
        if status:
            query += " WHERE status = ?"
            params = (status,)
        query += " ORDER BY updated_at DESC, id DESC"
        with self._connect() as conn:
            return [Application.from_row(r) for r in conn.execute(query, params)]

    def update(self, app_id: int, **fields: Any) -> Application:
        current = self.get(app_id)
        changes: dict[str, Any] = {}
        for key, value in fields.items():
            if key == "status":
                if value not in STATUSES:
                    raise TrackerError(f"Unknown status {value!r}.")
                if not can_transition(current.status, value):
                    allowed = ", ".join(current.allowed_transitions) or "none"
                    raise TransitionError(
                        f"Cannot move from {current.status} to {value}. Allowed: {allowed}.")
                changes["status"] = value
            elif key == "follow_up":
                changes["follow_up"] = _validate_date(value)
            elif key in EDITABLE:
                changes[key] = "" if (key == "notes" and value is None) else value
            else:
                raise TrackerError(f"Field {key!r} cannot be edited.")
        if not changes:
            return current
        changes["updated_at"] = _now()
        assignments = ", ".join(f"{k} = ?" for k in changes)
        with self._connect() as conn:
            conn.execute(f"UPDATE applications SET {assignments} WHERE id = ?",
                         (*changes.values(), app_id))
        return self.get(app_id)

    def save_tailored(self, app_id: int, tailored: dict[str, Any], score: float,
                      base_cv: str, page_budget: int) -> Application:
        self.get(app_id)
        with self._connect() as conn:
            conn.execute(
                "UPDATE applications SET tailored = ?, match_score = ?, base_cv = ?, page_budget = ?,"
                " updated_at = ? WHERE id = ?",
                (json.dumps(tailored), score, base_cv, page_budget, _now(), app_id),
            )
        return self.get(app_id)

    def delete(self, app_id: int) -> None:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM applications WHERE id = ?", (app_id,))
        if cur.rowcount == 0:
            raise NotFoundError(f"Application {app_id} not found.")

    # --- reporting --------------------------------------------------------
    def stats(self, today: date | None = None, horizon_days: int = 14) -> dict[str, Any]:
        today = today or date.today()
        apps = self.list()
        by_status = {s: 0 for s in STATUSES}
        for app in apps:
            by_status[app.status] = by_status.get(app.status, 0) + 1
        scores = [a.match_score for a in apps if a.match_score is not None]
        limit = today + timedelta(days=horizon_days)
        upcoming, overdue = [], 0
        for app in apps:
            if not app.follow_up or app.status not in ACTIVE_STATUSES:
                continue
            due = date.fromisoformat(app.follow_up)
            if due < today:
                overdue += 1
            elif due <= limit:
                upcoming.append({"id": app.id, "company": app.company, "role": app.role,
                                 "status": app.status, "follow_up": app.follow_up})
        upcoming.sort(key=lambda x: (x["follow_up"], x["id"]))
        return {
            "total": len(apps),
            "by_status": by_status,
            "average_match_score": round(sum(scores) / len(scores), 1) if scores else None,
            "scored": len(scores),
            "upcoming_follow_ups": upcoming,
            "overdue_follow_ups": overdue,
        }

    def export_csv(self) -> str:
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(CSV_COLUMNS)
        for app in sorted(self.list(), key=lambda a: a.id):
            row = app.to_dict()
            writer.writerow([_csv_safe(row[col]) for col in CSV_COLUMNS])
        return buffer.getvalue()


def _csv_safe(value: Any) -> Any:
    """Neutralise spreadsheet formula injection in user-supplied text."""
    # Some spreadsheet importers trim whitespace before interpreting formulas.
    if isinstance(value, str) and (
        value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(("=", "+", "-", "@"))
    ):
        return "'" + value
    return "" if value is None else value
