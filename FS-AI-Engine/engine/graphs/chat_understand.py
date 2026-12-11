"""
FS-AI-Engine/graphs/chat_understand.py
======================================
The two steps before the agent:
- load_context_node: the account's meetings, projects and speakers.
- understand_node: one LLM call that makes the question clear and complete, states what is needed to answer it,
  and separates greetings, off-topic messages and injection attempts from real questions.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text

from ..core.config import settings
from ..core.database import AsyncSessionLocal
from ..prompts import UNDERSTAND_SCHEMA, build_understand_prompt
from ..services.llm_client import get_llm_client
from .chat_query import ChatState
from .chat_records import _MEETINGS_SQL, _unscope_proj, format_meeting_date

logger = logging.getLogger("fs-ai-engine.chat_graph")

KINDS = ("question", "smalltalk", "off_topic", "injection")


def _fp(text: str) -> str:
    """Log-safe fingerprint of user text: length and short sha256 (the text itself is logged at DEBUG only)."""
    return f"len={len(text)} sha={hashlib.sha256(text.encode('utf-8')).hexdigest()[:8]}"


async def load_context_node(state: ChatState) -> dict[str, Any]:
    """
    Loads the account's meetings, projects and speakers from PostgreSQL.
    """
    user_id = state["user_id"]  # required: every query is scoped to one account
    project_id = state.get("project_id")
    available_meetings: list[dict[str, Any]] = []
    available_projects: list[dict[str, Any]] = []
    available_speakers: list[str] = []

    if AsyncSessionLocal is None:
        # Without a database, whatever lists the caller put in the state are used as given
        return {
            "available_meetings": state.get("available_meetings") or [],
            "available_projects": state.get("available_projects") or [],
            "available_speakers": state.get("available_speakers") or [],
        }

    async with AsyncSessionLocal() as session:
        sql, params = (
            (_MEETINGS_SQL + " AND m.project_id = :p_id", {"u_id": user_id, "p_id": project_id})
            if project_id
            else (_MEETINGS_SQL, {"u_id": user_id})
        )
        m_res = await session.execute(text(sql), params)
        meetings_db = m_res.fetchall()
        available_meetings = [
            {
                "id": m[0], "title": (m[1] or m[0]).strip(), "project_id": _unscope_proj(m[2]),
                "date": format_meeting_date(m[3]), "turns": int(m[4]) if len(m) > 4 and m[4] is not None else None,
                "minutes": float(m[5]) if len(m) > 5 and m[5] else None,
            }
            for m in meetings_db
        ]

        try:
            async with session.begin_nested():
                p_res = await session.execute(
                    text("SELECT id, name, status FROM projects WHERE user_id = :u_id"), {"u_id": user_id}
                )
                available_projects = [
                    {"id": r[0], "name": (r[1] or _unscope_proj(r[0]) or r[0]).strip(), "status": (r[2] or "ACTIVE")}
                    for r in p_res.fetchall()
                ]
        except Exception as e:
            logger.warning(f"[LANGGRAPH: LOAD_CONTEXT] Could not query projects table: {e}")

        if not available_projects:
            try:
                async with session.begin_nested():
                    m_p_res = await session.execute(
                        text("SELECT DISTINCT project_id FROM meetings WHERE user_id = :u_id AND project_id IS NOT NULL AND status = 'PROCESSED'"),
                        {"u_id": user_id},
                    )
                    available_projects = [
                        {"id": r[0], "name": f"Project {_unscope_proj(r[0]) or r[0]}", "status": "ACTIVE"}
                        for r in m_p_res.fetchall()
                    ]
            except Exception:
                pass

        # Dynamic Speaker List from database records
        spk_res = await session.execute(
            text("SELECT DISTINCT COALESCE(metadata->>'speaker', speaker_name) FROM speaker_turns WHERE user_id = :u_id AND (speaker_name IS NOT NULL OR metadata->>'speaker' IS NOT NULL)"),
            {"u_id": user_id},
        )
        available_speakers = [r[0] for r in spk_res.fetchall() if r[0]]

    return {
        "available_meetings": available_meetings,
        "available_projects": available_projects,
        "available_speakers": available_speakers,
    }


async def understand_node(state: ChatState) -> dict[str, Any]:
    """If the call fails or returns something unusable, the message goes to the agent as it was written."""
    query = state.get("query", "").strip()
    recent = [m for m in (state.get("history") or []) if m.get("role") in ("user", "assistant") and m.get("content")]
    conversation = "\n".join(f"{m['role']}: {m['content'].strip()[:400]}" for m in recent[-6:])
    result: dict[str, Any] = {"query": query, "query_intent": "question", "needs": "", "response_depth": "concise"}

    try:
        call = get_llm_client().generate_chat_completion(
            messages=build_understand_prompt(
                today=f"{datetime.now(UTC):%Y-%m-%d (%A)}",
                speakers=state.get("available_speakers") or [],
                projects=[p.get("name") or p["id"] for p in state.get("available_projects") or []],
                conversation=conversation,
                query=query,
            ),
            model=settings.LLM_MODEL_NAME,
            max_tokens=500,
            temperature=0.0,
            response_format={"type": "json_schema", "json_schema": {"name": "understanding", "schema": UNDERSTAND_SCHEMA}},
        )
        reply = await asyncio.wait_for(call, settings.understand_timeout_seconds)
        parsed = json.loads(reply)
        kind = str(parsed.get("kind") or "").strip().lower()
        question = str(parsed.get("question") or "").strip()
    except Exception as exc:  # network error, time limit, no JSON in the reply, ...
        logger.warning(f"[LANGGRAPH: UNDERSTAND] Using the message as written: {exc!r}")
        return result

    if kind in KINDS:
        result["query_intent"] = kind
    if result["query_intent"] == "smalltalk":
        result["answer"] = str(parsed.get("reply") or "").strip()
    elif result["query_intent"] == "question":
        if question and len(question) <= 4 * len(query) + 300:
            result["query"] = question
        result["needs"] = str(parsed.get("needs") or "").strip()[:600]
        if parsed.get("response_depth") == "explanatory":
            result["response_depth"] = "explanatory"
    logger.info(f"[LANGGRAPH: UNDERSTAND] {_fp(query)} -> {result['query_intent']}")
    logger.debug(f"[LANGGRAPH: UNDERSTAND] '{query}' -> {result}")
    return result
