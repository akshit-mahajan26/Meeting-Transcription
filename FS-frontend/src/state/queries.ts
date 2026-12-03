/** Server data through TanStack Query; the cache is cleared on every login/logout (AuthContext). */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getMeeting, listMeetings, listProjects } from "../api/meetings";
import { firefliesStatus } from "../api/fireflies";
import { mergeProjects } from "../lib/format";
import { isBusy } from "../lib/status";
import type { Meeting } from "../lib/types";
import { useApp } from "./store";

export const keys = { meetings: ["meetings"], projects: ["projects"], meeting: (id: string) => ["meeting", id], fireflies: ["fireflies"] };

/** All meetings; polls every 5 s while any is queued or processing (or when `live` is set, e.g. a sync runs). */
export function useMeetings(live = false) {
  return useQuery({
    queryKey: keys.meetings,
    queryFn: listMeetings,
    staleTime: 15_000,
    refetchInterval: (q) => (live || isBusy(q.state.data ?? []) ? 5_000 : false),
  });
}

export const useProjects = () => useQuery({ queryKey: keys.projects, queryFn: listProjects, staleTime: 30_000 });

export const useMeeting = (id: string | null) =>
  useQuery({ queryKey: keys.meeting(id ?? ""), queryFn: () => getMeeting(id!), enabled: !!id, staleTime: 60_000 });

export function useFirefliesStatus() {
  return useQuery({
    queryKey: keys.fireflies,
    queryFn: async () => {
      const res = await firefliesStatus();
      if (!res.success) throw new Error(res.error);
      return res.data ?? {};
    },
    refetchInterval: (q) => (q.state.data?.sync_running ? 5_000 : false), // auto-refresh only while syncing
  });
}

/** Projects from the backend, from meetings, and any registered this session. */
export function useKnownProjects(meetings: Meeting[] = []): string[] {
  const { data: projects = [] } = useProjects();
  const extra = useApp((s) => s.extraProjects);
  return mergeProjects(projects, meetings.map((m) => m.project_id), extra);
}

export const processedOnly = (meetings: Meeting[] = []) => meetings.filter((m) => m.status === "PROCESSED");

export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}
