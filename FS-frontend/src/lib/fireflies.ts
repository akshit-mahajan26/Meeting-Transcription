/** Fireflies status line texts for the linked state (ported from ui/fireflies_panel.py). */
import type { FirefliesStatus } from "../api/fireflies";

/** ISO timestamp -> 'YYYY-MM-DD HH:MM UTC'. */
export function fmtDt(value?: string | null): string {
  const text = String(value ?? "");
  return text.length >= 16 ? `${text.slice(0, 10)} ${text.slice(11, 16)} UTC` : text;
}
export const fmtDate = (value?: string | null) => String(value ?? "").slice(0, 10);

export function statusLines(status: FirefliesStatus): string[] {
  if (status.sync_running) return [`Syncing… last activity ${fmtDt(status.sync_heartbeat_at)}`];
  const r = status.last_sync_result;
  if (!r || !Object.keys(r).length) return ["Not synced yet."];
  const lines: string[] = [];
  const when = fmtDt(r.finished_at);
  let counts = `${r.new_or_updated ?? 0} queued for ingestion, ${r.unchanged ?? 0} unchanged`;
  if (Number(r.skipped_other_account || 0) > 0) counts += `, ${r.skipped_other_account} skipped because another account owns the meeting`;
  if (Number(r.restored || 0) > 0) counts += `, ${r.restored} brought back`;
  if (r.outcome === "completed") lines.push(`Last synced ${when}: ${counts}.`);
  else if (r.outcome === "stopped_meeting_cap") lines.push(`Stopped after ${r.new_or_updated ?? 0} meetings (server limit). The next sync continues.`);
  else if (r.outcome === "stopped_account_error") lines.push(`${r.error || "Fireflies reported a problem with your account."} Auto-sync was turned off.`);
  else lines.push(`Last sync ${when} stopped: ${r.error || r.outcome || "unknown error"}`);
  const removed = Number(r.removed_from_fireflies || 0);
  if (r.full_sync && removed > 0) {
    lines.push(`${removed} meetings are no longer in your Fireflies account and will be deleted on ${fmtDate(status.pending_deletion?.purge_at)}.`);
  }
  return lines;
}

export function purgeDateOr7Days(status: FirefliesStatus): string {
  return fmtDate(status.pending_deletion?.purge_at) || new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
}
