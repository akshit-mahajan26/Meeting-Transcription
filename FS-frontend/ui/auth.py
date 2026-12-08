"""Login / sign-up page and the logged-in session (kept per browser session in st.session_state)."""

from __future__ import annotations

from typing import Any

import streamlit as st
from services import session_api
from services.api_client import SESSION_EXPIRED_KEY, TOKEN_KEY, api_client
from ui import session_cookie

USER_KEY = "auth_user"
EXPIRES_AT_KEY = "expires_at"
REFRESH_AFTER_KEY = "refresh_after"
LOGGED_OUT_KEY = "logged_out"
MIN_PASSWORD_LENGTH = 8


def is_logged_in() -> bool:
    return bool(st.session_state.get(TOKEN_KEY)) and bool(st.session_state.get(USER_KEY))


def current_user() -> dict[str, Any]:
    return st.session_state.get(USER_KEY) or {}


def current_user_id() -> str:
    """Account id used to key cached data, so one account never sees another's cache."""
    return str(current_user().get("id", ""))


def _start_session(result: dict[str, Any]) -> None:
    st.session_state.clear()  # nothing from a previous visitor survives into this login (also clears logged_out)
    st.session_state[TOKEN_KEY] = result["token"]
    st.session_state[USER_KEY] = result["user"]
    if "expires_at" not in result:  # the client's login result carries only token and user
        info = session_api.get_session(result["token"])
        result = {**result, **(info.get("data") or {})} if info["success"] else result
    st.session_state[EXPIRES_AT_KEY] = result.get("expires_at")
    st.session_state[REFRESH_AFTER_KEY] = result.get("refresh_after")
    st.rerun()


def logout() -> None:
    api_client.logout()  # revoke the token server-side; failures are ignored
    st.session_state.clear()
    session_cookie.delete()
    st.session_state[LOGGED_OUT_KEY] = True  # st.context.cookies still holds the old cookie in this session
    st.rerun()


def _login_form() -> None:
    with st.form("login_form", border=False):
        email = st.text_input("Email", placeholder="you@company.com", autocomplete="email", icon=":material/mail:")
        password = st.text_input("Password", type="password", autocomplete="current-password", icon=":material/lock:")
        submitted = st.form_submit_button("Log in", type="primary", width="stretch", icon=":material/login:")
    if submitted:
        if not email.strip() or not password:
            st.warning("Enter your email and password.", icon=":material/lock:")
            return
        with st.spinner("Signing in…"):
            result = api_client.login(email.strip(), password)
        if result["success"]:
            _start_session(result)
        else:
            st.error(result["error"], icon=":material/error:")


def _signup_form() -> None:
    with st.form("signup_form", border=False):
        email = st.text_input("Email", placeholder="you@company.com", autocomplete="email", key="signup_email",
                              icon=":material/mail:")
        password = st.text_input(
            "Password", type="password", autocomplete="new-password", key="signup_password",
            help=f"At least {MIN_PASSWORD_LENGTH} characters.",
        )
        confirm = st.text_input("Confirm password", type="password", autocomplete="new-password", key="signup_confirm")
        submitted = st.form_submit_button("Create account", type="primary", width="stretch", icon=":material/person_add:")
    if submitted:
        if not email.strip() or not password:
            st.warning("Enter an email and a password.", icon=":material/lock:")
        elif len(password) < MIN_PASSWORD_LENGTH:
            st.warning(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.", icon=":material/lock:")
        elif password != confirm:
            st.warning("The two passwords do not match.", icon=":material/lock:")
        else:
            with st.spinner("Creating your account…"):
                result = api_client.signup(email.strip(), password)
            if result["success"]:
                _start_session(result)
            else:
                st.error(result["error"], icon=":material/error:")


# Small inline icons for the brand panel (stroke icons, coloured by CSS).
_ICON = {
    "ask": '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    "sync": '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/>'
            '<path d="M21 3v5h-5"/><path d="M3 21v-5h5"/>',
    "cite": '<path d="M9 12l2 2 4-4"/><path d="M12 3l7 4v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V7z"/>',
}
FEATURES = [
    ("ask", "Ask across every meeting", "Questions in plain language, answered from your transcripts."),
    ("sync", "Fireflies, synced", "Link your account once; new meetings arrive on their own."),
    ("cite", "Answers you can verify", "Every answer cites the speaker and the moment it was said."),
]


def _brand_panel() -> None:
    items = "".join(
        f'<div class="auth-feature"><div class="auth-feature-icon"><svg viewBox="0 0 24 24">{_ICON[icon]}</svg></div>'
        f'<div><div class="auth-feature-title">{title}</div><div class="auth-feature-text">{text}</div></div></div>'
        for icon, title, text in FEATURES
    )
    st.markdown(
        f"""
        <div class="auth-brand">
          <div class="auth-logo">🎙️ Meeting Intelligence</div>
          <div class="hero-badge">Transcript intelligence</div>
          <div class="auth-headline">Every meeting,<br><span class="grad">one question away.</span></div>
          <p class="auth-lede">Meeting Intelligence turns your recorded meetings into a knowledge base you can
          search and question, with answers grounded in what was actually said.</p>
          <div class="auth-features">{items}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_auth_page() -> None:
    """Shown instead of the app until the user is logged in: brand panel on the left, sign-in card on the right."""
    expired = st.session_state.pop(SESSION_EXPIRED_KEY, False)
    with st.container(key="auth_wrap"):
        brand, form = st.columns([1.15, 1], gap="large", vertical_alignment="center")
        with brand:
            _brand_panel()
        with form, st.container(key="auth_card"):
            st.markdown(
                '<div class="auth-card-title">Welcome</div>'
                '<div class="auth-card-sub">Log in to open your projects and meetings, or create an account.</div>',
                unsafe_allow_html=True,
            )
            if expired:
                st.info("Your session has expired. Please log in again.", icon=":material/schedule:")
            login_tab, signup_tab = st.tabs(["Log in", "Sign up"])
            with login_tab:
                _login_form()
            with signup_tab:
                _signup_form()
            st.markdown(
                '<div class="auth-foot">Your meetings are private to your account.</div>', unsafe_allow_html=True
            )
