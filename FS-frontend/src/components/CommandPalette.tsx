/** ⌘K palette: jump to a page or a meeting, or send the typed text to the Assistant. */
import { useState } from "react";
import { Command } from "cmdk";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileText, Search, Sparkles } from "lucide-react";
import { meetingTitle, shortDate } from "../lib/format";
import { processedOnly, useMeetings } from "../state/queries";
import { useApp } from "../state/store";
import { PAGES } from "./Shell";

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const { data } = useMeetings();
  const meetings = processedOnly(data);
  const setPendingQuery = useApp((s) => s.setPendingQuery);

  const go = (fn: () => void) => { fn(); onOpenChange(false); setText(""); };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setText(""); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="cmdk-dialog" aria-describedby={undefined}>
          <Dialog.Title className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Command palette</Dialog.Title>
          <Command label="Command palette" loop>
            <div className="cmdk-input-row"><Search size={18} /><Command.Input value={text} onValueChange={setText} placeholder="Search meetings, jump to a page, or ask a question…" /></div>
            <Command.List className="scroll-thin">
              <Command.Empty>No matches.</Command.Empty>
              {text.trim() && (
                <Command.Group heading="Ask">
                  <Command.Item value={`ask ${text}`} onSelect={() => go(() => { setPendingQuery(text.trim()); navigate("/assistant"); })}>
                    <Sparkles size={16} />Ask “{text.trim()}”<span className="cmdk-meta">Assistant</span>
                  </Command.Item>
                </Command.Group>
              )}
              <Command.Group heading="Pages">
                {PAGES.map(({ to, label, icon: Icon, key }) => (
                  <Command.Item key={to} value={`page ${label}`} onSelect={() => go(() => navigate(to))}>
                    <Icon size={16} />{label}<span className="cmdk-meta">Alt {key}</span>
                  </Command.Item>
                ))}
              </Command.Group>
              {meetings.length > 0 && (
                <Command.Group heading="Meetings">
                  {meetings.slice(0, 200).map((m) => (
                    <Command.Item key={m.id} value={`meeting ${meetingTitle(m)} ${m.project_id ?? ""} ${m.id}`}
                      onSelect={() => go(() => navigate(`/meetings/${encodeURIComponent(m.id)}`))}>
                      <FileText size={16} />{meetingTitle(m)}
                      <span className="cmdk-meta">{shortDate(m.date)} · {m.project_id || "No project"}</span>
                      <ArrowRight size={14} style={{ color: "var(--faint)" }} />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
