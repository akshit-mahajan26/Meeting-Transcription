"""Synchronous database helpers for the pipeline orchestrator (run via asyncio.to_thread)."""

import json
import logging
import uuid
from typing import Any

from sqlalchemy.orm import Session

from ..core.database import MeetingModel, MeetingTopicModel, SessionLocal, SpeakerTurnModel
from ..schemas.engine import EngineReply, EngineTopic, EngineTurn
from .ingestion_failures import PipelineOrchestratorError
from .ownership import claim_project, get_owned_meeting

logger = logging.getLogger(__name__)


def check_idempotency(user_id: str, meeting_id: str, content_hash: str, source: str) -> dict[str, Any] | None:
    """Returns the result for an unchanged PROCESSED meeting, else None.
    A link request also marks the meeting as link-owned and clears its purge date, on this early path too."""
    db = SessionLocal()
    try:
        existing = get_owned_meeting(db, user_id, meeting_id)
        if existing and source == "link" and (existing.source != "link" or existing.purge_at is not None):
            existing.source = "link"
            existing.purge_at = None
            db.commit()
        if existing and existing.content_hash == content_hash and existing.status == "PROCESSED":
            logger.info(f"Idempotency hit for meeting '{meeting_id}' (content_hash: {content_hash[:8]}). Skipping re-processing.")
            return {
                "status": "success",
                "meeting_id": meeting_id,
                "is_idempotent_hit": True,
                "title": existing.title,
                "total_turns": len(existing.turns) if existing.turns else 0,
                "total_topics": len(existing.topics) if existing.topics else 0,
            }
        return None
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _fmt_ts(sec: float) -> str:
    s = max(0, round(sec))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def _upsert_meeting(
    db: Session, *, user_id: str, meeting_id: str, project_id: str | None, title: str, summary_text: str,
    content_hash: str, date_str: str | None, duration: float, source: str,
) -> MeetingModel:
    """Creates the meeting row, or updates it and drops its old topics and turns."""
    # Tier 2: Meeting
    meeting = get_owned_meeting(db, user_id, meeting_id)
    if not meeting:
        meeting = MeetingModel(
            id=meeting_id,
            user_id=user_id,
            project_id=project_id,
            title=title,
            summary=summary_text,
            content_hash=content_hash,
            date=date_str,
            duration=duration,
            status="PROCESSED",
            source=source,
        )
        db.add(meeting)
        db.flush()
    else:
        # A QUEUED placeholder or a retried FAILED ingestion must not keep its old summary (failure reason)
        previous_summary = None if meeting.status in ("FAILED", "QUEUED") else meeting.summary
        meeting.project_id = project_id or meeting.project_id
        meeting.title = title or meeting.title
        meeting.summary = summary_text or previous_summary
        meeting.content_hash = content_hash
        meeting.date = date_str or meeting.date
        meeting.duration = duration or meeting.duration
        meeting.status = "PROCESSED"
        if source == "link":
            meeting.source = "link"
            meeting.purge_at = None
        # Clean old topics and turns
        db.query(MeetingTopicModel).filter(MeetingTopicModel.meeting_id == meeting_id).delete()
        db.query(SpeakerTurnModel).filter(SpeakerTurnModel.meeting_id == meeting_id).delete()
        db.flush()

    meeting.retry_until = None
    meeting.failure_kind = None
    return meeting


def _add_topics(db: Session, user_id: str, meeting_id: str, topics: list[EngineTopic]) -> dict[int, str]:
    """Returns segment_index -> new topic row id."""
    ids: dict[int, str] = {}
    for topic in topics:
        ids[topic.segment_index] = str(uuid.uuid4())
        db.add(MeetingTopicModel(
            id=ids[topic.segment_index],
            user_id=user_id,
            meeting_id=meeting_id,
            topic_index=topic.segment_index,
            title=topic.title or f"Topic {topic.segment_index}",
            compiled_text=topic.topic_summary,
            start_time=topic.start_time,
            end_time=topic.end_time,
        ))
    return ids


def _turn_row(
    turn: EngineTurn, *, user_id: str, meeting_id: str, project_id: str | None, topic_id: str | None
) -> SpeakerTurnModel:
    return SpeakerTurnModel(
        turn_id=turn.turn_id,
        user_id=user_id,
        meeting_id=meeting_id,
        topic_id=topic_id,
        turn_number=turn.turn_number,
        speaker_id=turn.speaker_id,
        speaker_name=turn.speaker_name,
        text=turn.text.strip(),
        start_time=turn.start_time,
        end_time=turn.end_time,
        duration=turn.duration,
        is_question=turn.is_question,
        is_commitment=turn.is_commitment,
        is_blocker=turn.is_blocker,
        _sentence_indices=json.dumps(turn.sentence_indices),
        embedding=turn.embedding,
        meta_data={
            "speaker": turn.speaker_name, "timestamp": _fmt_ts(turn.start_time), "meeting_id": meeting_id,
            "project_id": str(project_id or "default-project"), "signals": turn.signals,
            "is_question": turn.is_question, "is_commitment": turn.is_commitment, "is_blocker": turn.is_blocker,
        },
    )


def save_meeting(
    reply: EngineReply, *, user_id: str, meeting_id: str, project_id: str | None, title: str, summary_text: str,
    content_hash: str, date_str: str | None, duration: float, source: str,
) -> dict[str, Any]:
    """Writes project, meeting, topics and turns in one transaction."""
    db = SessionLocal()
    try:
        if project_id:
            project_id = claim_project(db, user_id, project_id).id

        meeting = _upsert_meeting(
            db, user_id=user_id, meeting_id=meeting_id, project_id=project_id, title=title, summary_text=summary_text,
            content_hash=content_hash, date_str=date_str, duration=duration, source=source,
        )

        topic_ids = _add_topics(db, user_id, meeting_id, reply.level2_segments)
        db.flush()

        turn_rows = []
        for turn in reply.level1_turns:
            # A turn belongs to the first topic whose time window holds its start
            topic_id = next(
                (topic_ids[t.segment_index] for t in reply.level2_segments
                 if t.start_time <= turn.start_time <= t.end_time),
                None,
            )
            turn_rows.append(_turn_row(
                turn, user_id=user_id, meeting_id=meeting_id, project_id=meeting.project_id, topic_id=topic_id
            ))

        db.bulk_save_objects(turn_rows)
        db.commit()
        logger.info(
            f"Successfully persisted meeting '{meeting_id}' "
            f"({len(reply.level2_segments)} topics, {len(turn_rows)} turns) to database."
        )
        return {
            "status": "success",
            "meeting_id": meeting_id,
            "is_idempotent_hit": False,
            "title": title,
            "total_turns": len(turn_rows),
            "total_topics": len(reply.level2_segments),
        }
    except Exception as exc:
        db.rollback()
        logger.error(f"Database persistence failure for meeting '{meeting_id}': {exc}", exc_info=True)
        raise PipelineOrchestratorError(
            f"Database error saving meeting '{meeting_id}': {exc!s}", kind="database_error"
        ) from exc
    finally:
        db.close()
