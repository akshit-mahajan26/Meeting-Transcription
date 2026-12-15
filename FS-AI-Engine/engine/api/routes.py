import logging

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from ..core.config import Settings, get_settings
from ..models.schemas import (
    HierarchicalPipelineResult,
    NormalizationResult,
    RawTranscriptPayload,
)
from ..services.embedding_service import EmbeddingRateLimitError, EmbeddingService, EmbeddingServiceError
from ..services.normalizer import SpeakerNormalizer
from ..services.pipeline_service import run_pipeline
from ..services.segmenter import TopicSegmenter
from ..services.signal_tagger import SignalTagger
from ..services.summarizer import MeetingSummarizer

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/transcript", tags=["transcript"])


# ==============================================================================
# Dependency Providers
# ==============================================================================

def get_embedding_service(settings: Settings = Depends(get_settings)) -> EmbeddingService:
    return EmbeddingService(config=settings)


def get_normalizer() -> SpeakerNormalizer:
    return SpeakerNormalizer()




def get_signal_tagger() -> SignalTagger:
    return SignalTagger()


def get_topic_segmenter(settings: Settings = Depends(get_settings)) -> TopicSegmenter:
    return TopicSegmenter(settings=settings)


def get_meeting_summarizer(settings: Settings = Depends(get_settings)) -> MeetingSummarizer:
    return MeetingSummarizer(settings=settings)




# ==============================================================================
# Phase 1 Endpoints (Enhanced with signal detection)
# ==============================================================================

@router.post(
    "/normalize",
    response_model=NormalizationResult,
    status_code=status.HTTP_200_OK,
    summary="Normalize raw transcript sentences into Level 1 turns",
    description="Merges consecutive utterances by the same speaker, assigns deterministic turn IDs, and tags conversational signals.",
)
def normalize_transcript(
    payload: RawTranscriptPayload,
    normalizer: SpeakerNormalizer = Depends(get_normalizer),
    tagger: SignalTagger = Depends(get_signal_tagger),
) -> NormalizationResult:
    """Thin handler delegating transcript normalization to SpeakerNormalizer service."""
    result = normalizer.normalize(payload)
    # Tag Level 1 turns with signal flags
    tagged_turns = tagger.tag_turns(result.turns)
    result.turns = tagged_turns
    return result




# ==============================================================================
# Phase 2 Endpoints: Full Hierarchical Intelligence Pipeline
# ==============================================================================

@router.post(
    "/process-full",
    response_model=HierarchicalPipelineResult,
    status_code=status.HTTP_200_OK,
    summary="Execute full Phase 2 hierarchical intelligence pipeline",
    description="Executes Level 1 normalization & tagging, embedding generation, Level 2 topic segmentation, and Level 3 grounded intelligence synthesis.",
)
async def process_full_pipeline(
    payload: RawTranscriptPayload,
    normalizer: SpeakerNormalizer = Depends(get_normalizer),
    tagger: SignalTagger = Depends(get_signal_tagger),
    segmenter: TopicSegmenter = Depends(get_topic_segmenter),
    summarizer: MeetingSummarizer = Depends(get_meeting_summarizer),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
) -> HierarchicalPipelineResult:
    """Thin handler: the steps are in services/pipeline_service.py."""
    try:
        return await run_pipeline(
            payload,
            normalizer=normalizer,
            tagger=tagger,
            segmenter=segmenter,
            summarizer=summarizer,
            embedding_service=embedding_service,
        )
    except EmbeddingServiceError as exc:
        # FS-backend reads `code` to record the failure as an embedding failure
        logger.error(f"Embedding failed for meeting '{payload.meeting_id}': {exc}")
        code = "embedding_rate_limited" if isinstance(exc, EmbeddingRateLimitError) else "embedding_failed"
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={"code": code, "message": "Creating embeddings failed."},
        ) from exc


class EmbedTextsRequest(BaseModel):
    texts: list[str]


class EmbedTextsResponse(BaseModel):
    embeddings: list[list[float]]
    dimensions: int


@router.post(
    "/embed",
    response_model=EmbedTextsResponse,
    status_code=status.HTTP_200_OK,
    summary="Batch generate vector embeddings",
    description="Generates 1536-dimensional vector embeddings for provided texts via Gemini.",
)
async def embed_texts_endpoint(
    request: EmbedTextsRequest,
    embedding_service: EmbeddingService = Depends(get_embedding_service),
) -> EmbedTextsResponse:
    vectors = await embedding_service.generate_embeddings(request.texts)
    dims = len(vectors[0]) if vectors else embedding_service.dimensions
    return EmbedTextsResponse(embeddings=vectors, dimensions=dims)
