/** Outcome messages for bulk retry / delete (ported from ui/meeting_actions.py). */
import type { ApiResult, Meeting } from "./types";
import { RETRYABLE } from "./status";

export function retryMessage(queued: number, processed: number, active: number, reconnect: number, tooSoon: number, other: string[]): string {
  const lines = [`${queued} queued for retry.`];
  if (processed) lines.push(`${processed} already processed, not retried.`);
  if (active) lines.push(`${active} already queued or processing.`);
  if (reconnect) lines.push(`${reconnect} synced meetings need Fireflies reconnected before they can be retried.`);
  if (tooSoon) lines.push(`${tooSoon} were retried less than a minute ago; try again shortly.`);
  lines.push(...other);
  return lines.join(" ");
}

export async function retryRows(rows: Meeting[], retry: (id: string) => Promise<ApiResult>): Promise<string> {
  let queued = 0, processed = 0, active = 0, reconnect = 0, tooSoon = 0;
  const other: string[] = [];
  for (const m of rows) {
    if (!RETRYABLE.has(m.ingestion_status || "")) {
      if (m.ingestion_status === "processed") processed++;
      else active++;
      continue;
    }
    const res = await retry(m.id);
    const err = (res.success ? "" : res.error || "").toLowerCase();
    if (res.success) queued++;
    else if (res.status_code === 429 || err.includes("minute")) tooSoon++;
    else if (err.includes("processed")) processed++;
    else if (err.includes("queued")) active++;
    else if (err.includes("reconnect")) reconnect++;
    else other.push(`${m.title || m.id}: ${res.error || "retry failed."}`);
  }
  return retryMessage(queued, processed, active, reconnect, tooSoon, other);
}

export function deleteMessage(deleted: number, failures: string[]): string {
  let text = `${deleted} deleted.`;
  if (failures.length) text += ` ${failures.length} failed: ${failures[0]}`;
  return text;
}

/** Deletes each row with one password; stops at the first 403 since the rest would fail the same way. */
export async function deleteRows(rows: Meeting[], password: string, del: (id: string, pw: string) => Promise<ApiResult>):
  Promise<{ deleted: number; failures: string[]; wrongPassword: boolean }> {
  let deleted = 0;
  const failures: string[] = [];
  for (const m of rows) {
    const res = await del(m.id, password);
    if (res.success) deleted++;
    else if (res.status_code === 403) return { deleted, failures, wrongPassword: true };
    else failures.push(res.error || "Delete failed.");
  }
  return { deleted, failures, wrongPassword: false };
}

export const deleteError = (res: ApiResult) =>
  res.success ? "" : res.status_code === 403 ? "Incorrect password." : res.error || "Could not delete the meeting.";

/** The most recent `maxQuestions` user questions with the answers that followed (role + text only). */
export function buildChatHistory(messages: { role: string; content: string; error?: string }[], maxQuestions = 5, maxChars = 4000) {
  if (maxQuestions <= 0) return [];
  const usable = messages.filter((m) => m.content && !m.error);
  const asked = usable.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const start = asked.length > maxQuestions ? asked[asked.length - maxQuestions] : 0;
  return usable.slice(start).map((m) => ({ role: m.role, content: m.content.slice(0, maxChars) }));
}
