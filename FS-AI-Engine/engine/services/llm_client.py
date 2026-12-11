"""Chat completions from Google Gemini, through its OpenAI-compatible endpoint."""

import asyncio
import logging
from collections.abc import Callable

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


def _log_usage(usage: object) -> None:
    """Input and cached-input token counts, to confirm that prompt caching is working."""
    if usage is None:
        return
    details = getattr(usage, "prompt_tokens_details", None)
    logger.info(
        f"[LLMClient] Tokens: input={getattr(usage, 'prompt_tokens', None)} "
        f"cached={getattr(details, 'cached_tokens', None) or 0}"
    )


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
        response_format: dict | None = None,
    ) -> str:
        """Chat completion, limited to the concurrency of its purpose ('chat' or 'ingest')."""
        extra = {"response_format": response_format} if response_format else {}
        async with _limit(purpose):
            return await self._generate_chat_completion(messages, model, max_tokens, temperature, **extra)

    async def tool_turn(
        self,
        messages: list,
        tools: list[dict],
        tool_choice: str = "auto",
        model: str | None = None,
        on_text: Callable[[str], None] | None = None,
        purpose: str = "chat",
    ) -> dict:
        """
        One agent step: the model's message as a dict, holding text or tool calls. With `on_text`, text is passed
        on as it arrives. If streaming fails, the step is generated again in one piece.
        """
        options = {"tools": tools, "tool_choice": tool_choice}
        async with _limit(purpose):
            if on_text:
                try:
                    return await self._stream_turn(messages, model, on_text, **options)
                except LLMUnavailableError:
                    raise
                except Exception as exc:
                    logger.warning(f"[LLMClient] Streaming failed, generating in one piece: {exc}")
            message = await self._message(messages, model, 4096, 0.2, **options)
            return message.model_dump(exclude_none=True)

    async def _stream_turn(self, messages: list, model: str | None, on_text: Callable[[str], None], **options) -> dict:
        """Collects a streamed step. Extra provider fields on tool calls are kept: Gemini needs them echoed back."""
        stream = await self._create(messages, model, 4096, 0.2, stream=True, stream_options={"include_usage": True}, **options)
        text, calls, extra, usage = [], [], {}, None
        async for chunk in stream:
            usage = getattr(chunk, "usage", None) or usage
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta.model_dump(exclude_none=True)
            if content := delta.pop("content", None):
                text.append(content)
                on_text(content)
            originals = getattr(chunk.choices[0].delta, "tool_calls", None) or []
            for position, part in enumerate(delta.pop("tool_calls", None) or []):
                part.pop("index", None)
                function = part.pop("function", None) or {}
                if not calls or (part.get("id") and part["id"] != calls[-1].get("id")):
                    calls.append({"type": "function", "function": {"name": "", "arguments": ""}})
                calls[-1].update(part)
                calls[-1]["function"]["name"] = function.get("name") or calls[-1]["function"]["name"]
                calls[-1]["function"]["arguments"] += function.get("arguments") or ""
                # Gemini omits the position, and the LangSmith wrapper crashes at the end of the stream without it
                if position < len(originals) and originals[position].index is None:
                    originals[position].index = len(calls) - 1
            delta.pop("role", None)
            extra.update(delta)
        _log_usage(usage)
        if not text and not calls:
            raise LLMUnavailableError("Gemini returned no answer.")
        message = {"role": "assistant", **extra}
        if text:
            message["content"] = "".join(text)
        if calls:
            message["tool_calls"] = calls
        return message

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
        self, messages: list[dict[str, str]], model: str | None, max_tokens: int, temperature: float, **extra
    ) -> str:
        message = await self._message(messages, model, max_tokens, temperature, **extra)
        return (message.content or "").strip()

    async def _message(self, messages: list, model: str | None, max_tokens: int, temperature: float, **extra):
        try:
            response = await self._create(messages, model, max_tokens, temperature, **extra)
        except LLMUnavailableError:
            raise
        except Exception as exc:
            raise LLMUnavailableError(f"Gemini call failed: {exc}") from exc
        _log_usage(getattr(response, "usage", None))
        if not response.choices:
            raise LLMUnavailableError("Gemini returned no answer.")
        return response.choices[0].message

    def _normalize_model(self, model: str | None) -> str:
        """The model name the Gemini endpoint accepts (provider prefixes stripped)."""
        return (model or self.default_model).removeprefix("google/").removeprefix("gemini/")


llm_client_instance = LLMClient()


def get_llm_client() -> LLMClient:
    """The process-wide client."""
    return llm_client_instance
