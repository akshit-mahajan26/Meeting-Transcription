"""Ingest page, Fireflies card (plan 14.2)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import streamlit as st
from services import fireflies_api
from ui.components import pill_html
from ui.state import known_projects, load_meetings, register_project
from utils.formatting import esc

NO_PROJECT = "No project"
ADD_NEW = "Add new project…"
KEY_URL = "https://app.fireflies.ai/integrations/custom/fireflies"
SYNC_CAPTION = (
    "New meetings from Fireflies go into this project. Meetings already stored keep their project; "
    "change those on the Meetings page."
)
RUNNING_KEY = "ff_sync_running"
FORM_KEY = "ff_form_n"  # counter only: bumping it gives the secret widgets fresh keys, so they come back empty


def fmt_dt(value: Any) -> str:
    """ISO timestamp -> 'YYYY-MM-DD HH:MM UTC'."""
    text = str(value or "")
    return f"{text[:10]} {text[11:16]} UTC" if len(text) >= 16 else text


def fmt_date(value: Any) -> str:
    return str(value or "")[:10]


def status_lines(status: dict[str, Any]) -> list[str]:
    """Status line texts for the linked state (plan 14.2)."""
    if status.get("sync_running"):
        return [f"Syncing… last activity {fmt_dt(status.get('sync_heartbeat_at'))}"]
    result = status.get("last_sync_result") or {}
    if not result:
        return ["Not synced yet."]
    outcome = result.get("outcome")
    lines: list[str] = []
    when = fmt_dt(result.get("finished_at"))
    counts = f"{result.get('new_or_updated', 0)} queued for ingestion, {result.get('unchanged', 0)} unchanged"
    if int(result.get("skipped_other_account") or 0) > 0:
        counts += f", {result['skipped_other_account']} skipped because another account owns the meeting"
    if int(result.get("restored") or 0) > 0:
        counts += f", {result['restored']} brought back"
    if outcome == "completed":
        lines.append(f"Last synced {when}: {counts}.")
    elif outcome == "stopped_meeting_cap":
        n = result.get("new_or_updated", 0)
        lines.append(f"Stopped after {n} meetings (server limit). The next sync continues.")
    elif outcome == "stopped_account_error":
        lines.append(f"{result.get('error') or 'Fireflies reported a problem with your account.'} Auto-sync was turned off.")
    else:
        lines.append(f"Last sync {when} stopped: {result.get('error') or outcome or 'unknown error'}")
    removed = int(result.get("removed_from_fireflies") or 0)
    if result.get("full_sync") and removed > 0:
        purge = fmt_date((status.get("pending_deletion") or {}).get("purge_at"))
        lines.append(f"{removed} meetings are no longer in your Fireflies account and will be deleted on {purge}.")
    return lines


def _form_n() -> int:
    return st.session_state.setdefault(FORM_KEY, 0)


def _reset_secret_fields() -> None:
    n = _form_n()
    for name in ("ff_api_key", "ff_password", "ff_dlg_password", "ff_dlg_keep"):
        st.session_state.pop(f"{name}_{n}", None)
    st.session_state.pop(f"ff_restore_{n}", None)
    st.session_state[FORM_KEY] = n + 1


def _project_picker(label: str, key: str, projects: list[str], current: str | None) -> str | None:
    """Returns the chosen project name ('' for none), or None while 'Add new' has no name yet."""
    options = [NO_PROJECT, *projects, ADD_NEW]
    index = options.index(current) if current in options else 0
    choice = st.selectbox(label, options, index=index, key=key)
    if choice == ADD_NEW:
        name = st.text_input("New project name", key=f"{key}_new").strip()
        return name or None
    return "" if choice == NO_PROJECT else choice


def _error(res: dict[str, Any]) -> None:
    st.error(res.get("error") or "Something went wrong.")


ICON_LINK = (
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" '
    'stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/>'
    '<path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>'
)


def _header_html(state: str, detail: str = "") -> str:
    """Card head: icon tile, title with the connection state pill (Not connected, Connected or Syncing), subtitle."""
    tone = {"Connected": "good", "Syncing": "accent"}.get(state, "neutral")
    sub = f'<div class="section-sub">{esc(detail)}</div>' if detail else ""
    return (
        f'<div class="ing-head"><span class="ing-icon">{ICON_LINK}</span><div>'
        f'<div class="section-title">Fireflies {pill_html(state, tone)}</div>{sub}</div></div>'
    )


def _header(state: str, detail: str = "") -> None:
    st.markdown(_header_html(state, detail), unsafe_allow_html=True)


def _render_not_linked(projects: list[str]) -> None:
    n = _form_n()
    _header("Not connected", "Link your Fireflies account to bring in every meeting it can see.")
    st.link_button("Get my API key", KEY_URL, icon=":material/key:")
    st.caption("Log in to Fireflies, copy the API key on that page, paste it here.")
    key_col, pw_col = st.columns(2)
    api_key = key_col.text_input("Fireflies API key", type="password", key=f"ff_api_key_{n}")
    password = pw_col.text_input("Your platform password", type="password", key=f"ff_password_{n}")
    project = _project_picker("Sync project (optional)", "ff_conn_project", projects, None)
    st.caption(
        "All meetings synced from this Fireflies account go into this project. "
        "Leave as No project to sort them later on the Meetings page."
    )
    if st.button("Connect", type="primary", icon=":material/link:"):
        if not api_key.strip() or not password:
            st.warning("Enter your Fireflies API key and your platform password.")
            return
        res = fireflies_api.fireflies_connect(password, api_key.strip(), project or None)
        _reset_secret_fields()
        if res.get("success"):
            if project:
                register_project(project)
            st.rerun()
        elif res.get("status_code") == 403:
            st.error("Incorrect password.")
        else:
            _error(res)


@st.dialog("Disconnect Fireflies")
def _disconnect_dialog(meetings: int, purge_date: str, days: int) -> None:
    st.write(
        "Disconnecting removes your Fireflies API key from this platform now. "
        f"By default the {meetings} meetings synced from Fireflies are permanently deleted on {purge_date} ({days} days from now). "
        "Meetings you added by link are not affected. Reconnecting the same Fireflies account before then keeps them. "
        "Your key still works at Fireflies: to revoke it, regenerate it in Fireflies (Integrations → Fireflies API)."
    )
    n = _form_n()
    keep = st.checkbox(
        "Keep my synced meetings", key=f"ff_dlg_keep_{n}",
        help="They stay in your library permanently and are no longer synced. This cannot be undone.",
    )
    password = st.text_input("Your platform password", type="password", key=f"ff_dlg_password_{n}")
    cancel_col, ok_col = st.columns(2)
    if cancel_col.button("Cancel", width="stretch"):
        _reset_secret_fields()
        st.rerun()
    if ok_col.button("Disconnect", type="primary", width="stretch"):
        res = fireflies_api.fireflies_disconnect(password, keep_meetings=keep)
        _reset_secret_fields()
        if res.get("success"):
            st.rerun()
        elif res.get("status_code") == 403:
            st.error("Incorrect password.")
        else:
            _error(res)


def _settings_menu(status: dict[str, Any], projects: list[str]) -> None:
    """Settings popover: the sync project, and Disconnect as the last, separated action."""
    current = status.get("sync_project") or None
    shown = [p for p in projects if p != current] if current else projects
    project = _project_picker("Sync project", "ff_sync_project", ([current] if current else []) + shown, current)
    st.caption(SYNC_CAPTION)
    if st.button("Save project", key="ff_save_project", disabled=project is None, width="stretch"):
        res = fireflies_api.fireflies_update_settings(sync_project=project)
        if res.get("success"):
            if project:
                register_project(project)
            st.rerun()
        else:
            _error(res)
    st.divider()
    pending = status.get("pending_deletion") or {}
    count = int(status.get("synced_meetings") or 0)
    days = status.get("retention_days", 7)
    purge = fmt_date(pending.get("purge_at")) or (datetime.now(UTC) + timedelta(days=days)).strftime("%Y-%m-%d")
    if st.button("Disconnect", icon=":material/link_off:", key="danger_ff_disconnect", width="stretch"):
        _disconnect_dialog(count, purge, days)


def _render_linked(status: dict[str, Any], projects: list[str]) -> None:
    running = bool(status.get("sync_running"))
    head = st.container(horizontal=True, vertical_alignment="center", key="ff_head")
    head.markdown(_header_html("Syncing" if running else "Connected", "Meetings from your Fireflies account"),
                  unsafe_allow_html=True)
    with head.popover("Settings", icon=":material/settings:"):
        _settings_menu(status, projects)

    email = status.get("account_email") or ""
    if email:
        st.markdown(
            f'<div class="ff-account"><span class="ff-avatar">{esc(email[0].upper())}</span>'
            f'<span class="ff-account-text"><span class="ff-account-label">Linked account</span>'
            f'<span class="ff-account-email">{esc(email)}</span></span></div>',
            unsafe_allow_html=True,
        )

    with st.container(horizontal=True, vertical_alignment="center", gap="large", key="ff_options"):
        auto = st.toggle("Auto-sync", value=bool(status.get("auto_sync")), key="ff_auto_sync",
                         help="Syncs this account automatically in the background.")
        if auto != bool(status.get("auto_sync")):
            res = fireflies_api.fireflies_update_settings(auto_sync=auto)
            if res.get("success"):
                st.rerun()
            _error(res)
        restore = False
        deleted = int(status.get("deleted_meetings") or 0)
        if deleted > 0:  # only offered when there is something to bring back
            restore = st.toggle(
                f"Bring back deleted meetings ({deleted})", key=f"ff_restore_{_form_n()}",
                help="Applies to the next Sync now only (auto-sync never brings them back). Deleted meetings that are "
                "still in your Fireflies account are added to your library again. Turns itself off after the sync.",
            )

    foot = st.container(horizontal=True, vertical_alignment="center", key="ff_foot")
    with foot, st.container():
        for line in status_lines(status):
            st.caption(line)
    if foot.button("Sync now", disabled=running, icon=":material/sync:", type="primary"):
        res = fireflies_api.fireflies_sync(include_deleted=restore)
        if res.get("success"):
            _reset_secret_fields()  # bumps the counter: the restore toggle comes back off
            st.rerun()
        else:
            _error(res)

    skipped = (status.get("last_sync_result") or {}).get("skipped_other_account_meetings") or []
    if skipped:
        with st.expander(f"{len(skipped)} meetings skipped: already in another account on this platform"):
            for item in skipped:
                st.text(item.get("title") or item.get("id") or "")


def _body() -> bool:
    res = fireflies_api.fireflies_status()
    if not res.get("success"):
        _error(res)
        return False
    status = res.get("data") or {}
    projects = known_projects(load_meetings())
    if status.get("linked"):
        _render_linked(status, projects)
    else:
        _render_not_linked(projects)
    pending = status.get("pending_deletion")
    if pending:
        st.warning(f"{pending.get('meetings', 0)} synced meetings will be deleted on {fmt_date(pending.get('purge_at'))}.")
        if st.button("Keep these meetings", icon=":material/bookmark:", key="ff_keep",
                     help="Makes them permanent. They stay in your library and are no longer synced."):
            res = fireflies_api.fireflies_keep()
            if res.get("success"):
                st.rerun()
            _error(res)
    running = bool(status.get("sync_running"))
    if st.session_state.get(RUNNING_KEY) and not running:
        st.session_state[RUNNING_KEY] = False
        st.rerun()  # sync finished: refresh the rest of the page too
    st.session_state[RUNNING_KEY] = running
    return running


_idle_panel = st.fragment(_body)
_running_panel = st.fragment(run_every=5)(_body)


def render_fireflies_panel() -> bool:
    """Renders the panel; returns whether a sync is running. Auto-refreshes every 5 s only while syncing."""
    with st.container(key="card_fireflies"):
        if st.session_state.get(RUNNING_KEY):
            return bool(_running_panel())
        return bool(_idle_panel())
