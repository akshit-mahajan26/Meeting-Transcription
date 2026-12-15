"""Limits, SQL fragments and the input error shared by the chat agent's tools."""

from __future__ import annotations

MAX_ROWS = 100
MAX_NAMES = 50  # recorded speakers listed when a name matches nobody
MAX_SUMMARIES = 5  # meetings one summary call returns
SUMMARY_MAX_CHARS = 4000
_NO_SUMMARY = "No transcript content available"  # how the placeholder stored for an empty meeting begins
_NOTHING_FOUND = "(nothing found)"

# meetings.date holds ISO strings or, in older rows, epoch milliseconds (or seconds)
_NUMERIC = r"m.date ~ '^[0-9]+(\.[0-9]+)?$'"
_NUMBER = "NULLIF(CAST(m.date AS numeric), 0)"
_HELD = (
    f"CASE WHEN {_NUMERIC} THEN to_timestamp(CASE WHEN {_NUMBER} > 100000000000 THEN {_NUMBER} / 1000 "
    f"ELSE {_NUMBER} END) WHEN m.date ~ '^[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}' THEN CAST(m.date AS timestamptz) END"
)
_MONTH = f"COALESCE(to_char({_HELD}, 'YYYY-MM'), 'no date')"
_SPEAKER = "COALESCE(t.metadata->>'speaker', t.speaker_name, 'Unknown')"
_TITLE = "COALESCE(NULLIF(trim(m.title), ''), m.id)"
_TURNS_OF_M = "FROM speaker_turns t WHERE t.meeting_id = m.id AND t.user_id = :u_id"


class ToolError(ValueError):
    """A tool input that cannot be used; the message is sent back to the model."""
