"""Ingest page: the Fireflies card and the Add a meeting card side by side, then Ingestion status (plan 14.2)."""

from __future__ import annotations

import streamlit as st
from services.api_client import api_client
from ui.components import page_header
from ui.fireflies_panel import render_fireflies_panel
from ui.ingestion_status import render_ingestion_status
from ui.state import known_projects, load_meetings, refresh_data, register_project

ADD_NEW = "Add new project…"
ICON_PLUS = (
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" '
    'stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
)
LINK_HELP = (
    "Supported: a Fireflies meeting link (https://app.fireflies.ai/view/Title::ID or /view/ID), "
    "or a direct .mp3, .mp4, .wav or .m4a URL."
)


def _add_meeting(projects: list[str]) -> None:
    st.markdown(
        f'<div class="ing-head"><span class="ing-icon">{ICON_PLUS}</span><div>'
        '<div class="section-title">Add a meeting</div>'
        '<div class="section-sub">Paste a Fireflies meeting link or a direct recording URL.</div></div></div>',
        unsafe_allow_html=True,
    )
    link = st.text_input(
        "Meeting link", placeholder="https://app.fireflies.ai/view/Meeting-Title::01KT43KCH4XRVKJT1E65YNT051",
        help=LINK_HELP,
    )
    title_col, project_col = st.columns(2)
    title = title_col.text_input("Title (optional)", placeholder="Taken from the link when blank")
    options = [*projects, ADD_NEW]
    default = st.session_state.get("ingest_project")
    choice = project_col.selectbox("Project", options, index=options.index(default) if default in options else 0)
    project_id = choice
    if choice == ADD_NEW:
        project_id = st.text_input("New project name", placeholder="e.g. proj-marketing-q4").strip()

    foot = st.container(horizontal=True, horizontal_alignment="right", key="add_foot")
    if not foot.button("Add meeting", type="primary", icon=":material/add:"):
        return
    if not link.strip():
        st.warning("Paste a meeting link.", icon=":material/link_off:")
        return
    if not project_id:
        st.warning("Enter a name for the new project.", icon=":material/folder_off:")
        return
    with st.spinner("Submitting…"):
        res = api_client.ingest_link(link.strip(), project_id=project_id, title=title or None)
    if not res.get("success"):
        st.error(res.get("error") or "Could not add the meeting.", icon=":material/error:")
        return
    register_project(project_id)
    st.session_state.ingest_project = project_id
    refresh_data()
    if res.get("data", {}).get("already_ingested"):
        st.info("This meeting is already in your library. It is only re-processed if its transcript has changed in "
                "Fireflies.", icon=":material/info:")
    else:
        st.toast(f"Queued for project {project_id}", icon=":material/check_circle:")
        st.success("Queued. It appears in Ingestion status below as Queued, then Processing, then Processed or Failed.",
                   icon=":material/check_circle:")


def render() -> None:
    page_header("Ingest", "Connect Fireflies, add meetings by link, and follow every ingestion.")
    fireflies_col, add_col = st.columns(2, gap="medium")
    with fireflies_col:
        sync_running = render_fireflies_panel()
    with add_col, st.container(key="card_add"):
        _add_meeting(known_projects(load_meetings()))
    render_ingestion_status(sync_running=sync_running)
