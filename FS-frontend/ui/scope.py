"""Retrieval scope (meeting / project / speaker) shared between pages."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import streamlit as st
from utils.formatting import chat_to_markdown, meeting_label


@dataclass
class Scope:
    meeting_id: str | None = None
    project_id: str | None = None
    speaker: str | None = None

    @property
    def active_count(self) -> int:
        return sum(1 for v in (self.meeting_id, self.project_id, self.speaker) if v)


def set_scope(meeting_id: str | None = None, project_id: str | None = None) -> None:
    """Pre-set the assistant scope from another page."""
    st.session_state.scope_meeting_id = meeting_id
    st.session_state.scope_project_id = project_id


def _clear_filters() -> None:
    st.session_state.scope_meeting_id = None
    st.session_state.scope_project_id = None
    st.session_state.scope_speaker = ""


def _sidebar_section(title: str, subtitle: str) -> None:
    st.markdown(
        f'<div class="side-title">{title}</div><div class="side-sub">{subtitle}</div>', unsafe_allow_html=True
    )


def render_scope_panel(meetings: list[dict[str, Any]], projects: list[str]) -> Scope:
    """Sidebar panel for the assistant page. Selections persist across pages in session_state."""
    with st.sidebar:
        _sidebar_section("Search scope", "Limit answers to one meeting, project or speaker.")

        ids = [None] + [m["id"] for m in meetings]
        labels = {m["id"]: meeting_label(m) for m in meetings}
        current = st.session_state.get("scope_meeting_id")
        meeting_id = st.selectbox(
            "Meeting", ids, index=ids.index(current) if current in ids else 0,
            format_func=lambda i: "All meetings" if i is None else labels[i],
            help="Lock searches to one meeting, or leave on 'All meetings' for automatic detection.",
        )
        st.session_state.scope_meeting_id = meeting_id

        proj_opts = [None, *projects]
        current_p = st.session_state.get("scope_project_id")
        project_id = st.selectbox(
            "Project", proj_opts, index=proj_opts.index(current_p) if current_p in proj_opts else 0,
            format_func=lambda p: "All projects" if p is None else p,
            help="Restrict citations and synthesis to one project.",
        )
        st.session_state.scope_project_id = project_id

        speaker = st.text_input(
            "Speaker", placeholder="e.g. Harsh or Neha", help="Focus on one participant.", key="scope_speaker"
        ).strip() or None

        scope = Scope(meeting_id, project_id, speaker)
        if scope.active_count:
            note, clear = st.columns([3, 2], vertical_alignment="center")
            note.caption(f":material/filter_alt: {scope.active_count} filter{'s' if scope.active_count != 1 else ''} on")
            clear.button("Clear filters", key="scope_clear", type="tertiary", on_click=_clear_filters)

        st.divider()
        _sidebar_section("Conversation", "Start over, or save this chat as Markdown.")
        has = bool(st.session_state.messages)
        if st.button("Clear conversation", icon=":material/delete:", width="stretch", disabled=not has):
            st.session_state.messages = []
            st.toast("Conversation cleared", icon=":material/check_circle:")
            st.rerun()
        if has:
            st.download_button(
                "Export as Markdown", chat_to_markdown(st.session_state.messages),
                file_name="meeting-intelligence-chat.md", mime="text/markdown",
                icon=":material/download:", width="stretch",
            )
    return scope
