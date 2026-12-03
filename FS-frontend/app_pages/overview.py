"""Overview page: attention banner, quick-ask box, count tiles, meetings by project and recent meetings (plan 14.5)."""

from __future__ import annotations

import pandas as pd
import streamlit as st
from ui.components import empty_state, page_header, section_title, stat_tiles
from ui.ingestion_status import count_by_status
from ui.nav import go
from ui.state import known_projects, load_meetings
from utils.formatting import md_escape, short_date

RECENT = 8


def _attention_banner(count: int) -> None:
    with st.container(key="banner_attention"):
        text, action = st.columns([5, 1], vertical_alignment="center")
        noun = "meeting needs" if count == 1 else "meetings need"
        text.markdown(f"**{count} failed {noun} your action.** They are not retried automatically.")
        if action.button("Review", icon=":material/arrow_forward:", key="ov_review", width="stretch"):
            st.session_state.meetings_view = "failed"
            go("meetings")


def _recent(meetings: list[dict]) -> None:
    section_title("Recent meetings", "Open one to read its summary and transcript.")
    newest = sorted(meetings, key=lambda m: m.get("date") or str(m.get("created_at") or ""), reverse=True)
    with st.container(key="recent_rows"):
        for m in newest[:RECENT]:
            meta = f"{short_date(m.get('date'))} · {m.get('project_id') or 'No project'} · {int(m.get('total_turns') or 0)} turns"
            label = f"**{md_escape(m.get('title') or m['id'])}**  \n:gray[{md_escape(meta)}]"
            if st.button(label, key=f"open_{m['id']}", width="stretch"):
                st.session_state.open_meeting_id = m["id"]
                go("meetings")
    if len(meetings) > RECENT and st.button("All meetings", icon=":material/arrow_forward:", type="tertiary"):
        go("meetings")


def render() -> None:
    all_meetings = load_meetings()
    meetings = [m for m in all_meetings if m.get("status") == "PROCESSED"]
    projects = known_projects(meetings)
    counts = count_by_status(all_meetings)
    page_header("Overview", "Your meeting knowledge base at a glance.")
    if counts.get("needs_attention"):
        _attention_banner(counts["needs_attention"])

    with st.form("quick_ask", border=False):
        c1, c2 = st.columns([6, 1], vertical_alignment="bottom")
        q = c1.text_input("Ask", placeholder="Ask anything across all your meetings…", label_visibility="collapsed",
                          icon=":material/auto_awesome:")
        ask_submitted = c2.form_submit_button("Ask", type="primary", width="stretch", icon=":material/arrow_upward:")
    if ask_submitted and q.strip():
        st.session_state.pending_query = q.strip()
        go("assistant")

    total_turns = sum(int(m.get("total_turns") or 0) for m in meetings)
    in_progress = counts.get("queued", 0) + counts.get("processing", 0)
    stat_tiles([
        ("Meetings", len(meetings), None, "ready to query"),
        ("Projects", len(projects), None, ""),
        ("Speaker turns", f"{total_turns:,}", None, f"{total_turns // len(meetings):,} per meeting" if meetings else ""),
        ("In progress", in_progress, "accent" if in_progress else None, "queued or processing"),
    ])

    if not meetings:
        empty_state("No meetings yet", "Connect Fireflies or paste a meeting link on the Ingest page.")
        if st.button("Go to Ingest", icon=":material/cloud_upload:", type="primary"):
            go("ingest")
        return

    left, right = st.columns([2, 3], gap="medium")
    with left, st.container(key="card_projects"):
        section_title("Meetings by project")
        df = pd.DataFrame(meetings)
        df["project_id"] = df.get("project_id", pd.Series(dtype=str)).fillna("No project").replace("", "No project")
        counts_df = df.groupby("project_id").size().rename("Meetings").reset_index().rename(columns={"project_id": "Project"})
        st.bar_chart(counts_df, x="Project", y="Meetings", horizontal=True, height=280)
    with right, st.container(key="card_recent"):
        _recent(meetings)
