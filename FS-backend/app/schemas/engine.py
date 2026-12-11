"""
The FS-AI-Engine `POST /api/v1/transcript/process-full` reply, as far as the backend uses it.
The engine is a separate repository: a field renamed or removed there must be changed here too.
Extra fields in the reply are ignored.
"""

from pydantic import BaseModel, Field

from ..core.database import EMBEDDING_DIM


class EngineTurn(BaseModel):
    turn_id: str
    turn_number: int
    speaker_id: str
    speaker_name: str
    text: str
    start_time: float
    end_time: float
    duration: float
    sentence_indices: list[int]
    is_question: bool
    is_commitment: bool
    is_blocker: bool
    signals: list[str]
    embedding: list[float] = Field(min_length=EMBEDDING_DIM, max_length=EMBEDDING_DIM)


class EngineTopic(BaseModel):
    segment_index: int
    title: str
    topic_summary: str
    start_time: float
    end_time: float


class EngineSummary(BaseModel):
    overview: str


class EngineReply(BaseModel):
    level1_turns: list[EngineTurn]
    level2_segments: list[EngineTopic]
    level3_summary: EngineSummary
