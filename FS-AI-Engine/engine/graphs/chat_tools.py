"""
FS-AI-Engine/graphs/chat_tools.py
=================================
The three tools of the chat agent: search_transcripts, list_records and get_stats (described to the model
in prompts.AGENT_TOOLS). Each fetches only what it was asked for: the database filters, counts, sorts and
limits. The account and the user's meeting/project selection are added to every query from the request state;
no tool input can change them. Only fixed text is put into the SQL; every value is a bound parameter.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import date
from typing import Any

from sqlalchemy import text

from ..core.database import AsyncSessionLocal
from .chat_query import ChatState
from .chat_records import _unscope_proj, format_meeting_date, resolve_day
from .chat_retrieval import embed_query_node, vector_retrieval_node

MAX_ROWS = 100
MAX_NAMES = 50  # recorded speakers listed when a name matches nobody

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


class SearchUnavailableError(RuntimeError):
    """The question could not be embedded, so transcripts cannot be searched."""


def _words(value: str) -> list[str]:
    return re.findall(r"\w+", value.lower())


def _like(value: str) -> str:
    """`value` as literal text inside a LIKE pattern."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class Toolbox:
    """Runs the tool calls of one question and keeps the excerpts they returned, numbered once for all calls."""

    def __init__(self, state: ChatState) -> None:
        self.state = state
        self.chunks: list[dict[str, Any]] = []
        self.seen: dict[str, dict[str, str]] = {}  # meetings the tools returned, for citations

    @property
    def meetings(self) -> list[dict[str, str]]:
        return list(self.seen.values())

    async def selected_title(self) -> str | None:
        """The title of the meeting the user selected; None when none is selected or it is not theirs."""
        if not self.state.get("meeting_id"):
            return None
        where, params = await self._scope()
        rows = await self._query(f"SELECT {_TITLE} FROM meetings m WHERE {where}", params)
        return rows[0][0] if rows else None

    async def run(self, name: str, arguments: str) -> str:
        """The tool's result as text. Bad input comes back as an 'Error: ...' line, never as an exception."""
        tool = {
            "search_transcripts": self.search_transcripts,
            "list_records": self.list_records,
            "get_stats": self.get_stats,
        }.get(name)
        try:
            if tool is None:
                raise ToolError(f"there is no tool called {name!r}")
            try:
                args = json.loads(arguments or "{}")
                args = {k: v for k, v in args.items() if v not in (None, "", [])}
                return await tool(**args)
            except (json.JSONDecodeError, TypeError, AttributeError) as exc:
                raise ToolError(f"unusable inputs: {exc}") from exc
        except ToolError as exc:
            return f"Error: {exc}"

    # ------------------------------------------------------------------ shared filters

    async def _query(self, sql: str, params: dict[str, Any]) -> list[tuple]:
        if AsyncSessionLocal is None:
            return []
        async with AsyncSessionLocal() as session:
            await session.execute(text("SET LOCAL TIME ZONE 'UTC'"))  # meeting days are UTC days
            return [tuple(r) for r in (await session.execute(text(sql), params)).fetchall()]

    async def _speakers_matching(self, person: str) -> list[str]:
        """The account's recorded speaker names that contain every word of `person`."""
        wanted = set(_words(person))
        params: dict[str, Any] = {"u_id": self.state["user_id"]}
        found: list[str] = []
        if wanted:
            likes = []
            for i, word in enumerate(sorted(wanted)):
                params[f"w{i}"] = f"%{_like(word)}%"
                likes.append(f"{_SPEAKER} ILIKE :w{i}")
            rows = await self._query(
                f"SELECT DISTINCT {_SPEAKER} FROM speaker_turns t WHERE t.user_id = :u_id AND {' AND '.join(likes)}",
                params,
            )
            found = [r[0] for r in rows if wanted <= set(_words(r[0]))]
        if not found:
            rows = await self._query(
                f"SELECT DISTINCT {_SPEAKER} FROM speaker_turns t WHERE t.user_id = :u_id ORDER BY 1 LIMIT {MAX_NAMES + 1}",
                {"u_id": self.state["user_id"]},
            )
            known = ", ".join(r[0] for r in rows[:MAX_NAMES]) or "none"
            more = " and others" if len(rows) > MAX_NAMES else ""
            raise ToolError(f"no recorded speaker matches {person!r}. Recorded speakers: {known}{more}")
        return found

    async def _scope(
        self, meetings: list[str] | None = None, date_from: str | None = None, date_to: str | None = None
    ) -> tuple[str, dict[str, Any]]:
        """The WHERE condition on `meetings m` for one call, and its parameters."""
        where = ["m.user_id = :u_id", "m.status = 'PROCESSED'"]
        params: dict[str, Any] = {"u_id": self.state["user_id"]}
        for key, column in (("project_id", "m.project_id"), ("meeting_id", "m.id")):
            if self.state.get(key):
                where.append(f"{column} = :{key}")
                params[key] = self.state[key]
        if meetings:
            params["m_ids"] = [str(m) for m in meetings]
            rows = await self._query(
                f"SELECT m.id FROM meetings m WHERE {' AND '.join(where)} AND m.id = ANY(:m_ids)", params
            )
            unknown = sorted(set(params["m_ids"]) - {r[0] for r in rows})
            if unknown:
                raise ToolError(f"unknown meeting id(s) {unknown}; take ids from list_records")
            where.append("m.id = ANY(:m_ids)")
        if date_from or date_to:
            await self._add_dates(where, params, date_from, date_to)
        return " AND ".join(where), params

    async def _add_dates(
        self, where: list[str], params: dict[str, Any], date_from: str | None, date_to: str | None
    ) -> None:
        held: list[date] = []
        if any(str(v).count("-") == 1 for v in (date_from, date_to) if v):  # 'MM-DD': the year comes from the meetings
            rows = await self._query(
                f"SELECT DISTINCT CAST({_HELD} AS date) FROM meetings m WHERE {' AND '.join(where)}", params
            )
            held = [r[0] for r in rows if r[0]]
        start, end = resolve_day(date_from, held), resolve_day(date_to, held)
        if not start and not end:
            raise ToolError("dates must be YYYY-MM-DD")
        if start and end and start > end:
            start, end = end, start
        for name, day, op in (("d_from", start, ">="), ("d_to", end, "<=")):
            if day:
                where.append(f"CAST({_HELD} AS date) {op} :{name}")
                params[name] = day

    async def _totals(self, where: str, params: dict[str, Any]) -> tuple[int, float, int]:
        """Meetings in scope, their minutes, and how many of them have no transcript."""
        rows = await self._query(
            "SELECT count(*), COALESCE(sum(m.duration), 0), "
            f"count(*) FILTER (WHERE NOT EXISTS (SELECT 1 {_TURNS_OF_M})) FROM meetings m WHERE {where}",
            params,
        )
        return (int(rows[0][0]), float(rows[0][1]), int(rows[0][2])) if rows else (0, 0.0, 0)

    def _project_name(self, project_id: str | None) -> str:
        for p in self.state.get("available_projects") or []:
            if project_id and p["id"].split(":", 1)[-1] == project_id.split(":", 1)[-1]:
                return p["name"]
        return project_id or "Unassigned"

    @staticmethod
    def _missing_note(total: int, missing: int) -> str:
        return f"\nNote: {missing} of {total} meetings in scope have no transcript." if missing else ""

    # ------------------------------------------------------------------ tools

    async def search_transcripts(self, question: str, person: str | None = None, meetings: list[str] | None = None) -> str:
        person = person or self.state.get("speaker")
        speakers = await self._speakers_matching(person) if person else []
        where, params = await self._scope(meetings)
        query: ChatState = {
            "query": str(question).strip(),
            "user_id": self.state["user_id"],
            "project_id": self.state.get("project_id"),
            "meeting_id": self.state.get("meeting_id"),
            "meeting_ids": params.get("m_ids"),
            "speakers": speakers,
        }
        embedded = await embed_query_node(query)
        if embedded.get("embedding_failed"):
            raise SearchUnavailableError("the question could not be embedded")
        found = (await vector_retrieval_node(query | embedded))["retrieved_chunks"]
        total, _, missing = await self._totals(where, params)
        if not found:
            return "No excerpts found." + self._missing_note(total, missing)

        held = await self._query(
            "SELECT m.id, m.date FROM meetings m WHERE m.user_id = :u_id AND m.id = ANY(:ids)",
            {"u_id": self.state["user_id"], "ids": sorted({c["meeting_id"] for c in found})},
        )
        dates = {r[0]: format_meeting_date(r[1]) for r in held}
        numbers = {c["turn_id"]: i for i, c in enumerate(self.chunks, 1)}
        lines = []
        for chunk in found:
            if chunk["turn_id"] not in numbers:
                self.chunks.append(chunk)
                numbers[chunk["turn_id"]] = len(self.chunks)
            self.seen[chunk["meeting_id"]] = {"id": chunk["meeting_id"], "title": chunk["meeting_title"]}
            attribution = ""
            if speakers:  # being talked about is not the same as saying it
                attribution = " [SPOKE]" if chunk["speaker"] in speakers else f" [NOT said by {', '.join(speakers)}]"
            lines.append(
                f"[{numbers[chunk['turn_id']]}] Meeting: {chunk['meeting_title']} | "
                f"Held on: {dates.get(chunk['meeting_id']) or 'not recorded'} | "
                f"Topic: {chunk.get('topic_context')} | "
                f"Speaker: {chunk['speaker']} ({chunk['timestamp']}){attribution}\nQuote: \"{chunk['text']}\""
            )
        warning = ""
        if speakers and not any(c["speaker"] in speakers for c in found):
            warning = f"Note: nothing said by {', '.join(speakers)} was found; these excerpts are by other people.\n"
        return warning + "\n---\n".join(lines) + self._missing_note(total, missing)

    async def list_records(
        self,
        type: str,
        person: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        title: str | None = None,
        sort: str = "newest",
    ) -> str:
        if type not in ("meetings", "projects"):
            raise ToolError("type must be 'meetings' or 'projects'")
        if sort not in ("newest", "oldest", "longest"):
            raise ToolError("sort must be 'newest', 'oldest' or 'longest'")
        if type == "projects" and title:
            raise ToolError("title applies to meetings only")
        where, params = await self._scope(date_from=date_from, date_to=date_to)
        note = self._missing_note(*(await self._totals(where, params))[::2]) if person else ""
        if person:
            params["names"] = await self._speakers_matching(person)
            where += f" AND EXISTS (SELECT 1 {_TURNS_OF_M} AND {_SPEAKER} = ANY(:names))"

        if type == "projects":
            counts: dict[str, int] = defaultdict(int)
            rows = await self._query(
                f"SELECT m.project_id, count(*) FROM meetings m WHERE {where} GROUP BY 1", params
            )
            for project_id, count in rows:
                counts[self._project_name(_unscope_proj(project_id))] += count
            projects = self.state.get("available_projects") or []
            lines = [f"- {p['name']} | status: {p.get('status')} | meetings: {counts.pop(p['name'], 0)}" for p in projects]
            lines += [f"- {name} | meetings: {n}" for name, n in counts.items()]
            return f"{len(projects)} project(s):\n" + "\n".join(lines) + note

        if title:
            where += f" AND {_TITLE} ILIKE :title"
            params["title"] = f"%{_like(title)}%"
        order = {
            "newest": f"{_HELD} DESC NULLS LAST",
            "oldest": f"{_HELD} ASC NULLS LAST",
            "longest": "m.duration DESC NULLS LAST",
        }[sort]
        rows = await self._query(
            f"SELECT m.id, {_TITLE}, m.project_id, m.date, m.duration, EXISTS (SELECT 1 {_TURNS_OF_M}), "
            f"count(*) OVER () FROM meetings m WHERE {where} ORDER BY {order}, m.id LIMIT {MAX_ROWS}",
            params,
        )
        lines = []
        for meeting_id, name, project_id, held_on, minutes, has_turns, _ in rows:
            self.seen[meeting_id] = {"id": meeting_id, "title": name}
            lines.append(
                f"- {name} | id: {meeting_id} | held on: {format_meeting_date(held_on) or 'not recorded'} | "
                f"project: {self._project_name(_unscope_proj(project_id))} | "
                f"length: {f'{minutes:.0f} minutes' if minutes else 'not recorded'} | "
                f"transcript: {'yes' if has_turns else 'no'}"
            )
        total = rows[0][6] if rows else 0
        shown = f", first {MAX_ROWS} shown" if total > MAX_ROWS else ""
        return f"{total} meeting(s){shown}:\n" + "\n".join(lines) + note

    async def get_stats(
        self,
        metric: str,
        group_by: str = "person",
        word: str | None = None,
        person: str | None = None,
        meetings: list[str] | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
    ) -> str:
        if metric not in ("speakers", "mentions", "meetings"):
            raise ToolError("metric must be 'speakers', 'mentions' or 'meetings'")
        if group_by not in ("person", "meeting", "month", "project"):
            raise ToolError("group_by must be 'person', 'meeting', 'month' or 'project'")
        if (metric == "mentions") != bool(word):
            raise ToolError("word is required for metric 'mentions' and not allowed otherwise")
        where, params = await self._scope(meetings, date_from, date_to)
        names = await self._speakers_matching(person) if person else []
        total, minutes, missing = await self._totals(where, params)
        note = self._missing_note(total, missing)
        if metric == "meetings" and group_by != "person" and not person:
            return await self._meeting_counts(group_by, where, params, total, minutes)
        return await self._turn_counts(metric, group_by, word, names, where, params, total) + note

    async def _meeting_counts(
        self, group_by: str, where: str, params: dict[str, Any], total: int, minutes: float
    ) -> str:
        key = {"month": _MONTH, "project": "m.project_id", "meeting": "m.id"}[group_by]
        extra = f", {_TITLE}, m.date" if group_by == "meeting" else ""
        order = f"{_TITLE}, m.id LIMIT {MAX_ROWS}" if group_by == "meeting" else "1"
        rows = await self._query(
            f"SELECT {key}, count(*), COALESCE(sum(m.duration), 0){extra} FROM meetings m WHERE {where} "
            f"GROUP BY {key}{extra} ORDER BY {order}",
            params,
        )
        sums: dict[str, list[float]] = defaultdict(lambda: [0, 0.0])
        for row in rows:
            label = self._label(group_by, row[0], *row[3:])
            sums[label][0] += row[1]
            sums[label][1] += float(row[2])
        lines = [f"- {k}: {n:.0f} meeting(s), {mins:.0f} minutes" for k, (n, mins) in sorted(sums.items())]
        return f"{total} meeting(s), {minutes:.0f} minutes in total.\n" + "\n".join(lines[:MAX_ROWS])

    def _label(self, group_by: str, key: str, title: str = "", held_on: str | None = None) -> str:
        if group_by == "project":
            return self._project_name(_unscope_proj(key))
        if group_by == "meeting":
            day = (format_meeting_date(held_on) or "no date")[:10]
            return f"{title} ({day})"
        return key

    async def _turn_counts(
        self, metric: str, group_by: str, word: str | None, names: list[str],
        where: str, params: dict[str, Any], total: int,
    ) -> str:
        """Speaking time, mentions or meetings spoken in, added up by the database from the stored turns."""
        by_person = group_by == "person"
        keys = [_SPEAKER] if by_person else [{"month": _MONTH, "project": "m.project_id", "meeting": "m.id"}[group_by]]
        if group_by == "meeting":
            keys += [_TITLE, "m.date"]
        if not by_person:
            keys.append(_SPEAKER)
        mentions, lateral = "0", ""
        if word:
            params = params | {"pattern": rf"(?<!\w){re.escape(word)}(?!\w)"}
            lateral = "CROSS JOIN LATERAL (SELECT count(*) AS n FROM regexp_matches(t.text, :pattern, 'gi')) w "
            mentions = "sum(w.n)"
        if names:
            params = params | {"names": names}
            where += f" AND {_SPEAKER} = ANY(:names)"
        group = ", ".join(str(i) for i in range(1, len(keys) + 1))
        order = {"speakers": "seconds", "mentions": "mentions", "meetings": "meetings"}[metric]
        rows = await self._query(
            f"SELECT {', '.join(keys)}, count(*) AS turns, "
            f"sum(greatest(t.end_time - t.start_time, 0)) AS seconds, {mentions} AS mentions, "
            f"count(DISTINCT t.meeting_id) AS meetings, count(*) OVER () AS total_rows, "
            f"sum({mentions}) OVER () AS total_mentions "
            f"FROM speaker_turns t JOIN meetings m ON m.id = t.meeting_id {lateral}"
            f"WHERE t.user_id = :u_id AND {where} GROUP BY {group} "
            f"{'HAVING sum(w.n) > 0 ' if word else ''}ORDER BY {order} DESC, {group} LIMIT {MAX_ROWS}",
            params,
        )
        lines = []
        for row in rows:
            *key, turns, seconds, said, spoken_in, _, _ = row
            name = key[0] if by_person else f"{self._label(group_by, *key[:-1])} | {key[-1]}"
            if metric == "mentions":
                lines.append(f"- {name}: said {said} time(s)")
            elif metric == "meetings":
                lines.append(f"- {name}: spoke in {spoken_in} meeting(s)")
            else:
                lines.append(f"- {name}: {float(seconds or 0) / 60:.1f} minutes, {turns} turns, {spoken_in} meeting(s)")
        header = f"Counted over {total} meeting(s)"
        if metric == "mentions":
            header += f"; {word!r} was said {int(rows[0][-1]) if rows else 0} time(s) in total"
        if rows and rows[0][-2] > MAX_ROWS:
            header += f"; top {MAX_ROWS} of {rows[0][-2]} rows shown"
        return header + ":\n" + ("\n".join(lines) or "(nothing found)")
