/** Assistant side panel: limit answers to one meeting, project or speaker; clear or export the conversation. */
import { Download, Filter, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { chatToMarkdown, downloadText, meetingTitle } from "../lib/format";
import type { Meeting } from "../lib/types";
import { activeFilterCount, useApp } from "../state/store";
import { Field } from "./ui";

export function ScopePanel({ meetings, projects }: { meetings: Meeting[]; projects: string[] }) {
  const { scope, setScope, clearScope, messages, setMessages } = useApp();
  const active = activeFilterCount(scope);
  return (
    <aside className="card scope-panel scroll-thin">
      <div>
        <div className="side-title">Search scope</div>
        <div className="side-sub">Limit answers to one meeting, project or speaker.</div>
      </div>
      <Field label="Meeting" hint="Lock searches to one meeting, or leave on All meetings for automatic detection.">
        <select className="select" value={scope.meetingId ?? ""} onChange={(e) => setScope({ meetingId: e.target.value || null })}>
          <option value="">All meetings</option>
          {meetings.map((m) => <option key={m.id} value={m.id}>{meetingTitle(m)}</option>)}
        </select>
      </Field>
      <Field label="Project" hint="Restrict citations and synthesis to one project.">
        <select className="select" value={scope.projectId ?? ""} onChange={(e) => setScope({ projectId: e.target.value || null })}>
          <option value="">All projects</option>
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Speaker" hint="Focus on one participant.">
        <input className="input" placeholder="e.g. Harsh or Neha" value={scope.speaker} onChange={(e) => setScope({ speaker: e.target.value })} />
      </Field>
      {active > 0 && (
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="caption" style={{ display: "inline-flex", gap: 5, alignItems: "center" }}><Filter size={13} />{active} filter{active !== 1 ? "s" : ""} on</span>
          <button className="btn btn-ghost btn-sm" onClick={clearScope}><X size={14} />Clear filters</button>
        </div>
      )}
      <hr style={{ border: 0, borderTop: "1px solid var(--border)", width: "100%", margin: "0.25rem 0" }} />
      <div>
        <div className="side-title">Conversation</div>
        <div className="side-sub">Start over, or save this chat as Markdown.</div>
      </div>
      <button className="btn btn-block" disabled={!messages.length}
        onClick={() => { setMessages(() => []); toast.success("Conversation cleared"); }}><Trash2 size={15} />Clear conversation</button>
      {messages.length > 0 && (
        <button className="btn btn-block" onClick={() => downloadText("meeting-intelligence-chat.md", chatToMarkdown(messages))}>
          <Download size={15} />Export as Markdown</button>
      )}
    </aside>
  );
}
