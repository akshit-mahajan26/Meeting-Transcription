"""
FS-AI-Engine/graphs/chat_agent.py
=================================
The agent node: the model answers one question by calling the tools in chat_tools.py, within a fixed number
of tool calls and a time limit, and writes the final answer itself.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from typing import Any, Optional

from langgraph.config import get_stream_writer
from langgraph.types import RunnableConfig
from sqlalchemy.exc import SQLAlchemyError

from .. import prompts
from ..core.config import settings
from ..services.llm_client import LLMUnavailableError, get_llm_client
from .chat_citations import format_citations_node
from .chat_query import ChatState
from .chat_sources import AnswerStreamFilter, split_sources_line
from .chat_tools import SearchUnavailableError, Toolbox

logger = logging.getLogger("fs-ai-engine.chat_graph")


async def _turn(messages: list[Any], tool_choice: str, write: Callable | None) -> dict[str, Any]:
    """One model step. With `write`, any text is sent on as it arrives, cleaned of source numbers."""
    client = get_llm_client()
    if write is None:
        return await client.tool_turn(messages, prompts.AGENT_TOOLS, tool_choice=tool_choice)
    clean = AnswerStreamFilter()

    def send(delta: str) -> None:
        if text := clean.feed(delta):
            write({"type": "token", "text": text})

    reply = await client.tool_turn(messages, prompts.AGENT_TOOLS, tool_choice=tool_choice, on_text=send)
    if text := clean.flush():
        write({"type": "token", "text": text})
    return reply


async def _converse(messages: list[Any], toolbox: Toolbox, used: list[str], write: Callable | None) -> str:
    """Runs tool calls until the model answers in text; at the call limit it must answer without tools."""
    limit = settings.agent_max_tool_calls
    while True:
        reply = await _turn(messages, "auto" if len(used) < limit else "none", write)
        calls = reply.get("tool_calls") or []
        if not calls or len(used) >= limit:
            return (reply.get("content") or "").strip()
        messages.append(reply)  # echoed back whole, as the provider sent it
        for call in calls:
            name = call["function"]["name"]
            if len(used) < limit:
                used.append(name)
                result = await toolbox.run(name, call["function"].get("arguments", ""))
            else:
                result = "Error: the tool call limit is reached; answer from what you already have"
            logger.info(f"[LANGGRAPH: AGENT] Tool {name} returned {len(result)} chars")
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": prompts.as_data("tool_result", result)})


def _history(state: ChatState) -> list[dict[str, str]]:
    keep = settings.history_max_messages
    return [
        {"role": m["role"], "content": m["content"][: settings.history_message_max_chars]}
        for m in (list(state.get("history") or [])[-keep:] if keep else [])
        if m.get("role") in ("user", "assistant") and m.get("content")
    ]


def _unavailable(reply: str, reason: str, used: list[str]) -> dict[str, Any]:
    return {
        "answer": reply,
        "citations": [],
        "citations_count": 0,
        "provenance_verified": False,
        "routing_mode": "LANGGRAPH_UNAVAILABLE",
        "reasoning": reason,
        "agent_tools": used,
    }


# LangGraph only injects `config` for these exact annotations
async def agent_node(state: ChatState, config: Optional[RunnableConfig] = None) -> dict[str, Any]:  # noqa: UP045
    toolbox = Toolbox(state)
    used: list[str] = []
    messages: list[Any] = prompts.build_agent_prompt(
        query=state["query"],
        needs=state.get("needs") or "",
        response_depth=state.get("response_depth") or "concise",
        history=_history(state),
        one_meeting=toolbox.meetings[0]["title"] if state.get("meeting_id") and toolbox.meetings else None,
        speaker=state.get("speaker"),
    )
    write = get_stream_writer() if (config or {}).get("configurable", {}).get("stream_answer") else None

    try:
        answer = await asyncio.wait_for(_converse(messages, toolbox, used, write), settings.agent_timeout_seconds)
    except SearchUnavailableError:
        return _unavailable(prompts.SEARCH_UNAVAILABLE_REPLY, "Search could not run", used)
    except TimeoutError:
        logger.warning(f"[LANGGRAPH: AGENT] No answer within {settings.agent_timeout_seconds}s, tools used: {used}")
        return _unavailable(prompts.AGENT_TIMEOUT_REPLY, "The agent ran out of time", used)
    except (LLMUnavailableError, SQLAlchemyError, OSError):  # after TimeoutError, which is an OSError
        logger.error(f"[LANGGRAPH: AGENT] The model or database failed, tools used: {used}", exc_info=True)
        return _unavailable(prompts.AGENT_FAILED_REPLY, "The model or database call failed", used)

    answer, used_sources = split_sources_line(answer, len(toolbox.chunks))
    if not answer:
        return _unavailable(prompts.AGENT_TIMEOUT_REPLY, "The model returned no answer", used)
    cited = await format_citations_node({
        "retrieved_chunks": toolbox.chunks,
        "answer": answer,
        "used_sources": used_sources,
        "meeting_id": state.get("meeting_id"),
        "available_meetings": toolbox.meetings,
    })
    return cited | {
        "answer": answer,
        "retrieved_chunks": toolbox.chunks,
        "used_sources": used_sources,
        "routing_mode": "LANGGRAPH_RAG" if cited["citations"] else "LANGGRAPH_AGENT",
        "reasoning": f"Agent used: {', '.join(used) or 'no tools'}",
        "agent_tools": used,
        "llm_model_used": settings.LLM_MODEL_NAME,
    }
