import { describe, expect, it, vi } from "vitest";
import { buildChatHistory, deleteError, deleteMessage, deleteRows, retryMessage, retryRows } from "./actions";
import { statusLines } from "./fireflies";
import { chatToMarkdown, formatMeetingDate, formatTimestamp, mergeProjects, speakerTalkTime } from "./format";
import { countByStatus, filterByProject, filterRows, nextStepText, reasonText, statusText } from "./status";
import { SseParser } from "../api/sse";
import type { ApiResult, Meeting } from "./types";

const m = (id: string, s: string, kw: Partial<Meeting> = {}): Meeting =>
  ({ id, title: id, ingestion_status: s, status: s !== "processed" ? "FAILED" : "PROCESSED", ...kw });
const ok: ApiResult = { success: true, status_code: 200, data: null };
const fail = (status_code: number, error: string): ApiResult => ({ success: false, status_code, error });

describe("ingestion status", () => {
  it("status text", () => {
    expect(statusText(m("a", "queued"))).toBe("Queued");
    expect(statusText(m("a", "retries_stopped"))).toBe("Failed, retries stopped");
    expect(statusText(m("a", "skipped"))).toBe("Skipped, not available in Fireflies");
    expect(statusText(m("a", "retrying", { retry_until: "2026-12-01T10:00:00+00:00" }))).toMatch(/^Failed, retrying until 01 Dec 2026/);
  });

  it("counts, filters, reason", () => {
    const ms = [m("a", "processed", { updated_at: "1" }), m("b", "skipped", { source: "fireflies_sync", summary: "gone", updated_at: "2" }), m("c", "skipped", { updated_at: "3" })];
    expect(countByStatus(ms).needs_attention).toBe(2);
    expect(filterRows(ms, "Needs attention", "All").map((x) => x.id)).toEqual(["c", "b"]);
    expect(filterRows(ms, "All", "Fireflies").map((x) => x.id)).toEqual(["b"]);
    expect(reasonText(ms[1])).toBe("gone");
    expect(reasonText(ms[0])).toBe("");
  });

  it("failure columns and groups", () => {
    const ms = [
      m("nt", "skipped", { status_label: "No transcript", summary: "Empty", next_step: "Wait" }),
      m("kr", "retries_stopped", { status_label: "Needs action", summary: "Key bad", next_step: "Fix key" }),
      m("rt", "retrying", { status_label: "Failed, retrying until 2026-12-05 10:00 UTC", summary: "Busy" }),
      m("lg", "retries_stopped", { summary: "Old" }),
      m("ok", "processed", { next_step: "ignored" }),
    ];
    expect(statusText(ms[0])).toBe("No transcript");
    expect(nextStepText(ms[0])).toBe("Wait");
    expect(statusText(ms[2])).toBe("Failed, retrying until 2026-12-05 10:00 UTC");
    expect(statusText(ms[3])).toBe("Failed, retries stopped");
    expect(nextStepText(ms[3])).toBe("");
    expect([statusText(ms[4]), nextStepText(ms[4]), reasonText(ms[4])]).toEqual(["Processed", "", ""]);
    const c = countByStatus(ms);
    expect([c.retrying, c.needs_attention, c.processed]).toEqual([1, 3, 1]);
  });

  it("project filter", () => {
    const ms = [{ id: "1", project_id: null }, { id: "2", project_id: "A" }] as Meeting[];
    expect(filterByProject(ms, "No project").map((x) => x.id)).toEqual(["1"]);
    expect(filterByProject(ms, "A").map((x) => x.id)).toEqual(["2"]);
    expect(filterByProject(ms, "All projects")).toHaveLength(2);
  });
});

describe("retry and delete", () => {
  it("retry message", () => {
    expect(retryMessage(2, 1, 0, 3, 1, ["x"])).toBe("2 queued for retry. 1 already processed, not retried. 3 synced meetings need Fireflies reconnected "
      + "before they can be retried. 1 were retried less than a minute ago; try again shortly. x");
  });

  it("retry rows", async () => {
    const rows = [m("a", "retrying"), m("b", "skipped"), m("c", "queued"), m("d", "processed"), m("e", "retries_stopped")];
    const results: Record<string, ApiResult> = { a: ok, b: fail(409, "Reconnect Fireflies first"), e: fail(429, "slow") };
    const retry = vi.fn(async (id: string) => results[id]);
    const msg = await retryRows(rows, retry);
    expect(retry).toHaveBeenCalledTimes(3);
    expect(msg.startsWith("1 queued for retry. 1 already processed")).toBe(true);
    expect(msg).toContain("1 already queued or processing.");
  });

  it("delete messages and errors", () => {
    expect(deleteError(fail(403, "x"))).toBe("Incorrect password.");
    expect(deleteError(fail(409, "busy"))).toBe("busy");
    expect(deleteError(fail(500, ""))).toBe("Could not delete the meeting.");
    expect(deleteMessage(3, [])).toBe("3 deleted.");
    expect(deleteMessage(1, ["busy", "gone"])).toBe("1 deleted. 2 failed: busy");
  });

  it("delete rows: mixed, and stops at a wrong password", async () => {
    const seq = [ok, fail(409, "busy"), ok];
    expect(await deleteRows([m("a", "x"), m("b", "x"), m("c", "x")], "pw", async () => seq.shift()!)).toEqual({ deleted: 2, failures: ["busy"], wrongPassword: false });
    const del = vi.fn(async () => fail(403, "x"));
    expect(await deleteRows([m("a", "x"), m("b", "x")], "bad", del)).toEqual({ deleted: 0, failures: [], wrongPassword: true });
    expect(del).toHaveBeenCalledTimes(1);
  });
});

describe("fireflies status lines", () => {
  const done = { outcome: "completed", finished_at: "2026-12-01T10:00:00Z", new_or_updated: 3, unchanged: 5 };
  it("cap and account error", () => {
    expect(statusLines({ last_sync_result: { outcome: "stopped_meeting_cap", new_or_updated: 50 } })).toEqual(["Stopped after 50 meetings (server limit). The next sync continues."]);
    expect(statusLines({ last_sync_result: { outcome: "stopped_account_error", error: "Paid plan needed" } })).toEqual(["Paid plan needed Auto-sync was turned off."]);
  });
  it("completed, brought back, not synced, running", () => {
    expect(statusLines({ last_sync_result: done })).toEqual(["Last synced 2026-12-01 10:00 UTC: 3 queued for ingestion, 5 unchanged."]);
    expect(statusLines({ last_sync_result: { ...done, restored: 2 } })[0]).toContain("2 brought back");
    expect(statusLines({})).toEqual(["Not synced yet."]);
    expect(statusLines({ sync_running: true, sync_heartbeat_at: "2026-12-01T10:05:00Z" })).toEqual(["Syncing… last activity 2026-12-01 10:05 UTC"]);
  });
});

describe("formatting", () => {
  it("timestamps, dates, talk time, projects", () => {
    expect(formatTimestamp(75)).toBe("01:15");
    expect(formatTimestamp(3725)).toBe("1:02:05");
    expect(formatMeetingDate("2026-11-27T14:05:00")).toBe("27 Nov 2026, 14:05 UTC");
    expect(formatMeetingDate(null)).toBe("—");
    expect(speakerTalkTime([{ speaker_name: "A", start_time: 0, end_time: 5 }])).toEqual([["A", 5]]);
    expect(mergeProjects(["b", " a "], [null, "", "b"])).toEqual(["a", "b"]);
  });
  it("chat export", () => {
    const md = chatToMarkdown([{ id: "1", role: "user", content: "Q" }, { id: "2", role: "assistant", content: "A", citations: [{ speaker: "Neha", start_time: 65, exact_raw_text: "" }] }]);
    expect(md).toContain("**You:** Q");
    expect(md).toContain("> [1] Neha @ 01:05\n");
  });
  it("chat history keeps the last N questions and drops errors", () => {
    const msgs = [{ role: "user", content: "1" }, { role: "assistant", content: "a1" }, { role: "user", content: "2" }, { role: "assistant", content: "", error: "x" }, { role: "user", content: "3" }];
    expect(buildChatHistory(msgs, 2).map((x) => x.content)).toEqual(["2", "3"]);
    expect(buildChatHistory(msgs, 0)).toEqual([]);
    expect(buildChatHistory([{ role: "user", content: "abcdef" }], 5, 3)[0].content).toBe("abc");
  });
});

describe("SSE parser", () => {
  it("parses events split across chunks and skips bad JSON", () => {
    const p = new SseParser();
    const out = [
      ...p.push('event: status\ndata: {"message":"Searching"}\n\nevent: tok'),
      ...p.push('en\ndata: {"text":"Hi"}\n\ndata: not-json\n\n'),
      ...p.push('event: final\ndata: {"answer":"Hi"}'),
      ...p.end(),
    ];
    expect(out).toEqual([
      { event: "status", data: { message: "Searching" } },
      { event: "token", data: { text: "Hi" } },
      { event: "final", data: { answer: "Hi" } },
    ]);
  });
});
