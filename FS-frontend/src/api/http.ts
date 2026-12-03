/**
 * One backend call with the shared rules: bearer token, 401 = session expired, every other error returned as
 * the backend's message (429, 413, 422, 409, 403, 503 never log the user out). Calls never throw.
 */
import { config } from "../lib/config";
import type { ApiResult } from "../lib/types";

let token: string | null = null;
let onUnauthorized: () => void = () => {};

export const getToken = () => token;
export const setToken = (t: string | null) => { token = t; };
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };
export const expireSession = () => onUnauthorized();

/** Readable message from an API error body (string or validation-error list). */
export function errorDetail(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => String((d as { msg?: string })?.msg ?? d).replace(/^Value error, /, "")).join("; ");
  }
  if (detail !== undefined && detail !== null) return String(detail);
  return fallback;
}

export const apiUrl = (path: string) => `${config.apiBase}/api/v1${path}`;

export function authHeaders(t: string | null = token): Record<string, string> {
  return t ? { Authorization: `Bearer ${t}` } : {};
}

interface CallOptions {
  json?: unknown;
  timeoutMs?: number;
  /** Token to send instead of the current one (session restore). */
  token?: string | null;
  /** Leave a 401 to the caller instead of expiring the session. */
  ignore401?: boolean;
}

export async function call<T = unknown>(method: string, path: string, opts: CallOptions = {}): Promise<ApiResult<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(config.requestTimeoutMs, opts.timeoutMs ?? 20_000));
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      method,
      signal: ctrl.signal,
      headers: {
        ...(opts.json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...authHeaders(opts.token === undefined ? token : opts.token),
      },
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
    });
  } catch {
    return { success: false, status_code: null, error: "Cannot reach the backend. Try again in a moment." };
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (res.status === 401 && !opts.ignore401) onUnauthorized();
  if (res.ok) return { success: true, status_code: res.status, data: body as T };
  return { success: false, status_code: res.status, error: errorDetail(body, text || res.statusText) };
}
