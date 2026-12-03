/** Assistant "Scope" button and popover: limit answers to one meeting, project or speaker; clear or export the chat. */
import * as Popover from "@radix-ui/react-popover";
import { Download, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { chatToMarkdown, downloadText, meetingTitle } from "../lib/format";
import type { Meeting } from "../lib/types";
import { activeFilterCount, useApp } from "../state/store";
import { Field } from "./ui";

export function ScopeMenu({ meetings, projects }: { meetings: Meeting[]; projects: string[] }) {
  const { scope, setScope, clearScope, messages, setMessages } = useApp();
  const active = activeFilterCount(scope);

  const clearChat = () => {
    setMessages(() => []);
    toast.success("Conversation cleared");
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="btn btn-ghost icon-btn scope-btn" aria-label="Search scope and conversation" title="Search scope">
          <SlidersHorizontal size={17} />
          {active > 0 && <span className="scope-btn-count">{active}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover scope-pop" side="top" align="start" sideOffset={10} collisionPadding={12}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="scope-pop-title">Search scope</span>
            {active > 0 && <button className="btn btn-ghost btn-sm" onClick={clearScope}><X size={14} />Clear</button>}
          </div>

          <Field label="Meeting" hint="Leave on All meetings to let the assistant pick.">
            <select className="select" value={scope.meetingId ?? ""} onChange={(e) => setScope({ meetingId: e.target.value || null })}>
              <option value="">All meetings</option>
              {meetings.map((m) => <option key={m.id} value={m.id}>{meetingTitle(m)}</option>)}
            </select>
          </Field>
          <Field label="Project">
            <select className="select" value={scope.projectId ?? ""} onChange={(e) => setScope({ projectId: e.target.value || null })}>
              <option value="">All projects</option>
              {projects.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Speaker">
            <input className="input" placeholder="e.g. Harsh or Neha" value={scope.speaker}
              onChange={(e) => setScope({ speaker: e.target.value })} />
          </Field>

          <hr />
          <span className="scope-pop-title">Conversation</span>
          <div className="grid-2">
            <button className="btn btn-sm" disabled={!messages.length} onClick={clearChat}><Trash2 size={14} />Clear</button>
            <button className="btn btn-sm" disabled={!messages.length}
              onClick={() => downloadText("meeting-intelligence-chat.md", chatToMarkdown(messages))}>
              <Download size={14} />Export
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
