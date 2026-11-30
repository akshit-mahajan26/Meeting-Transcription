"""App shell shared by every page: the account menu (who is signed in, and Log out).

Rendered once per page by app.py; CSS (ui/css/06_sidebar.css, .st-key-nav_account) pins it into the
top-right corner of the navbar, next to Streamlit's menu.
"""

from __future__ import annotations

import streamlit as st
from ui.auth import current_user, logout


def account_menu() -> None:
    email = current_user().get("email", "")
    with st.popover(email.split("@")[0] or "Account", icon=":material/account_circle:", key="account_menu"):
        st.caption(f"Signed in as **{email}**")
        if st.button("Log out", icon=":material/logout:", width="stretch", key="logout_button"):
            logout()


def render_shell() -> None:
    with st.container(key="nav_account"):
        account_menu()
