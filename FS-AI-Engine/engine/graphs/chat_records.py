"""
FS-AI-Engine/graphs/chat_records.py
===================================
Meeting records: date formatting and reading the dates a tool call asks for.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any


def format_meeting_date(raw: Any) -> str | None:
    """Meeting start as 'YYYY-MM-DD HH:MM UTC'. Fireflies stores epoch milliseconds; ISO strings pass through."""
    if not raw:
        return None
    text = str(raw).strip()
    try:
        number = float(text)
    except ValueError:
        try:
            parsed = datetime.fromisoformat(text)
            parsed = parsed.astimezone(UTC) if parsed.tzinfo else parsed.replace(tzinfo=UTC)
            return parsed.strftime("%Y-%m-%d %H:%M UTC")
        except ValueError:
            return text
    if number <= 0:
        return None
    seconds = number / 1000 if number > 1e11 else number
    return datetime.fromtimestamp(seconds, tz=UTC).strftime("%Y-%m-%d %H:%M UTC")


def _unscope_proj(pid: str | None) -> str | None:
    if pid and ":" in pid and len(pid.split(":", 1)[0]) == 36:
        return pid.split(":", 1)[1]
    return pid


def resolve_day(value: str | None, held: list[date]) -> date | None:
    """'YYYY-MM-DD' as given; 'MM-DD' (no year stated) takes the newest year with a meeting on that day."""
    value = (value or "").strip()
    try:
        return date.fromisoformat(value)
    except ValueError:
        pass
    try:
        month, day = (int(part) for part in value.split("-"))
        return date(max((d.year for d in held if (d.month, d.day) == (month, day)), default=datetime.now(UTC).year), month, day)
    except ValueError:
        return None
