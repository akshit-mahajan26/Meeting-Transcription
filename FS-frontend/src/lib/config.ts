/** Build-time settings (Vite env). The API is same-origin by default: /api is proxied to the backend. */
const env = import.meta.env;

const bool = (v: string | undefined, fallback: boolean) => (v === undefined || v === "" ? fallback : v === "true");

export const config = {
  apiBase: (env.VITE_API_URL ?? "").replace(/\/+$/, ""),
  queryEndpoint: env.VITE_QUERY_ENDPOINT || "/api/v1/query",
  requestTimeoutMs: Number(env.VITE_REQUEST_TIMEOUT || 120) * 1000,
  streamResponses: bool(env.VITE_STREAM_RESPONSES, true),
  historyMessageMaxChars: Number(env.VITE_HISTORY_MESSAGE_MAX_CHARS || 4000),
  sessionCookiePersistent: bool(env.VITE_SESSION_COOKIE_PERSISTENT, false),
};
