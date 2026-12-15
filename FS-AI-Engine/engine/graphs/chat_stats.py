"""The get_stats tool: counts and rankings added up by the database. Part of Toolbox (chat_tools.py)."""

from __future__ import annotations

import re
from collections import defaultdict
from typing import Any

from .chat_records import _unscope_proj, format_meeting_date
from .chat_tool_common import _MONTH, _NOTHING_FOUND, _SPEAKER, _TITLE, MAX_ROWS, ToolError


class StatsTool:
    """Needs the host class's _scope, _query, _totals, _speakers_matching, _missing_note and _project_name."""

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
        if metric == "meetings" and group_by != "person" and not person:
            result = await self._meeting_counts(group_by, where, params, total, minutes)
        else:
            result = await self._turn_counts(metric, group_by, word, names, where, params, total)
        narrowed = bool(meetings or date_from or date_to) and not result.endswith(_NOTHING_FOUND)
        return result + await self._missing_note(total, missing, narrowed=narrowed)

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
        return header + ":\n" + ("\n".join(lines) or _NOTHING_FOUND)
