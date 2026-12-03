/** App-wide client state that outlives page changes: chat, assistant scope, projects added this session. */
import { create } from "zustand";
import type { ChatMessage } from "../lib/types";

export interface Scope { meetingId: string | null; projectId: string | null; speaker: string }

interface AppState {
  messages: ChatMessage[];
  scope: Scope;
  pendingQuery: string | null;
  extraProjects: string[];
  ingestProject: string | null;
  setMessages: (fn: (m: ChatMessage[]) => ChatMessage[]) => void;
  setScope: (patch: Partial<Scope>) => void;
  clearScope: () => void;
  setPendingQuery: (q: string | null) => void;
  registerProject: (p: string) => void;
  setIngestProject: (p: string | null) => void;
  reset: () => void;
}

const emptyScope: Scope = { meetingId: null, projectId: null, speaker: "" };
const initial = { messages: [], scope: emptyScope, pendingQuery: null, extraProjects: [], ingestProject: null };

export const useApp = create<AppState>((set) => ({
  ...initial,
  setMessages: (fn) => set((s) => ({ messages: fn(s.messages) })),
  setScope: (patch) => set((s) => ({ scope: { ...s.scope, ...patch } })),
  clearScope: () => set({ scope: emptyScope }),
  setPendingQuery: (pendingQuery) => set({ pendingQuery }),
  registerProject: (p) => set((s) => {
    const name = p.trim();
    return name && !s.extraProjects.includes(name) ? { extraProjects: [...s.extraProjects, name] } : s;
  }),
  setIngestProject: (ingestProject) => set({ ingestProject }),
  reset: () => set(initial),
}));

export const activeFilterCount = (s: Scope) => [s.meetingId, s.projectId, s.speaker.trim()].filter(Boolean).length;
