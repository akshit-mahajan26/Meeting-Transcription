"""
The ingestion pipeline behind POST /api/v1/transcript/process-full:
normalize -> tag signals -> embed turns and segment topics (concurrently) -> summarize.
"""

import asyncio

from ..models.schemas import HierarchicalPipelineResult, RawTranscriptPayload
from .embedding_service import EmbeddingService
from .normalizer import SpeakerNormalizer
from .segmenter import TopicSegmenter
from .signal_tagger import SignalTagger
from .summarizer import MeetingSummarizer


def _has_native_summary(summary: dict | str | None) -> bool:
    """True if Fireflies supplied a usable summary (the backend stores that instead of the engine's overview)."""
    if isinstance(summary, dict):
        return any(str(summary.get(k) or "").strip() for k in ("overview", "shorthand_bullet", "bullet_gist", "gist"))
    return bool(isinstance(summary, str) and summary.strip())


def _fmt_ts(sec: float) -> str:
    s = max(0, round(float(sec or 0.0)))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


async def run_pipeline(
    payload: RawTranscriptPayload,
    *,
    normalizer: SpeakerNormalizer,
    tagger: SignalTagger,
    segmenter: TopicSegmenter,
    summarizer: MeetingSummarizer,
    embedding_service: EmbeddingService,
) -> HierarchicalPipelineResult:
    """Raises EmbeddingServiceError if the turns cannot be embedded: such a meeting would not be searchable."""
    # 1. Level 1 Normalization
    norm_result = normalizer.normalize(payload)

    # 2. Level 1 Signal Tagging
    tagged_turns = tagger.tag_turns(norm_result.turns)

    # 3 & 4. Concurrent Level 1 Embedding Generation & Level 2 Topic Segmentation
    async def _embed_turns():
        if not tagged_turns:
            return
        turn_texts = [
            f"[{_fmt_ts(t.start_time)}] {t.speaker_name}: {t.text}"
            for t in tagged_turns
        ]
        vectors = await embedding_service.generate_embeddings(turn_texts)
        for turn, vec in zip(tagged_turns, vectors, strict=True):
            turn.embedding = vec

    _, segments = await asyncio.gather(
        _embed_turns(),
        segmenter.segment_transcript_async(
            meeting_id=payload.meeting_id,
            turns=tagged_turns,
        ),
    )

    # 5. Level 3 Meeting Intelligence Extraction (blocking HTTP call: run it in a thread so the event loop stays free)
    summary = await asyncio.to_thread(
        summarizer.generate_intelligence,
        meeting_id=payload.meeting_id,
        turns=tagged_turns,
        segments=segments,
        title=payload.title,
        write_overview=not _has_native_summary(payload.summary),
    )

    stats = {
        "raw_sentences_count": len(payload.sentences),
        "level1_turns_count": len(tagged_turns),
        "level2_segments_count": len(segments),
        "decisions_count": len(summary.decisions),
        "commitments_count": len(summary.commitments),
        "blockers_count": len(summary.blockers),
    }

    return HierarchicalPipelineResult(
        meeting_id=payload.meeting_id,
        title=payload.title,
        level1_turns=tagged_turns,
        level2_segments=segments,
        level3_summary=summary,
        stats=stats,
    )
