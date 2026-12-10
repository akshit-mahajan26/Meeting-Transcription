"""Chat completions from Google Gemini, through its OpenAI-compatible endpoint."""

import asyncio
import logging
from collections.abc import AsyncIterator

from langsmith.wrappers import wrap_openai
from openai import AsyncOpenAI

from ..core.config import settings

logger = logging.getLogger(__name__)

# Reasoning models such as Gemini 2.5 Flash spend part of max_tokens on internal thinking, so never ask for less
MIN_MAX_TOKENS = 8192


class LLMUnavailableError(RuntimeError):
    """No answer was produced (not configured, or the call failed)."""


_semaphores: dict[str, asyncio.Semaphore] = {}


def _limit(purpose: str) -> asyncio.Semaphore:
    """Process-wide concurrency limit for LLM calls, created lazily: 'chat' or 'ingest'."""
    if purpose not in ("chat", "ingest"):
        raise ValueError(f"purpose must be 'chat' or 'ingest', got {purpose!r}")
    sem = _semaphores.get(purpose)
    if sem is None:
        size = settings.llm_chat_max_concurrency if purpose == "chat" else settings.llm_ingest_max_concurrency
        sem = _semaphores[purpose] = asyncio.Semaphore(size)
    return sem


class LLMClient:
    """Async Gemini client. Every failure raises LLMUnavailableError: an answer is never made up."""

    def __init__(self) -> None:
        self.base_url = settings.GEMINI_BASE_URL
        self.default_model = settings.LLM_MODEL_NAME
        self._client: AsyncOpenAI | None = None
        key = settings.GEMINI_API_KEY
        if key and not key.startswith("mock"):
            # wrap_openai makes every Gemini call its own LangSmith span: prompt, answer, model, tokens, latency
            self._client = wrap_openai(
                AsyncOpenAI(
                    base_url=self.base_url,
                    api_key=key,
                    max_retries=settings.llm_max_retries,
                    timeout=settings.llm_timeout_seconds,
                ),
                chat_name="Gemini chat",
            )

    async def generate_chat_completion(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        max_tokens: int = 800,
        temperature: float = 0.2,
        purpose: str = "chat",
    ) -> str:
        """Chat completion, limited to the concurrency of its purpose ('chat' or 'ingest')."""
        async with _limit(purpose):
            return await self._generate_chat_completion(messages, model, max_tokens, temperature)

    async def stream_chat_completion(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        max_tokens: int = 800,
        temperature: float = 0.2,
        purpose: str = "chat",
    ) -> AsyncIterator[str]:
        """Streaming twin of generate_chat_completion; the slot is held for the whole stream and always released."""
        async with _limit(purpose):
            inner = self._stream_chat_completion(messages, model, max_tokens, temperature)
            try:
                async for delta in inner:
                    yield delta
            finally:
                await inner.aclose()

    async def _create(self, messages, model, max_tokens, temperature, **extra):
        if self._client is None:
            raise LLMUnavailableError("GEMINI_API_KEY is not configured.")
        target = self._normalize_model(model)
        budget = max(max_tokens or MIN_MAX_TOKENS, MIN_MAX_TOKENS)
        logger.info(f"[LLMClient] Sending request to {target} via {self.base_url} (max_tokens={budget})")
        return await self._client.chat.completions.create(
            model=target, messages=messages, max_tokens=budget, temperature=temperature, **extra
        )

    async def _generate_chat_completion(
        self, messages: list[dict[str, str]], model: str | None, max_tokens: int, temperature: float
    ) -> str:
        try:
            response = await self._create(messages, model, max_tokens, temperature)
        except LLMUnavailableError:
            raise
        except Exception as exc:
            raise LLMUnavailableError(f"Gemini call failed: {exc}") from exc
        if not response.choices:
            raise LLMUnavailableError("Gemini returned no answer.")
        return (response.choices[0].message.content or "").strip()

    async def _stream_chat_completion(
        self, messages: list[dict[str, str]], model: str | None, max_tokens: int, temperature: float
    ) -> AsyncIterator[str]:
        """The completion as text deltas. A failure after some text was sent raises the provider's own error."""
        started = False
        try:
            stream = await self._create(messages, model, max_tokens, temperature, stream=True)
            async for chunk in stream:
                delta = chunk.choices[0].delta.content if chunk.choices else None
                if delta:
                    started = True
                    yield delta
        except LLMUnavailableError:
            raise
        except Exception as exc:
            if started:
                raise
            raise LLMUnavailableError(f"Gemini streaming call failed: {exc}") from exc
        if not started:
            raise LLMUnavailableError("Gemini returned no answer.")

    def _normalize_model(self, model: str | None) -> str:
        """The model name the Gemini endpoint accepts (provider prefixes stripped)."""
        return (model or self.default_model).removeprefix("google/").removeprefix("gemini/")


llm_client_instance = LLMClient()


def get_llm_client() -> LLMClient:
    """The process-wide client."""
    return llm_client_instance
