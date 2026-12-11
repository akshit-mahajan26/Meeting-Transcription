"""
FS-AI-Engine/graphs/chat_graph.py
=================================
Compiled LangGraph StateGraph Orchestration for the Meeting Chatbot.

load_context -> understand -> (smalltalk | refuse | agent), and the execution entrypoints for the engine routes.
"""

from __future__ import annotations

import hashlib
import logging
import time
from collections.abc import AsyncIterator
from typing import Any

import langsmith
from langgraph.graph import END, START, StateGraph
from langsmith import Client, traceable

from ..core.config import settings
from ..prompts import REFUSALS
from .chat_agent import agent_node
from .chat_query import ChatState
from .chat_understand import load_context_node, understand_node

__all__ = ["build_chat_graph", "compiled_chat_graph", "route_after_understanding", "run_chat_graph"]

logger = logging.getLogger("fs-ai-engine.chat_graph")


def _fp(text: str) -> str:
    """Log-safe fingerprint of user text: length and short sha256 (the text itself is logged at DEBUG only)."""
    return f"len={len(text)} sha={hashlib.sha256(text.encode('utf-8')).hexdigest()[:8]}"


# ============================================================================
# Routing Conditions
# ============================================================================

_DEFAULT_SMALLTALK_REPLY = (
    "Hello! I can help with your meeting transcripts. Ask about discussions, decisions, action items, "
    "participants or projects."
)


async def smalltalk_node(state: ChatState) -> dict[str, Any]:
    """Greetings and pleasantries get the reply the understanding step left in `answer`: no retrieval, no citations."""
    return {
        "answer": state.get("answer") or _DEFAULT_SMALLTALK_REPLY,
        "citations": [],
        "citations_count": 0,
        "provenance_verified": True,
        "routing_mode": "LANGGRAPH_SMALLTALK",
        "reasoning": "Greeting or pleasantry; no meeting lookup needed",
    }


async def refuse_node(state: ChatState) -> dict[str, Any]:
    """Off-topic questions and injection attempts get a fixed reply: no search, no answer call."""
    return {
        "answer": REFUSALS[state["query_intent"]],
        "citations": [],
        "citations_count": 0,
        "provenance_verified": False,
        "routing_mode": "LANGGRAPH_REFUSED",
        "reasoning": f"Not searched: {state['query_intent']}",
    }


def route_after_understanding(state: ChatState) -> str:
    """Greetings and refused messages are answered directly; every real question goes to the agent."""
    if state.get("query_intent") == "smalltalk":
        return "smalltalk"
    if state.get("query_intent") in REFUSALS:
        return "refuse"
    return "agent"


# ============================================================================
# Graph Topology Construction & Compilation
# ============================================================================

def build_chat_graph() -> StateGraph:
    """Constructs and compiles the production LangGraph chat workflow."""
    workflow = StateGraph(ChatState)

    workflow.add_node("load_context", load_context_node)
    workflow.add_node("understand", understand_node)
    workflow.add_node("smalltalk", smalltalk_node)
    workflow.add_node("refuse", refuse_node)
    workflow.add_node("agent", agent_node)

    workflow.add_edge(START, "load_context")
    workflow.add_edge("load_context", "understand")
    workflow.add_conditional_edges(
        "understand",
        route_after_understanding,
        {name: name for name in ("smalltalk", "refuse", "agent")},
    )
    for terminal in ("smalltalk", "refuse", "agent"):
        workflow.add_edge(terminal, END)

    return workflow.compile()


# Singleton compiled graph instance
compiled_chat_graph = build_chat_graph()


# ============================================================================
# LangSmith: node spans show the state, minus the bulky parts (catalogs, vectors, chunk text)
# ============================================================================


def _brief_chunk(chunk: Any) -> Any:
    if not isinstance(chunk, dict):
        return chunk
    brief = {k: chunk[k] for k in ("meeting_title", "speaker", "start_time", "similarity_score") if k in chunk}
    brief["text"] = str(chunk.get("text") or chunk.get("content") or "")[:150]
    return brief


def _brief_chunks(chunks: list) -> list:
    shown = [_brief_chunk(c) for c in chunks[:5]]
    return shown + ([f"... +{len(chunks) - 5} more"] if len(chunks) > 5 else [])


def _count(label: str):
    return lambda v: f"{len(v)} {label}" if isinstance(v, list) else v


_STATE_SUMMARIES = {
    "available_meetings": _count("meetings"),
    "available_projects": _count("projects"),
    "available_speakers": _count("speakers"),
    "history": _count("turns"),
    "citations": _count("citations"),
    "query_embedding": lambda v: f"[{len(v)} dims]" if isinstance(v, list) else v,
    "retrieved_chunks": lambda v: _brief_chunks(v) if isinstance(v, list) else v,
}


def _slim_state(data: Any) -> Any:
    """Replaces the bulky ChatState fields in a run's inputs/outputs with short summaries (one level of nesting)."""
    if not isinstance(data, dict):
        return data
    slim = {k: _STATE_SUMMARIES[k](v) if k in _STATE_SUMMARIES else v for k, v in data.items()}
    if isinstance(slim.get("state"), dict):
        slim["state"] = _slim_state(slim["state"])
    return slim


try:
    # Applies to every run sent to LangSmith; only dicts holding those state fields are changed
    langsmith.configure(client=Client(hide_inputs=_slim_state, hide_outputs=_slim_state))
except Exception:  # tracing must never stop the chatbot from starting
    logger.warning("LangSmith state trimming could not be installed", exc_info=True)


# ============================================================================
# Readable LangSmith root run: the question and scope in, the answer and how it was reached out
# (the nodes below it still carry the full state; this is the line to read first)
# ============================================================================


def _trace_inputs(inputs: dict[str, Any]) -> dict[str, Any]:
    return {k: inputs.get(k) for k in ("query", "project_id", "meeting_id", "speaker")} | {
        "history_turns": len(inputs.get("history") or [])
    }


def _trace_outputs(outputs: Any) -> dict[str, Any]:
    state = outputs.get("output") if isinstance(outputs, dict) and "output" in outputs else outputs
    if isinstance(state, list):  # streamed run: the last item is ("final", state)
        state = next((p[1] for p in reversed(state) if isinstance(p, (tuple, list)) and p and p[0] == "final"), {})
    state = state if isinstance(state, dict) else {}
    return {
        "answer": state.get("answer"),
        "routing_mode": state.get("routing_mode"),
        "query_intent": state.get("query_intent"),
        "rewritten_query": state.get("query"),
        "chunks_retrieved": len(state.get("retrieved_chunks") or []),
        "citations": state.get("citations_count"),
        "provenance_verified": state.get("provenance_verified"),
        "llm_model_used": state.get("llm_model_used"),
        "latency_ms": state.get("latency_ms"),
        "reasoning": state.get("reasoning"),
        "agent_tools": state.get("agent_tools"),
    }


# ============================================================================
# Asynchronous Execution Entrypoints
# ============================================================================

def _initial_state(
    query: str,
    user_id: str,
    project_id: str | None,
    meeting_id: str | None,
    speaker: str | None,
    history: list[dict[str, str]] | None,
) -> ChatState:
    start_time = time.time()
    logger.info("=" * 70)
    logger.debug(f"[LANGGRAPH CHAT GRAPH] Query: '{query}'")
    logger.info(
        f"[LANGGRAPH CHAT GRAPH] Invoking query: {_fp(query)} | "
        f"Project: {project_id} | Meeting: {meeting_id} | Speaker: {speaker}"
    )
    return {
        "query": query.strip(),
        "user_id": user_id,
        "project_id": project_id,
        "meeting_id": meeting_id,
        "speaker": speaker,
        "history": history or [],
        "retrieved_chunks": [],
        "answer": "",
        "citations": [],
        "citations_count": 0,
        "provenance_verified": True,
        "reasoning": "",
        "routing_mode": "LANGGRAPH_AGENT",
        "llm_model_used": getattr(settings, "LLM_MODEL_NAME", "gemini-2.5-flash"),
        "start_time": start_time,
    }


def _finish(final_state: dict[str, Any], start_time: float) -> dict[str, Any]:
    total_latency_ms = (time.time() - start_time) * 1000
    final_state["latency_ms"] = total_latency_ms

    logger.info(
        f"[LANGGRAPH CHAT GRAPH COMPLETE] Total Latency: {total_latency_ms:.2f}ms | "
        f"Mode: {final_state.get('routing_mode')} | Citations: {final_state.get('citations_count')}"
    )
    logger.info("=" * 70)
    return final_state


@traceable(name="chat_query", run_type="chain", process_inputs=_trace_inputs, process_outputs=_trace_outputs)
async def run_chat_graph(
    query: str,
    user_id: str,
    project_id: str | None = None,
    meeting_id: str | None = None,
    speaker: str | None = None,
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """
    Entrypoint invoked by FastAPI engine routers.
    Executes query through the compiled LangGraph StateGraph.
    """
    initial_state = _initial_state(query, user_id, project_id, meeting_id, speaker, history)
    final_state = await compiled_chat_graph.ainvoke(initial_state)
    return _finish(final_state, initial_state["start_time"])


@traceable(name="chat_query_stream", run_type="chain", process_inputs=_trace_inputs, process_outputs=_trace_outputs)
async def stream_chat_graph(
    query: str,
    user_id: str,
    project_id: str | None = None,
    meeting_id: str | None = None,
    speaker: str | None = None,
    history: list[dict[str, str]] | None = None,
) -> AsyncIterator[tuple[str, Any]]:
    """
    Runs the same graph as run_chat_graph, reporting progress as it goes. Yields:
    - ("status", text): what the pipeline is doing now (once per phase);
    - ("token", text): the next piece of the answer, as the agent writes it (small talk and refusals arrive
      in the final state only);
    - ("final", state): the complete final state, identical to run_chat_graph's result. Its `answer` is the
      canonical text (SOURCES line and excerpt markers removed) and may differ slightly from the streamed text.
    """
    initial_state = _initial_state(query, user_id, project_id, meeting_id, speaker, history)
    yield ("status", "Understanding your question…")

    final_state: dict[str, Any] | None = None
    announced = False
    async for namespace, mode, payload in compiled_chat_graph.astream(
        initial_state,
        config={"configurable": {"stream_answer": True}},
        stream_mode=["custom", "values"],
        subgraphs=True,
    ):
        if mode == "custom":
            if payload.get("type") == "token":
                yield ("token", payload["text"])
        elif not namespace:  # a state snapshot; the last one is the final state
            final_state = payload
            if not announced and "query_intent" in payload:  # the question has been understood
                announced = True
                if route_after_understanding(payload) == "agent":
                    yield ("status", "Working on your question…")

    if final_state is None:
        raise RuntimeError("The chat graph finished without producing a state")
    yield ("final", _finish(final_state, initial_state["start_time"]))
