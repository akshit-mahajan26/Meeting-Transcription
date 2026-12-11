"""
FS-AI-Engine/graphs/chat_query.py
=================================
The state carried through the chat graph.
"""

from __future__ import annotations

from typing import Any, TypedDict


class ChatState(TypedDict, total=False):
    # the request: project_id, meeting_id and speaker are the user's selection and are never changed
    query: str  # replaced by the clear, complete question once it is understood
    user_id: str
    project_id: str | None
    meeting_id: str | None
    speaker: str | None
    history: list[dict[str, str]]  # recent conversation turns, oldest first
    # the account's records
    available_meetings: list[dict[str, Any]] | None  # only those the tools returned, for citations
    available_projects: list[dict[str, Any]] | None
    # understanding
    query_intent: str  # question, smalltalk, off_topic or injection
    needs: str  # what is required to answer
    response_depth: str  # "concise" or "explanatory"
    # transcript search
    meeting_ids: list[str] | None  # meetings one search is limited to
    speakers: list[str] | None  # speakers one search prefers
    query_embedding: list[float]
    embedding_failed: bool
    retrieved_chunks: list[dict[str, Any]]
    # the result
    answer: str
    used_sources: list[int] | None  # excerpt numbers the model reports relying on (None = not reported)
    citations: list[dict[str, Any]]
    citations_count: int
    provenance_verified: bool
    agent_tools: list[str]  # tools the agent called, in order
    reasoning: str
    routing_mode: str
    llm_model_used: str
    latency_ms: float
    start_time: float
