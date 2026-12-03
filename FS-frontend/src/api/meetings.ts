import { call } from "./http";
import type { Meeting, MeetingDetail } from "../lib/types";

export async function listMeetings(): Promise<Meeting[]> {
  const res = await call<{ meetings?: Meeting[] }>("GET", "/meetings/");
  if (!res.success) throw new Error(res.error);
  return res.data?.meetings ?? [];
}

export async function listProjects(): Promise<string[]> {
  const res = await call<{ projects?: string[] }>("GET", "/meetings/projects", { timeoutMs: 15_000 });
  return res.success ? res.data?.projects ?? [] : [];
}

export async function getMeeting(id: string): Promise<MeetingDetail> {
  const res = await call<MeetingDetail>("GET", `/meetings/${encodeURIComponent(id)}`, { timeoutMs: 25_000 });
  if (!res.success) throw new Error(res.error);
  return res.data;
}

export function ingestLink(link: string, projectId?: string | null, title?: string | null) {
  const json: Record<string, string> = { link: link.trim() };
  if (projectId?.trim()) json.project_id = projectId.trim();
  if (title?.trim()) json.title = title.trim();
  return call<{ already_ingested?: boolean }>("POST", "/meetings/ingest-link", { json, timeoutMs: 120_000 });
}

/** `null` removes the meeting from its project. */
export const setMeetingProject = (id: string, project: string | null) =>
  call("PATCH", `/meetings/${encodeURIComponent(id)}`, { json: { project_id: project } });
/** 202 queued, or 409/429 with the backend's message. */
export const retryMeeting = (id: string) => call("POST", `/meetings/${encodeURIComponent(id)}/retry`);
/** 200 deleted, 403 wrong password, 404, or 409 while processing. */
export const deleteMeeting = (id: string, password: string) =>
  call("POST", `/meetings/${encodeURIComponent(id)}/delete`, { json: { password } });
