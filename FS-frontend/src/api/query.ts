/** POST /query and its streaming variant /query/stream (server-sent events). */
import { config } from "../lib/config";
import type { ChatMessage, Citation } from "../lib/types";
import { authHeaders, errorDetail, expireSession } from "./http";
import { SseParser } from "./sse";

export interface QueryScope { meetingId?: string | null; projectId?: string | null; speaker?: string | null }
export interface StreamHandlers { onStatus?: (message: string) => void; onToken?: (text: string) => void; signal?: AbortSignal }

type Answer = Omit<ChatMessage, "id">;

const url = (stream: boolean) => `${config.apiBase}${config.queryEndpoint}${stream ? "/stream" : ""}`;

function payload(prompt: string, scope: QueryScope, history: { role: string; content: string }[]) {
  return {
    query: prompt.trim(),
    project_id: scope.projectId || null,
    speaker: scope.speaker || null,
    meeting_id: scope.meetingId || null,
    history,
  };
}

function answerFrom(data: Record<string, unknown>): Answer {
  return {
    role: "assistant",
    content: String(data.answer ?? "No response synthesized."),
    citations: (data.citations as Citation[]) ?? [],
    routing_mode: data.routing_mode as string | undefined,
    routing_reasoning: String(data.routing_reasoning ?? ""),
    llm_model_used: data.llm_model_used as string | undefined,
  };
}

const failure = (error: string, content = ""): Answer => ({ role: "assistant", error, content, citations: [] });

async function post(stream: boolean, body: unknown, signal?: AbortSignal): Promise<Response | Answer> {
  try {
    const res = await fetch(url(stream), {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    });
    if (res.ok) return res;
    if (res.status === 401) expireSession();
    const text = await res.text();
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { /* plain text */ }
    const detail = errorDetail(parsed, text);
    return { ...failure(`Backend Error (HTTP ${res.status}): ${detail}`), routing_mode: `HTTP_${res.status}` };
  } catch (e) {
    if ((e as Error).name === "AbortError") return failure("Stopped.");
    return failure("Cannot reach the backend. Please make sure it is running.");
  }
}

export async function ask(prompt: string, scope: QueryScope, history: { role: string; content: string }[], signal?: AbortSignal): Promise<Answer> {
  const res = await post(false, payload(prompt, scope, history), signal);
  if (!(res instanceof Response)) return { ...res, routing_mode: undefined };
  return answerFrom(await res.json());
}

/** Streams the answer through the handlers and resolves to the finished message (the `final` event is canonical). */
export async function askStreaming(prompt: string, scope: QueryScope, history: { role: string; content: string }[], h: StreamHandlers = {}): Promise<Answer> {
  const res = await post(true, payload(prompt, scope, history), h.signal);
  if (!(res instanceof Response)) {
    // A backend without the streaming endpoint: fall back to the plain request.
    if (res.routing_mode === "HTTP_404" || res.routing_mode === "HTTP_405") return ask(prompt, scope, history, h.signal);
    return { ...res, routing_mode: undefined };
  }
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SseParser();
  let streamed = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      const events = done ? parser.end() : parser.push(value);
      for (const { event, data } of events) {
        if (event === "status") h.onStatus?.(String(data.message ?? ""));
        else if (event === "token") { streamed += String(data.text ?? ""); h.onToken?.(String(data.text ?? "")); }
        else if (event === "final") return answerFrom(data);
        else if (event === "error") {
          const message = String(data.message ?? "The answer could not be completed.");
          return failure(message, streamed);
        }
      }
      if (done) break;
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return failure("Stopped.", streamed);
    return failure("The connection was interrupted. Please try again.", streamed);
  }
  return failure("The answer was interrupted before it was complete. Please try again.", streamed);
}
