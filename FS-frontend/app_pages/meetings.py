"""Meetings page: Library (list on the left, meeting detail on the right) and Failed (retry or delete) (plan 14.3)."""

from __future__ import annotations

import pandas as pd
import streamlit as st
from services.meetings_api import delete_meeting, keep_meeting, set_meeting_project
from ui.components import empty_state, no_images, page_header, pill_html, stat_tiles, turn_card
from ui.meeting_actions import failed_meetings, render_failed
from ui.nav import go
from ui.scope import set_scope
from ui.state import known_projects, load_meeting, load_meetings, refresh_data
from utils.formatting import (
    esc,
    format_meeting_date,
    format_timestamp,
    md_escape,
    short_date,
    speaker_talk_time,
    transcript_to_markdown,
)

PAGE_SIZE = 50
SOURCE_TEXT = {"link": "From Link", "fireflies_sync": "From Fireflies", "kept": "Kept from Fireflies"}
KEEP_HELP = "Keeps this meeting permanently: it stays after you disconnect Fireflies and is no longer synced."
TRANSCRIPT_HEIGHT = 560  # px; the transcript tab scrolls inside a box of this height
LIST_LIMIT = 200  # rows in the library list; search narrows the rest
VIEW_KEY = "meetings_view"  # "library" or "failed"; other pages set it to open a view
PICK_KEY = "meeting_pick"
NO_PROJECT = "No project"
NEW_PROJECT = "Add new project…"
DELETE_KEY = "meeting_del_n"  # counter only: bumping it gives the password widget a fresh, empty key
DELETE_TEXT = (
    "This permanently deletes the meeting, its transcript and its topics from your library. It cannot be undone. "
    "A meeting synced from Fireflies is not added again by later syncs. To add it back, paste its link on the Ingest "
    "page, or turn on Bring back deleted meetings there before Sync now."
)


def delete_error(res: dict) -> str:
    return "Incorrect password." if res.get("status_code") == 403 else res.get("error") or "Could not delete the meeting."


@st.dialog("Delete meeting")
def _delete_dialog(meeting_id: str) -> None:
    st.write(DELETE_TEXT)
    n = st.session_state.setdefault(DELETE_KEY, 0)
    password = st.text_input("Your platform password", type="password", key=f"meeting_del_pw_{n}")
    cancel_col, ok_col = st.columns(2)
    if cancel_col.button("Cancel", key="meeting_del_cancel", width="stretch"):
        st.session_state.pop(f"meeting_del_pw_{n}", None)
        st.session_state[DELETE_KEY] = n + 1
        st.rerun()
    if ok_col.button("Delete", type="primary", key="meeting_del_ok", width="stretch"):
        if not password:
            st.error("Enter your platform password.")
            return
        res = delete_meeting(meeting_id, password)
        st.session_state.pop(f"meeting_del_pw_{n}", None)
        st.session_state[DELETE_KEY] = n + 1
        if res.get("success"):
            refresh_data()
            st.session_state.pop(PICK_KEY, None)
            st.session_state.meeting_deleted_toast = True
            st.rerun()
        st.error(delete_error(res))


def filter_by_project(meetings: list[dict], project: str) -> list[dict]:
    if project == "All projects":
        return meetings
    if project == NO_PROJECT:
        return [m for m in meetings if not m.get("project_id")]
    return [m for m in meetings if m.get("project_id") == project]


def _project_editor(meeting_id: str, current: str | None, all_meetings: list[dict]) -> None:
    options = [*known_projects(all_meetings), NO_PROJECT, NEW_PROJECT]
    here = current or NO_PROJECT
    choice = st.selectbox("Move to project", options, index=options.index(here) if here in options else None,
                          key=f"proj_sel_{meeting_id}")
    new = st.text_input("New project name", key=f"proj_new_{meeting_id}").strip() if choice == NEW_PROJECT else ""
    if st.button("Save project", icon=":material/save:", key=f"proj_save_{meeting_id}", width="stretch"):
        name = new if choice == NEW_PROJECT else None if choice == NO_PROJECT else choice
        if choice == NEW_PROJECT and not name:
            st.warning("Enter a project name.", icon=":material/warning:")
            return
        res = set_meeting_project(meeting_id, name)
        if res.get("success"):
            refresh_data()
            st.rerun()
        st.error(res.get("error") or "Could not save the project.", icon=":material/error:")


def _detail_header(meeting_id: str, meeting: dict) -> None:
    project = meeting.get("project_id")
    source = SOURCE_TEXT.get(meeting.get("source") or "link", "From Link")
    meta = (
        f"<span>{esc(format_meeting_date(meeting.get('date')))}</span>"
        f"{pill_html(project, 'accent') if project else pill_html(NO_PROJECT)}<span>{source}</span>"
    )
    title_col, ask_col, menu_col = st.columns([3.4, 1.6, 1.6], vertical_alignment="center")
    title_col.markdown(
        f'<div class="detail-title">{esc(meeting.get("title") or meeting_id)}</div><div class="detail-meta">{meta}</div>',
        unsafe_allow_html=True,
    )
    if ask_col.button("Ask about it", icon=":material/chat:", type="primary", width="stretch"):
        set_scope(meeting_id=meeting_id)
        go("assistant")
    with menu_col.popover("Manage", icon=":material/tune:", width="stretch"):
        _project_editor(meeting_id, project, load_meetings())
        st.divider()
        if meeting.get("source") == "fireflies_sync":
            if st.button("Keep this meeting", icon=":material/bookmark:", key=f"keep_meeting_{meeting_id}",
                         width="stretch", help=KEEP_HELP):
                res = keep_meeting(meeting_id)
                if res.get("success"):
                    refresh_data()
                    st.session_state.meeting_kept_toast = True
                    st.rerun()
                st.error(res.get("error") or "Could not keep the meeting.", icon=":material/error:")
        if st.button("Delete meeting", icon=":material/delete:", key=f"danger_meeting_del_{meeting_id}", width="stretch"):
            _delete_dialog(meeting_id)


def _detail(meeting_id: str) -> None:
    with st.spinner("Loading transcript…"):
        meeting = load_meeting(meeting_id)
    if not meeting:
        st.error("Could not load this meeting. Is the backend reachable?", icon=":material/error:")
        return

    turns = meeting.get("turns", [])
    talk = speaker_talk_time(turns)
    duration = max((float(t.get("end_time") or 0) for t in turns), default=0.0)

    _detail_header(meeting_id, meeting)
    if meeting.get("purge_at"):
        st.warning(f"Will be deleted on {format_meeting_date(meeting['purge_at'])}.", icon=":material/delete:")
    day, _, clock = format_meeting_date(meeting.get("date")).partition(", ")
    stat_tiles([
        ("Held on", day, None, clock), ("Turns", len(turns), None, ""), ("Speakers", len(talk), None, ""),
        ("Duration", format_timestamp(duration), None, ""),
    ])

    summary = (meeting.get("summary") or "").strip()
    t_summary, t_turns, t_stats = st.tabs(
        [":material/summarize: Summary", ":material/forum: Transcript", ":material/bar_chart: Speakers"]
    )

    with t_summary:
        st.markdown(no_images(summary)) if summary else st.caption("No summary available for this meeting.")

    with t_turns:
        f1, f2 = st.columns([3, 2])
        query = f1.text_input("Search", placeholder="Search text or speaker…", icon=":material/search:", label_visibility="collapsed").strip()
        speakers = f2.multiselect("Speakers", list(talk), placeholder="All speakers", label_visibility="collapsed")
        q = query.lower()
        shown = [
            t for t in turns
            if (not speakers or (t.get("speaker_name") or "Unknown") in speakers)
            and (not q or q in (t.get("text") or "").lower() or q in (t.get("speaker_name") or "").lower())
        ]
        cap, dl = st.columns([3, 2], vertical_alignment="center")
        cap.caption(f"Showing {len(shown)} of {len(turns)} turns")
        dl.download_button("Download transcript", transcript_to_markdown(meeting, turns), file_name=f"{meeting_id}.md",
                           mime="text/markdown", icon=":material/download:", width="stretch")

        key = f"limit_{meeting_id}_{q}_{'|'.join(speakers)}"
        limit = st.session_state.get(key, PAGE_SIZE)
        # Fixed height: the turns scroll inside this box, so a long transcript never stretches the page.
        with st.container(height=TRANSCRIPT_HEIGHT, border=False, key="transcript_box"):
            for t in shown[:limit]:
                turn_card(t, query)
            if len(shown) > limit and st.button(
                f"Show more ({len(shown) - limit} remaining)", key=f"more_{key}", width="stretch"
            ):
                st.session_state[key] = limit + PAGE_SIZE
                st.rerun()

    with t_stats:
        if not talk:
            st.caption("No speaker data available.")
            return
        st.markdown("**Talk time (minutes)**")
        st.bar_chart(pd.DataFrame({"Speaker": list(talk), "Minutes": [round(v / 60, 2) for v in talk.values()]}),
                     x="Speaker", y="Minutes", horizontal=True)
        counts = pd.Series([t.get("speaker_name") or "Unknown" for t in turns]).value_counts()
        st.dataframe(counts.rename_axis("Speaker").reset_index(name="Turns"), hide_index=True, width="stretch",
                     column_config={"Turns": st.column_config.ProgressColumn("Turns", max_value=int(counts.max()), format="%d")})


def _pick(meeting_id: str) -> None:
    st.session_state[PICK_KEY] = meeting_id


def _row_label(m: dict) -> str:
    meta = f"{short_date(m.get('date'))} · {m.get('project_id') or NO_PROJECT} · {int(m.get('total_turns') or 0)} turns"
    return f"**{md_escape(m.get('title') or m['id'])}**  \n:gray[{md_escape(meta)}]"


def _library(meetings: list[dict]) -> None:
    if not meetings:
        empty_state("No meetings yet", "Connect Fireflies or paste a meeting link on the Ingest page.")
        if st.button("Go to Ingest", icon=":material/cloud_upload:", type="primary"):
            go("ingest")
        return
    by_id = {m["id"]: m for m in meetings}
    projects = sorted({m.get("project_id") for m in meetings if m.get("project_id")})

    # A meeting opened from another page (Overview) is selected, with the filters cleared so it is listed.
    arrived = st.session_state.pop("open_meeting_id", None)
    if arrived in by_id:
        st.session_state[PICK_KEY] = arrived
        st.session_state.meeting_project = "All projects"
        st.session_state.meeting_search = ""

    list_col, detail_col = st.columns([1, 2.4], gap="medium")
    with list_col:
        needle = st.text_input("Search", placeholder="Search by title…", icon=":material/search:",
                               label_visibility="collapsed", key="meeting_search").strip().lower()
        project = st.selectbox("Project", ["All projects", NO_PROJECT, *projects], key="meeting_project",
                               label_visibility="collapsed")
        shown = [m for m in filter_by_project(meetings, project) if needle in (m.get("title") or m["id"]).lower()]
        ids = [m["id"] for m in shown]
        if st.session_state.get(PICK_KEY) not in ids:
            st.session_state[PICK_KEY] = ids[0] if ids else None
        picked = st.session_state[PICK_KEY]
        more = f", first {LIST_LIMIT} listed" if len(shown) > LIST_LIMIT else ""
        st.caption(f"{len(shown)} meeting{'s' if len(shown) != 1 else ''}{more}")
        with st.container(height=640, border=False, key="meeting_list"):
            for m in shown[:LIST_LIMIT]:
                st.button(_row_label(m), key=f"pick_{m['id']}", width="stretch", on_click=_pick, args=(m["id"],),
                          type="primary" if m["id"] == picked else "secondary")
    with detail_col:
        if picked:
            with st.container(key="card_detail"):
                _detail(picked)
        else:
            empty_state("No meetings match", "Change the search or the project filter.")


def render() -> None:
    page_header("Meetings", "Browse your library, read transcripts, and manage your meetings.")
    if st.session_state.pop("meeting_deleted_toast", False):
        st.toast("Meeting deleted.", icon=":material/check:")
    if st.session_state.pop("meeting_kept_toast", False):
        st.toast("Meeting kept.", icon=":material/check:")
    all_meetings = load_meetings()
    meetings = [m for m in all_meetings if m.get("status") == "PROCESSED"]
    failed = failed_meetings(all_meetings)
    if st.session_state.get(VIEW_KEY) not in ("library", "failed"):
        st.session_state[VIEW_KEY] = "library"
    names = {"library": f"Library ({len(meetings)})", "failed": f"Failed ({len(failed)})"}
    view = st.segmented_control("View", list(names), format_func=names.get, key=VIEW_KEY, required=True,
                                label_visibility="collapsed")
    if view == "failed":
        render_failed(all_meetings)
    else:
        _library(meetings)
