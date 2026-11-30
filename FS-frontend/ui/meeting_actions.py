"""Meetings page, Failed view: every failed meeting with its reason, and the Retry and Delete actions (plan 14.3)."""

from __future__ import annotations

from typing import Any

import pandas as pd
import streamlit as st
from services.meetings_api import delete_meeting, retry_meeting
from ui.components import empty_state
from ui.ingestion_status import (
    RETRYABLE,
    SOURCES,
    group_of,
    next_step_text,
    reason_text,
    status_styler,
    status_text,
)
from ui.state import refresh_data
from utils.formatting import format_meeting_date

DELETE_KEY = "fail_del_n"  # counter only: bumping it gives the password widget a fresh, empty key
MSG_KEY = "fail_msg"


def retry_message(queued: int, processed: int, active: int, reconnect: int, too_soon: int, other: list[str]) -> str:
    lines = [f"{queued} queued for retry."]
    if processed:
        lines.append(f"{processed} already processed, not retried.")
    if active:
        lines.append(f"{active} already queued or processing.")
    if reconnect:
        lines.append(f"{reconnect} synced meetings need Fireflies reconnected before they can be retried.")
    if too_soon:
        lines.append(f"{too_soon} were retried less than a minute ago; try again shortly.")
    lines.extend(other)
    return " ".join(lines)


def retry_rows(rows: list[dict[str, Any]]) -> str:
    """Retries the retryable rows and composes the outcome message."""
    queued = processed = active = reconnect = too_soon = 0
    other: list[str] = []
    for m in rows:
        if m.get("ingestion_status") not in RETRYABLE:
            if m.get("ingestion_status") == "processed":
                processed += 1
            else:
                active += 1
            continue
        res = retry_meeting(m["id"])
        err = (res.get("error") or "").lower()
        if res.get("success"):
            queued += 1
        elif res.get("status_code") == 429 or "minute" in err:
            too_soon += 1
        elif "processed" in err:
            processed += 1
        elif "queued" in err:
            active += 1
        elif "reconnect" in err:
            reconnect += 1
        else:
            other.append(f"{m.get('title') or m['id']}: {res.get('error') or 'retry failed.'}")
    return retry_message(queued, processed, active, reconnect, too_soon, other)


def delete_message(deleted: int, failures: list[str]) -> str:
    """'{N} deleted.' plus the failed count and the first error message."""
    text = f"{deleted} deleted."
    if failures:
        text += f" {len(failures)} failed: {failures[0]}"
    return text


def delete_rows(rows: list[dict[str, Any]], password: str) -> tuple[int, list[str], bool]:
    """Deletes each row with one password. Returns (deleted, failure messages, wrong_password).
    Stops at the first 403 since the rest would fail the same way."""
    deleted = 0
    failures: list[str] = []
    for m in rows:
        res = delete_meeting(m["id"], password)
        if res.get("success"):
            deleted += 1
        elif res.get("status_code") == 403:
            return deleted, failures, True
        else:
            failures.append(res.get("error") or "Delete failed.")
    return deleted, failures, False


@st.dialog("Delete meetings")
def _delete_dialog(rows: list[dict[str, Any]]) -> None:
    st.write(f"Permanently delete the {len(rows)} selected meeting(s)? This cannot be undone.")
    n = st.session_state.setdefault(DELETE_KEY, 0)
    password = st.text_input("Your platform password", type="password", key=f"fail_del_pw_{n}")
    cancel_col, ok_col = st.columns(2)
    if cancel_col.button("Cancel", key="fail_del_cancel", width="stretch"):
        st.session_state.pop(f"fail_del_pw_{n}", None)
        st.session_state[DELETE_KEY] = n + 1
        st.rerun()
    if ok_col.button("Delete", type="primary", key="fail_del_ok", width="stretch"):
        if not password:
            st.error("Enter your platform password.")
            return
        deleted, failures, wrong = delete_rows(rows, password)
        st.session_state.pop(f"fail_del_pw_{n}", None)
        st.session_state[DELETE_KEY] = n + 1
        if deleted or failures:
            st.session_state[MSG_KEY] = delete_message(deleted, failures)
            refresh_data()
        if wrong and not deleted and not failures:
            st.error("Incorrect password.")
            return
        if wrong:
            st.session_state[MSG_KEY] += " Stopped: incorrect password."
        st.rerun()


def failed_meetings(meetings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """FAILED meetings, the ones needing the user's action first, then newest update first."""
    failed = [m for m in meetings if m.get("status") == "FAILED"]
    failed.sort(key=lambda m: m.get("updated_at") or "", reverse=True)
    return sorted(failed, key=lambda m: group_of(m) != "needs_attention")  # stable: keeps the date order inside groups


def failed_rows(meetings: list[dict[str, Any]]) -> list[dict[str, str]]:
    return [
        {
            "Meeting": m.get("title") or m.get("id", ""),
            "Source": SOURCES.get(m.get("source") or "link", "Link"),
            "Status": status_text(m),
            "Reason": reason_text(m),
            "Next step": next_step_text(m),
            "Last updated": format_meeting_date(m.get("updated_at")),
        }
        for m in meetings
    ]


def render_failed(meetings: list[dict[str, Any]]) -> None:
    rows = failed_meetings(meetings)
    if not rows:
        st.session_state.pop(MSG_KEY, None)
        empty_state("No failed meetings", "Every meeting in your account was ingested, or is still being processed.")
        return
    st.caption(
        "Meetings marked Retrying are retried automatically. The others need you: fix the cause and press Retry, "
        "or delete them. Select rows to act on them."
    )
    df = pd.DataFrame(failed_rows(rows))
    event = st.dataframe(
        status_styler(df, [group_of(m) for m in rows]), hide_index=True, width="stretch",
        column_config={
            "Meeting": st.column_config.TextColumn("Meeting", width="medium"),
            "Reason": st.column_config.TextColumn("Reason", width="large"),
            "Next step": st.column_config.TextColumn("Next step", width="medium"),
        },
        on_select="rerun", selection_mode="multi-row", key="failed_table",
    )
    picked = [rows[i] for i in event.selection.rows if i < len(rows)]
    retry_col, delete_col, info_col = st.columns([1, 1, 3], vertical_alignment="center")
    if retry_col.button("Retry", icon=":material/replay:", key="fail_retry", type="primary", disabled=not picked,
                        width="stretch"):
        st.session_state[MSG_KEY] = retry_rows(picked)
        refresh_data()
        st.rerun()
    if delete_col.button("Delete", icon=":material/delete:", key="fail_delete", disabled=not picked, width="stretch"):
        _delete_dialog(picked)
    info_col.caption(f"{len(picked)} selected" if picked else "No rows selected")
    if msg := st.session_state.get(MSG_KEY):
        st.info(msg, icon=":material/info:")
