"""
FS-AI-Engine/graphs/chat_understand.py
======================================
The two steps before the agent:
- load_context_node: the account's project names.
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
from .chat_records import _unscope_proj

logger = logging.getLogger("fs-ai-engine.chat_graph")

KINDS = ("question", "smalltalk", "off_topic", "injection")


def _fp(text: str) -> str:
    """Log-safe fingerprint of user text: length and short sha256 (the text itself is logged at DEBUG only)."""
    return f"len={len(text)} sha={hashlib.sha256(text.encode('utf-8')).hexdigest()[:8]}"


async def load_context_node(state: ChatState) -> dict[str, Any]:
    """
    Loads the account's project names. Meetings and speakers are not loaded here: each tool queries what it needs.
    """
    user_id = state["user_id"]  # required: every query is scoped to one account
    if AsyncSessionLocal is None:
        return {"available_projects": state.get("available_projects") or []}

    async with AsyncSessionLocal() as session:
        rows = await session.execute(
            text("SELECT id, name, status FROM projects WHERE user_id = :u_id"), {"u_id": user_id}
        )
        return {"available_projects": [
            {"id": r[0], "name": (r[1] or _unscope_proj(r[0]) or r[0]).strip(), "status": (r[2] or "ACTIVE")}
            for r in rows.fetchall()
        ]}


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
