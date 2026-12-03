/** Pure formatting helpers (ported from utils/formatting.py). */
import type { ChatMessage, Meeting, Turn } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function parseUtc(value: string): Date | null {
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
  const d = new Date(hasZone || !/T|\d:\d/.test(value) ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** '27 Nov 2026, 14:05 UTC', or an em dash when unknown. */
export function formatMeetingDate(value?: string | null): string {
  if (!value) return "—";
  const d = parseUtc(value);
  if (!d) return String(value);
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** '27 Nov 2026', or an em dash. */
export const shortDate = (value?: string | null) => formatMeetingDate(value).split(", ")[0];

/** Seconds -> MM:SS (or H:MM:SS). */
export function formatTimestamp(seconds?: number | null): string {
  const total = Math.trunc(Number(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Relative time like '3 min ago' (for live status lines). */
export function timeAgo(value?: string | null): string {
  const d = value ? parseUtc(value) : null;
  if (!d) return "";
  const secs = Math.round((Date.now() - d.getTime()) / 1000);
  if (secs < 45) return "just now";
  if (secs < 3600) return `${Math.round(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)} h ago`;
  return `${Math.round(secs / 86400)} d ago`;
}

export const meetingTitle = (m: Pick<Meeting, "id" | "title">) => (m.title || "").trim() || m.id;

export function mergeProjects(...groups: Iterable<string | null | undefined>[]): string[] {
  const set = new Set<string>();
  for (const g of groups) for (const p of g) if (p && p.trim()) set.add(p.trim());
  return [...set].sort();
}

/** Seconds spoken per speaker, descending. */
export function speakerTalkTime(turns: Turn[]): [string, number][] {
  const totals = new Map<string, number>();
  for (const t of turns) {
    const spk = t.speaker_name || "Unknown";
    const dur = Number(t.end_time || 0) - Number(t.start_time || 0);
    totals.set(spk, (totals.get(spk) || 0) + Math.max(dur, 0));
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
}

const AVATAR_COLORS = ["#6366F1", "#0EA5E9", "#10B981", "#F59E0B", "#EC4899", "#8B5CF6", "#14B8A6", "#EF4444"];
/** Stable colour per speaker name. */
export function speakerColor(name: string): string {
  let sum = 0;
  for (const c of name) sum += c.codePointAt(0) || 0;
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

export function transcriptToMarkdown(meeting: Meeting, turns: Turn[]): string {
  const lines = [`# ${meeting.title || meeting.id}`, ""];
  if (meeting.project_id) lines.push(`**Project:** ${meeting.project_id}`, "");
  if ((meeting.summary || "").trim()) lines.push("## Summary", meeting.summary!.trim(), "");
  lines.push("## Transcript");
  for (const t of turns) {
    lines.push(`**[${formatTimestamp(t.start_time)}] ${t.speaker_name || "Unknown"}:** ${t.text || ""}`, "");
  }
  return lines.join("\n");
}

export function chatToMarkdown(messages: ChatMessage[]): string {
  const lines = ["# Meeting Intelligence conversation", ""];
  for (const msg of messages) {
    if (msg.role === "user") {
      lines.push(`**You:** ${msg.content}`, "");
      continue;
    }
    lines.push(`**Assistant:** ${msg.content}`, "");
    (msg.citations || []).forEach((c, i) => {
      const who = c.citation_type === "meeting" ? c.meeting_title : c.speaker;
      const line = `> [${i + 1}] ${who || c.meeting_id || "Unknown"} @ ${formatTimestamp(c.start_time)}: ${c.exact_raw_text || ""}`;
      lines.push(line.replace(/[: ]+$/, ""));
    });
    lines.push("");
  }
  return lines.join("\n");
}

export function downloadText(filename: string, text: string, mime = "text/markdown"): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
