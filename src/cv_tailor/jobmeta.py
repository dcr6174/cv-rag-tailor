"""Guess the company and role from pasted job-description text.

Pure functions, no network: the tracker never fetches the job URL, so the
only source of truth is the text the user pasted. Every guess can be
overridden in the UI, and an unknown stays ``None`` rather than invented.
"""
from __future__ import annotations

import re

ROLE_WORDS = (
    "engineer", "developer", "manager", "analyst", "designer", "scientist", "lead",
    "director", "specialist", "consultant", "architect", "administrator", "coordinator",
    "intern", "officer", "tester", "writer", "researcher", "technician", "associate",
    "head", "programmer", "strategist", "editor", "accountant", "recruiter", "owner",
    "advocate", "representative", "assistant", "executive", "sre", "sdet", "devops",
)
_ROLE_RE = re.compile(r"\b(" + "|".join(ROLE_WORDS) + r")s?\b", re.IGNORECASE)

# A company name: capitalised tokens, optionally joined by "&", "and", "of".
_NAME = r"[A-Z0-9][\w&.'\-]*(?:\s+(?:[A-Z0-9][\w&.'\-]*|&|and|of|for))*"
_LABEL_COMPANY = re.compile(r"^\s*(?:company|employer|organi[sz]ation|hiring company)\s*[:\-]\s*(.+?)\s*$",
                            re.IGNORECASE | re.MULTILINE)
_LABEL_ROLE = re.compile(r"^\s*(?:job title|role|position|title|job)\s*[:\-]\s*(.+?)\s*$",
                         re.IGNORECASE | re.MULTILINE)
_COMPANY_PATTERNS = [
    re.compile(r"\b(" + _NAME + r")\s+is\s+(?:hiring|looking|seeking|searching|recruiting)\b"),
    re.compile(r"\b[Jj]oin\s+(" + _NAME + r")\s+as\b"),
    re.compile(r"\b[Jj]oin\s+(?:the\s+team\s+at\s+)?(" + _NAME + r")[,.!]"),
    re.compile(r"(?:^|[.!?]\s+)At\s+(" + _NAME + r"),\s+we\b", re.MULTILINE),
    re.compile(r"^\s*About\s+(" + _NAME + r")\s*:?\s*$", re.MULTILINE),
]
_ROLE_STOP = (r"(?=\s+(?:skilled|who|with|to|for|in|at|that|which|based|on|able|ready|"
              r"experienced|responsible|joining)\b|[,.;:!()\n]|$)")
_ROLE_PATTERNS = [
    re.compile(r"\b(?:need|seeking|hiring|looking\s+for|recruiting|searching\s+for|want)\s+(?:an?|our\s+next|a\s+new)\s+(.{3,60}?)" + _ROLE_STOP,
               re.IGNORECASE),
    re.compile(r"\b[Jj]oin\s+" + _NAME + r"\s+as\s+(?:an?|our)\s+(.{3,60}?)" + _ROLE_STOP),
    re.compile(r"\b(?:role|position)\s+of\s+(.{3,60}?)" + _ROLE_STOP, re.IGNORECASE),
]
_FIRST_LINE_SPLIT = re.compile(r"\s+(?:-|–|—|\||@|at)\s+")
_FLUFF = re.compile(r"^(?:(?:experienced|talented|passionate|motivated|driven|enthusiastic|skilled|"
                    r"curious|exceptional|outstanding|great|strong|dedicated)\s+)+", re.IGNORECASE)
_NOT_COMPANY = {"we", "you", "our", "the", "this", "about", "role", "job", "team", "the role",
                "about the role", "about you", "responsibilities", "requirements"}


def _smart_title(text: str) -> str:
    """Capitalise lowercase words but keep acronyms such as QA or iOS."""
    small = {"of", "and", "for", "the", "in", "to", "a", "an", "with"}
    words = text.split()
    out = []
    for i, word in enumerate(words):
        if word.islower() and (i == 0 or word not in small):
            out.append(word[0].upper() + word[1:])
        else:
            out.append(word)
    return " ".join(out)


def _clean(value: str, limit: int = 80) -> str | None:
    value = re.sub(r"\s+", " ", value).strip(" \t-–—|:,.;")
    if not value or len(value) > limit or value.lower() in _NOT_COMPANY:
        return None
    return value


def _first_line(jd: str) -> str:
    return next((line.strip() for line in jd.splitlines() if line.strip()), "")


def extract_company_role(jd_text: str) -> tuple[str | None, str | None]:
    """Return ``(company, role)`` guessed from JD text; ``None`` when unsure."""
    text = jd_text or ""
    company = role = None

    if match := _LABEL_COMPANY.search(text):
        company = _clean(match.group(1))
    if match := _LABEL_ROLE.search(text):
        role = _clean(match.group(1))

    # Headline such as "Senior Data Engineer - Acme Corp" or "Acme | Backend Developer".
    first = _first_line(text)
    if (company is None or role is None) and len(first) <= 90:
        parts = [p for p in _FIRST_LINE_SPLIT.split(first, maxsplit=1) if p.strip()]
        if len(parts) == 2:
            left, right = parts
            left_role, right_role = bool(_ROLE_RE.search(left)), bool(_ROLE_RE.search(right))
            if left_role and not right_role:
                role = role or _clean(left)
                company = company or _clean(right)
            elif right_role and not left_role:
                role = role or _clean(right)
                company = company or _clean(left)
        elif _ROLE_RE.search(first) and len(first.split()) <= 7 and not first.endswith("."):
            role = role or _clean(first)

    if company is None:
        for pattern in _COMPANY_PATTERNS:
            if match := pattern.search(text):
                candidate = _clean(match.group(1))
                if candidate and candidate.split()[0].lower() not in _NOT_COMPANY:
                    company = candidate
                    break

    if role is None:
        for pattern in _ROLE_PATTERNS:
            for match in pattern.finditer(text):
                candidate = _clean(_FLUFF.sub("", match.group(1)), limit=60)
                if candidate and _ROLE_RE.search(candidate):
                    role = _smart_title(candidate)
                    break
            if role:
                break

    return company, role
