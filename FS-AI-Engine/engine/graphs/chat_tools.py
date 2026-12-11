"""
FS-AI-Engine/graphs/chat_tools.py
=================================
The three tools of the chat agent: search_transcripts, list_records and get_stats (described to the model
in prompts.AGENT_TOOLS). The account and the user's meeting/project selection are applied here from the
request state; no tool input can change them.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from typing import Any

from sqlalchemy import text

from ..core.database import AsyncSessionLocal
from .chat_query import ChatState
from .chat_records import meetings_in_date_range
from .chat_retrieval import embed_query_node, vector_retrieval_node

MAX_ROWS = 100


class ToolError(ValueError):
    """A tool input that cannot be used; the message is sent back to the model."""


class SearchUnavailableError(RuntimeError):
    """The question could not be embedded, so transcripts cannot be searched."""


def _words(value: str) -> list[str]:
    return re.findall(r"\w+", value.lower())


class Toolbox:
    """Runs the tool calls of one question and keeps the excerpts they returned, numbered once for all calls."""

    def __init__(self, state: ChatState) -> None:
        self.state = state
        self.chunks: list[dict[str, Any]] = []
        meetings = state.get("available_meetings") or []  # already limited to the account and the picked project
        picked = state.get("meeting_id")
        self.meetings = [m for m in meetings if m["id"] == picked] if picked else meetings
        self.by_id = {m["id"]: m for m in self.meetings}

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

    def _speakers_matching(self, person: str) -> list[str]:
        """Recorded speaker names that contain every word of `person`."""
        wanted = set(_words(person))
        known = self.state.get("available_speakers") or []
        found = [s for s in known if wanted and wanted <= set(_words(s))]
        if not found:
            raise ToolError(f"no recorded speaker matches {person!r}. Recorded speakers: {', '.join(known) or 'none'}")
        return found

    def _meetings(
        self, meetings: list[str] | None = None, date_from: str | None = None, date_to: str | None = None
    ) -> list[dict[str, Any]]:
        selected = self.meetings
        if meetings:
            unknown = [m for m in meetings if m not in self.by_id]
            if unknown:
                raise ToolError(f"unknown meeting id(s) {unknown}; take ids from list_records")
            selected = [self.by_id[m] for m in meetings]
        if date_from or date_to:
            selected, label = meetings_in_date_range(selected, date_from, date_to)
            if label is None:
                raise ToolError("dates must be YYYY-MM-DD")
        return selected

    async def _turn_rows(self, meetings: list[dict[str, Any]], word: str | None = None) -> list[tuple]:
        """(meeting_id, speaker, turns, seconds, mentions) over every stored turn of the given meetings."""
        if not meetings or AsyncSessionLocal is None:
            return []
        mentions = "sum((SELECT count(*) FROM regexp_matches(t.text, :pattern, 'gi')))" if word else "0"
        params: dict[str, Any] = {"u_id": self.state["user_id"], "m_ids": [m["id"] for m in meetings]}
        if word:
            params["pattern"] = rf"(?<!\w){re.escape(word)}(?!\w)"
        async with AsyncSessionLocal() as session:
            rows = await session.execute(text(
                "SELECT t.meeting_id, COALESCE(t.metadata->>'speaker', t.speaker_name, 'Unknown'), count(*), "
                f"sum(greatest(t.end_time - t.start_time, 0)), {mentions} FROM speaker_turns t "
                "WHERE t.user_id = :u_id AND t.meeting_id = ANY(:m_ids) GROUP BY 1, 2"
            ), params)
            return [tuple(r) for r in rows.fetchall()]

    def _project_name(self, project_id: str | None) -> str:
        for p in self.state.get("available_projects") or []:
            if project_id and p["id"].split(":", 1)[-1] == project_id.split(":", 1)[-1]:
                return p["name"]
        return project_id or "Unassigned"

    def _meeting_line(self, m: dict[str, Any]) -> str:
        length = f"{m['minutes']:.0f} minutes" if m.get("minutes") else "not recorded"
        transcript = "no" if m.get("turns") == 0 else "yes"
        return (
            f"- {m['title']} | id: {m['id']} | held on: {m.get('date') or 'not recorded'} | "
            f"project: {self._project_name(m.get('project_id'))} | length: {length} | transcript: {transcript}"
        )

    @staticmethod
    def _missing_note(meetings: list[dict[str, Any]]) -> str:
        missing = sum(1 for m in meetings if m.get("turns") == 0)
        return f"\nNote: {missing} of {len(meetings)} meetings in scope have no transcript." if missing else ""

    # ------------------------------------------------------------------ tools

    async def search_transcripts(self, question: str, person: str | None = None, meetings: list[str] | None = None) -> str:
        person = person or self.state.get("speaker")
        speakers = self._speakers_matching(person) if person else []
        scope = self._meetings(meetings)
        query: ChatState = {
            "query": str(question).strip(),
            "user_id": self.state["user_id"],
            "project_id": self.state.get("project_id"),
            "meeting_id": self.state.get("meeting_id"),
            "meeting_ids": [m["id"] for m in scope] if meetings else None,
            "speakers": speakers,
        }
        embedded = await embed_query_node(query)
        if embedded.get("embedding_failed"):
            raise SearchUnavailableError("the question could not be embedded")
        found = (await vector_retrieval_node(query | embedded))["retrieved_chunks"]
        if not found:
            return "No excerpts found." + self._missing_note(scope)

        numbers = {c["turn_id"]: i for i, c in enumerate(self.chunks, 1)}
        lines = []
        for chunk in found:
            if chunk["turn_id"] not in numbers:
                self.chunks.append(chunk)
                numbers[chunk["turn_id"]] = len(self.chunks)
            held_on = self.by_id.get(chunk["meeting_id"], {}).get("date") or "not recorded"
            attribution = ""
            if speakers:  # being talked about is not the same as saying it
                attribution = " [SPOKE]" if chunk["speaker"] in speakers else f" [NOT said by {', '.join(speakers)}]"
            lines.append(
                f"[{numbers[chunk['turn_id']]}] Meeting: {chunk['meeting_title']} | Held on: {held_on} | "
                f"Topic: {chunk.get('topic_context')} | "
                f"Speaker: {chunk['speaker']} ({chunk['timestamp']}){attribution}\nQuote: \"{chunk['text']}\""
            )
        warning = ""
        if speakers and not any(c["speaker"] in speakers for c in found):
            warning = f"Note: nothing said by {', '.join(speakers)} was found; these excerpts are by other people.\n"
        return warning + "\n---\n".join(lines) + self._missing_note(scope)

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
        selected = self._meetings(date_from=date_from, date_to=date_to)
        in_scope = selected
        if person:
            speakers = set(self._speakers_matching(person))
            attended = {r[0] for r in await self._turn_rows(selected) if r[1] in speakers}
            selected = [m for m in selected if m["id"] in attended]

        if type == "projects":
            if title:
                raise ToolError("title applies to meetings only")
            counts: dict[str, int] = defaultdict(int)
            for m in selected:
                counts[self._project_name(m.get("project_id"))] += 1
            projects = self.state.get("available_projects") or []
            lines = [f"- {p['name']} | status: {p.get('status')} | meetings: {counts.pop(p['name'], 0)}" for p in projects]
            lines += [f"- {name} | meetings: {n}" for name, n in counts.items()]
            return f"{len(projects)} project(s):\n" + "\n".join(lines) + (self._missing_note(in_scope) if person else "")

        if title:
            selected = [m for m in selected if title.lower() in m["title"].lower()]
        if sort == "longest":
            selected = sorted(selected, key=lambda m: m.get("minutes") or 0, reverse=True)
        else:
            selected = sorted(selected, key=lambda m: str(m.get("date") or ""), reverse=sort == "newest")
        shown = f", first {MAX_ROWS} shown" if len(selected) > MAX_ROWS else ""
        lines = "\n".join(self._meeting_line(m) for m in selected[:MAX_ROWS])
        return f"{len(selected)} meeting(s){shown}:\n{lines}" + (self._missing_note(in_scope) if person else "")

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
        scope = self._meetings(meetings, date_from, date_to)
        speakers = set(self._speakers_matching(person)) if person else set()

        def group(meeting: dict[str, Any]) -> str:
            if group_by == "month":
                return str(meeting.get("date") or "no date")[:7]
            if group_by == "project":
                return self._project_name(meeting.get("project_id"))
            return f"{meeting['title']} ({str(meeting.get('date') or 'no date')[:10]})"

        if metric == "meetings" and group_by != "person" and not person:
            totals: dict[str, list[float]] = defaultdict(lambda: [0, 0.0])
            for m in scope:
                totals[group(m)][0] += 1
                totals[group(m)][1] += m.get("minutes") or 0
            lines = [f"- {k}: {n:.0f} meeting(s), {mins:.0f} minutes" for k, (n, mins) in sorted(totals.items())]
            total_minutes = sum(m.get("minutes") or 0 for m in scope)
            return (
                f"{len(scope)} meeting(s), {total_minutes:.0f} minutes in total.\n" + "\n".join(lines[:MAX_ROWS])
            )

        # everything else is counted from the stored turns
        sums: dict[tuple[str, str], list[Any]] = defaultdict(lambda: [0, 0.0, 0, set()])
        by_id = {m["id"]: m for m in scope}
        for meeting_id, speaker, turns, seconds, mentions in await self._turn_rows(scope, word):
            if speakers and speaker not in speakers:
                continue
            key = (speaker, "") if group_by == "person" else (group(by_id[meeting_id]), speaker)
            total = sums[key]
            total[0] += turns
            total[1] += float(seconds or 0)
            total[2] += int(mentions or 0)
            total[3].add(meeting_id)

        column = {"speakers": 1, "mentions": 2}.get(metric)
        ordered = sorted(
            ((k, v) for k, v in sums.items() if metric != "mentions" or v[2]),
            key=lambda kv: kv[1][column] if column is not None else len(kv[1][3]),
            reverse=True,
        )
        lines = []
        for (first, second), (turns, seconds, mentions, ids) in ordered[:MAX_ROWS]:
            name = f"{first} | {second}" if second else first
            if metric == "mentions":
                lines.append(f"- {name}: said {mentions} time(s)")
            elif metric == "meetings":
                lines.append(f"- {name}: spoke in {len(ids)} meeting(s)")
            else:
                lines.append(f"- {name}: {seconds / 60:.1f} minutes, {turns} turns, {len(ids)} meeting(s)")
        header = f"Counted over {len(scope)} meeting(s)"
        if metric == "mentions":
            header += f"; {word!r} was said {sum(v[2] for v in sums.values())} time(s) in total"
        if len(ordered) > MAX_ROWS:
            header += f"; top {MAX_ROWS} of {len(ordered)} rows shown"
        return header + ":\n" + ("\n".join(lines) or "(nothing found)") + self._missing_note(scope)
