import asyncio
import hashlib
import logging
from typing import Any

from ..core.config import Settings, get_settings
from ..schemas.engine import EngineReply
from .engine_client import process_transcript
from .ingestion_failures import EmptyTranscript
from .orchestrator_persistence import check_idempotency, save_meeting

logger = logging.getLogger(__name__)


def _engine_sentences(sentences: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Fireflies sentences in the shape the engine's request schema expects (speaker_id is always a string)."""
    return [
        {
            "index": int(s.get("index", 0)),
            "speaker_name": str(s.get("speaker_name") or "Unknown"),
            "speaker_id": str(s.get("speaker_id") if s.get("speaker_id") is not None else "0"),
            "text": str(s.get("text") or ""),
            "raw_text": str(s.get("raw_text") or s.get("text") or ""),
            "start_time": float(s.get("start_time") or 0.0),
            "end_time": float(s.get("end_time") or 0.0),
        }
        for s in sentences
    ]


def _pick_summary(native: dict[str, Any] | str | None, engine_overview: str) -> str:
    """The Fireflies summary when it has one, otherwise the engine's overview."""
    text = ""
    if isinstance(native, dict):
        text = (
            native.get("overview") or native.get("shorthand_bullet")
            or native.get("bullet_gist") or native.get("gist") or ""
        ).strip()
    elif isinstance(native, str):
        text = native.strip()
    return text or engine_overview.strip()


class BackendPipelineOrchestrator:
    """
    Background ingestion of one transcript: idempotency check, FS-AI-Engine call (engine_client),
    then one transaction writing projects -> meetings -> meeting_topics -> speaker_turns (orchestrator_persistence).
    """

    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        ai_base = (self.settings.ai_engine_url or "").rstrip("/")
        ai_base = ai_base.removesuffix("/api/v1")
        self.ai_engine_url = ai_base
        self.engine_headers = {"X-Internal-Api-Key": self.settings.engine_api_key}

    @staticmethod
    def compute_transcript_hash(sentences: list[dict[str, Any]]) -> str:
        """Compute SHA-256 hash of transcript text content for idempotency detection."""
        hasher = hashlib.sha256()
        for s in sentences:
            spk = str(s.get("speaker_name", ""))
            txt = str(s.get("text", "")).strip()
            line = f"{spk}:{txt}\n"
            hasher.update(line.encode("utf-8"))
        return hasher.hexdigest()

    async def _dispatch_to_ai_engine(self, payload: dict[str, Any]) -> EngineReply:
        timeout_sec = float(getattr(self.settings, "ai_engine_timeout_seconds", 300.0))
        return await process_transcript(self.ai_engine_url, self.engine_headers, payload, timeout_sec)

    async def orchestrate_meeting_ingestion(
        self,
        transcript_dict: dict[str, Any],
        user_id: str,
        project_id: str | None = None,
        custom_title: str | None = None,
        source: str = "link",
    ) -> dict[str, Any]:
        """Full ingestion: idempotency check, AI Engine dispatch, embeddings, atomic 4-tier persistence."""

        meeting_id = str(transcript_dict.get("id"))
        title = (custom_title or transcript_dict.get("title") or f"Meeting {meeting_id}")[:255]  # meetings.title is 255 characters
        date_str = transcript_dict.get("date")
        duration = float(transcript_dict.get("duration") or 0.0)
        sentences = transcript_dict.get("sentences", []) or []

        logger.info(f"Starting pipeline orchestration for meeting '{meeting_id}' ({len(sentences)} sentences)...")

        # 1. Compute Content Hash for Idempotency
        content_hash = self.compute_transcript_hash(sentences)

        # 2. Check Database for Idempotency Hit (sync DB work runs off the event loop)
        hit = await asyncio.to_thread(check_idempotency, user_id, meeting_id, content_hash, source)
        if hit is not None:
            return hit

        # 2b. A transcript with no text is never sent to the engine
        if not any(str(s.get("text") or "").strip() for s in sentences):
            raise EmptyTranscript(f"Transcript '{meeting_id}' has no sentence with text.", content_hash=content_hash)

        # 3. Dispatch to FS-AI-Engine via HTTP
        reply = await self._dispatch_to_ai_engine({
            "meeting_id": meeting_id, "title": title, "date": date_str, "duration": duration,
            "summary": transcript_dict.get("summary"), "sentences": _engine_sentences(sentences),
        })

        # 4. Atomic database write (sync DB work runs off the event loop)
        return await asyncio.to_thread(
            save_meeting,
            reply,
            user_id=user_id,
            meeting_id=meeting_id,
            project_id=project_id,
            title=title,
            summary_text=_pick_summary(transcript_dict.get("summary"), reply.level3_summary.overview),
            content_hash=content_hash,
            date_str=date_str,
            duration=duration,
            source=source,
        )


backend_pipeline_orchestrator = BackendPipelineOrchestrator()

def get_backend_pipeline_orchestrator() -> BackendPipelineOrchestrator:
    return backend_pipeline_orchestrator
