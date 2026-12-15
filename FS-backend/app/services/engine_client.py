"""HTTP call from the ingestion pipeline to FS-AI-Engine: retries, error kinds and reply validation."""

import asyncio
import logging
from typing import Any

import httpx
from pydantic import ValidationError

from ..schemas.engine import EngineReply
from .ingestion_failures import PipelineOrchestratorError

logger = logging.getLogger(__name__)


def _error_code(resp: httpx.Response) -> str | None:
    """The `detail.code` of an engine error body, if it has one."""
    try:
        return resp.json()["detail"]["code"]
    except (ValueError, KeyError, TypeError):
        return None


def _parse_reply(resp: httpx.Response) -> EngineReply:
    try:
        return EngineReply.model_validate_json(resp.content)
    except ValidationError as exc:
        # Field paths and messages only: the input values are meeting content and must not reach the log
        problems = "; ".join(
            f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors(include_input=False)[:5]
        )
        raise PipelineOrchestratorError(
            f"FS-AI-Engine reply does not match the expected format ({exc.error_count()} errors): {problems}",
            kind="unknown",
        ) from exc


async def process_transcript(
    base_url: str,
    headers: dict[str, str],
    payload: dict[str, Any],
    timeout_sec: float,
    max_retries: int = 3,
    initial_backoff: float = 1.0,
) -> EngineReply:
    """Sends a transcript to the engine. Network errors and 5xx answers are retried with exponential backoff."""
    url = f"{base_url}/api/v1/transcript/process-full"
    timeout = httpx.Timeout(connect=15.0, read=timeout_sec, write=30.0, pool=30.0)
    backoff = initial_backoff

    for attempt in range(1, max_retries + 1):
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                resp = await client.post(url, json=payload, headers=headers)
        except httpx.RequestError as exc:  # includes timeouts
            timed_out = isinstance(exc, httpx.TimeoutException)
            problem = f"Timeout ({timeout_sec}s exceeded)" if timed_out else str(exc)
            failure = PipelineOrchestratorError(
                f"Failed to communicate with FS-AI-Engine after {max_retries} attempts: {problem}",
                kind="timeout" if timed_out else "engine_unavailable",
            )
        else:
            if resp.status_code in (200, 201):
                return _parse_reply(resp)
            if resp.status_code < 500:
                raise PipelineOrchestratorError(
                    f"FS-AI-Engine rejected payload (HTTP {resp.status_code}): {resp.text}", kind="engine_rejected"
                )
            problem = f"HTTP {resp.status_code}"
            code = _error_code(resp)
            if code == "embedding_rate_limited":  # running the whole pipeline again now would only use more quota
                raise PipelineOrchestratorError("The embedding provider rate limit was reached.", kind="embedding_failed")
            failure = PipelineOrchestratorError(
                f"FS-AI-Engine returned {problem} on all {max_retries} attempts.",
                kind="embedding_failed" if code == "embedding_failed" else "engine_unavailable",
            )

        if attempt == max_retries:
            raise failure
        logger.warning(f"FS-AI-Engine attempt {attempt}/{max_retries} failed: {problem}. Retrying in {backoff}s...")
        await asyncio.sleep(backoff)
        backoff *= 2.0

    raise ValueError("max_retries must be at least 1")
