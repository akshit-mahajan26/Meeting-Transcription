/** Ingestion status groups, labels and tones (ported from ui/ingestion_status.py and ui/components.py). */
import { formatMeetingDate } from "./format";
import type { Meeting } from "./types";

export type Group = "processed" | "queued" | "processing" | "retrying" | "needs_attention";
export type Tone = "good" | "neutral" | "accent" | "warn" | "bad";

export const STATUS_LABELS: Record<Group, string> = {
  processed: "Processed", processing: "Processing", queued: "Queued",
  retrying: "Retrying", needs_attention: "Needs attention",
};
export const RETRYABLE = new Set(["retrying", "retries_stopped", "skipped"]);
export const TILES: Group[] = ["processed", "queued", "processing", "retrying", "needs_attention"];
export const SOURCES: Record<string, string> = { link: "Link", fireflies_sync: "Fireflies" };
export const GROUP_TONE: Record<Group, Tone> = {
  processed: "good", queued: "neutral", processing: "accent", retrying: "warn", needs_attention: "bad",
};

/** Failed meetings with retries open are 'retrying', other failed ones 'needs_attention'. */
export function groupOf(m: Meeting): string {
  const s = m.ingestion_status || "";
  if (s === "retrying") return "retrying";
  return RETRYABLE.has(s) ? "needs_attention" : s;
}

export function statusText(m: Meeting): string {
  const s = m.ingestion_status || "";
  if (RETRYABLE.has(s) && m.status_label) return m.status_label;
  if (s === "retrying") return `Failed, retrying until ${formatMeetingDate(m.retry_until)}`;
  if (s === "retries_stopped") return "Failed, retries stopped";
  if (s === "skipped") return "Skipped, not available in Fireflies";
  return STATUS_LABELS[s as Group] ?? (s || "—");
}

export const reasonText = (m: Meeting) => (m.status === "FAILED" ? (m.summary || "").trim() : "");
export const nextStepText = (m: Meeting) => (m.status === "FAILED" ? (m.next_step || "").trim() : "");
export const sourceLabel = (m: Meeting) => SOURCES[m.source || "link"] ?? "Link";
export const toneOf = (m: Meeting): Tone => GROUP_TONE[groupOf(m) as Group] ?? "neutral";

export function countByStatus(meetings: Meeting[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const m of meetings) {
    const g = groupOf(m);
    counts[g] = (counts[g] || 0) + 1;
  }
  return counts;
}

const byUpdatedDesc = (a: Meeting, b: Meeting) => (b.updated_at || "").localeCompare(a.updated_at || "");

/** Filter by status label ('All' or a label) and source label ('All', 'Link', 'Fireflies'), newest update first. */
export function filterRows(meetings: Meeting[], status: string, source: string): Meeting[] {
  return meetings
    .filter((m) => (status === "All" || STATUS_LABELS[groupOf(m) as Group] === status)
      && (source === "All" || sourceLabel(m) === source))
    .sort(byUpdatedDesc);
}

/** FAILED meetings: the ones needing the user's action first, then newest update first. */
export function failedMeetings(meetings: Meeting[]): Meeting[] {
  const failed = meetings.filter((m) => m.status === "FAILED").sort(byUpdatedDesc);
  const attention = (m: Meeting) => (groupOf(m) !== "needs_attention" ? 1 : 0);
  return failed.sort((a, b) => attention(a) - attention(b)); // stable: keeps date order inside groups
}

export const isBusy = (meetings: Meeting[]) => meetings.some((m) => ["queued", "processing"].includes(groupOf(m)));

/** Library project filter: 'All projects', 'No project', or a project name. */
export function filterByProject(meetings: Meeting[], project: string): Meeting[] {
  if (project === "All projects") return meetings;
  if (project === "No project") return meetings.filter((m) => !m.project_id);
  return meetings.filter((m) => m.project_id === project);
}
