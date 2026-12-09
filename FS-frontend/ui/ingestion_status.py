"""Ingest page, Ingestion status: counts, filters and a read-only table of every meeting (plan 14.4).

Retry and Delete live on the Meetings page (Failed view, ui/meeting_actions.py)."""

from __future__ import annotations

from collections import Counter
from typing import Any

import pandas as pd
import streamlit as st
from ui.components import GROUP_TONE, TONE_COLOR, empty_state, section_title, stat_tiles
from ui.nav import go
from ui.state import load_meetings, refresh_data
from utils.formatting import format_meeting_date

STATUS_LABELS = {
    "processed": "Processed", "processing": "Processing", "queued": "Queued",
    "retrying": "Retrying", "needs_attention": "Needs attention",
}
RETRYABLE = {"retrying", "retries_stopped", "skipped"}
TILES = ["processed", "queued", "processing", "retrying", "needs_attention"]
SOURCES = {"link": "Link", "fireflies_sync": "Fireflies", "kept": "Kept"}


def group_of(meeting: dict[str, Any]) -> str:
    """Tile/filter group: failed meetings with retries open are 'retrying', other failed 'needs_attention'."""
    s = meeting.get("ingestion_status") or ""
    if s == "retrying":
        return "retrying"
    return "needs_attention" if s in RETRYABLE else s


def status_text(meeting: dict[str, Any]) -> str:
    s = meeting.get("ingestion_status")
    if s in RETRYABLE and meeting.get("status_label"):
        return meeting["status_label"]
    if s == "retrying":
        return f"Failed, retrying until {format_meeting_date(meeting.get('retry_until'))}"
    if s == "retries_stopped":
        return "Failed, retries stopped"
    if s == "skipped":
        return "Skipped, not available in Fireflies"
    return STATUS_LABELS.get(s or "", str(s or "—"))


def reason_text(meeting: dict[str, Any]) -> str:
    """Stored reason for failed or skipped meetings (also while queued/processing for a retry)."""
    if meeting.get("status") == "FAILED":
        return (meeting.get("summary") or "").strip()
    return ""


def next_step_text(meeting: dict[str, Any]) -> str:
    if meeting.get("status") == "FAILED":
        return (meeting.get("next_step") or "").strip()
    return ""


def count_by_status(meetings: list[dict[str, Any]]) -> Counter:
    return Counter(group_of(m) for m in meetings)


def filter_rows(meetings: list[dict[str, Any]], status: str, source: str) -> list[dict[str, Any]]:
    """Filters by status label ('All' or a STATUS_LABELS value) and source label ('All', 'Link', 'Fireflies', 'Kept'),
    newest update first."""
    rows = [
        m for m in meetings
        if (status == "All" or STATUS_LABELS.get(group_of(m)) == status)
        and (source == "All" or SOURCES.get(m.get("source") or "link", "Link") == source)
    ]
    return sorted(rows, key=lambda m: m.get("updated_at") or "", reverse=True)


def table_rows(meetings: list[dict[str, Any]]) -> list[dict[str, str]]:
    return [
        {
            "Title": m.get("title") or m.get("id", ""),
            "Source": SOURCES.get(m.get("source") or "link", "Link"),
            "Project": m.get("project_id") or "—",
            "Status": status_text(m),
            "Reason": reason_text(m),
            "Next step": next_step_text(m),
            "Last updated": format_meeting_date(m.get("updated_at")),
        }
        for m in meetings
    ]


def status_styler(df: pd.DataFrame, groups: list[str]):
    """Colours each row's Status cell by its ingestion group (same tones as the tiles)."""
    colors = [TONE_COLOR[GROUP_TONE.get(g, "neutral")] for g in groups]
    return df.style.apply(lambda col: [f"color: {c}; font-weight: 600" for c in colors], subset=["Status"])


def _body() -> None:
    meetings = load_meetings()
    counts = count_by_status(meetings)
    head = st.container(horizontal=True, vertical_alignment="center", key="ing_status_head")
    with head:
        section_title("Ingestion status", "Every meeting in your account and where it is in processing.")
    if head.button("Refresh", icon=":material/refresh:", key="ing_refresh"):
        refresh_data()
        st.rerun()
    stat_tiles([(STATUS_LABELS[k], counts.get(k, 0), GROUP_TONE[k] if counts.get(k) else None, "") for k in TILES])

    failed = counts.get("retrying", 0) + counts.get("needs_attention", 0)
    if failed:
        note = st.container(horizontal=True, vertical_alignment="center", key="ing_failed_note")
        note.markdown(
            f'<div class="ing-note">{failed} failed. Retry or delete failed meetings on the Meetings page, '
            "in the Failed view.</div>", unsafe_allow_html=True,
        )
        if note.button("Open Failed view", icon=":material/arrow_forward:", key="ing_open_failed", type="tertiary"):
            st.session_state.meetings_view = "failed"
            go("meetings")

    f1, f2, _ = st.columns([1, 1, 2])
    status = f1.selectbox("Status", ["All", *STATUS_LABELS.values()], key="ing_status")
    source = f2.selectbox("Source", ["All", *SOURCES.values()], key="ing_source")
    rows = filter_rows(meetings, status, source)
    if not rows:
        empty_state("Nothing to show", "No meetings match these filters." if meetings else "Add a meeting above to get started.")
        return
    st.dataframe(
        status_styler(pd.DataFrame(table_rows(rows)), [group_of(m) for m in rows]), hide_index=True, width="stretch",
        column_config={
            "Title": st.column_config.TextColumn("Meeting", width="medium"),
            "Reason": st.column_config.TextColumn("Reason", width="large"),
            "Next step": st.column_config.TextColumn("Next step", width="medium"),
        },
    )


_body_live = st.fragment(run_every=5)(_body)


def render_ingestion_status(sync_running: bool = False) -> None:
    """Refreshes every 5 s while a sync runs or any meeting is queued or processing (plan 14.4)."""
    busy = sync_running or any(group_of(m) in ("queued", "processing") for m in load_meetings())
    with st.container(key="card_status"):
        (_body_live if busy else _body)()
