/** Assistant: grounded Q&A over transcripts in a centred chat, streamed as it is written, with source citations. */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { AlertTriangle, ArrowUp, Bot, Copy, Gavel, ListChecks, RotateCcw, Sparkles, Square, User, Users, X } from "lucide-react";
import { ask, askStreaming } from "../api/query";
import { Citations } from "../components/Citations";
import { Markdown } from "../components/Markdown";
import { ScopeMenu } from "../components/ScopeMenu";
import type { AccentColor } from "../components/ui";
import { buildChatHistory } from "../lib/actions";
import { config } from "../lib/config";
import { meetingTitle } from "../lib/format";
import type { ChatMessage } from "../lib/types";
import { processedOnly, useKnownProjects, useMeetings } from "../state/queries";
import { useApp } from "../state/store";

const SUGGESTIONS: { icon: typeof Gavel; color: AccentColor; title: string; q: string }[] = [
  { icon: Gavel, color: "indigo", title: "Key decisions", q: "What key decisions were ratified in the meetings?" },
  { icon: AlertTriangle, color: "rose", title: "Blockers & risks", q: "Are there any unresolved blockers or risks mentioned in the transcripts?" },
  { icon: ListChecks, color: "teal", title: "Action items", q: "Summarize all commitments and action items with their respective owners." },
  { icon: Users, color: "amber", title: "Participants & topics", q: "Who were the meeting participants and what topics were discussed?" },
];

const uid = () => Math.random().toString(36).slice(2);

function Message({ msg, onRetry }: { msg: ChatMessage; onRetry?: () => void }) {
  const isUser = msg.role === "user";
  return (
    <motion.div className={`msg ${msg.role}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
      <div className="msg-avatar">{isUser ? <User size={17} /> : <Bot size={17} />}</div>
      <div className="msg-body">
        {isUser ? msg.content : (
          <>
            {msg.error && <div className="banner banner-bad" style={{ marginBottom: msg.content ? "0.6rem" : 0 }}>{msg.error}</div>}
            {msg.content && <Markdown>{msg.content}</Markdown>}
            <Citations citations={msg.citations} />
            <div className={`msg-actions${onRetry ? " visible" : ""}`}>
              {msg.content && <button className="btn btn-ghost btn-sm" onClick={() => { void navigator.clipboard.writeText(msg.content); toast.success("Copied"); }}><Copy size={14} />Copy</button>}
              {onRetry && <button className="btn btn-ghost btn-sm" onClick={onRetry}><RotateCcw size={14} />Retry</button>}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}

export function AssistantPage() {
  const { data } = useMeetings();
  const meetings = processedOnly(data);
  const projects = useKnownProjects(meetings);
  const { messages, setMessages, scope, setScope, pendingQuery, setPendingQuery } = useApp();
  const [text, setText] = useState("");
  const [live, setLive] = useState<{ status: string; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const send = useCallback(async (question: string, history = buildChatHistory(useApp.getState().messages, 5, config.historyMessageMaxChars)) => {
    const q = question.trim();
    if (!q || abortRef.current) return;
    setMessages((m) => [...m, { id: uid(), role: "user", content: q }]);
    setText("");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLive({ status: "Thinking…", text: "" });
    const s = useApp.getState().scope;
    const qScope = { meetingId: s.meetingId, projectId: s.projectId, speaker: s.speaker.trim() || null };
    const answer = config.streamResponses
      ? await askStreaming(q, qScope, history, {
        signal: ctrl.signal,
        onStatus: (status) => setLive((l) => l && { ...l, status }),
        onToken: (t) => setLive((l) => l && { ...l, text: l.text + t }),
      })
      : await ask(q, qScope, history, ctrl.signal);
    abortRef.current = null;
    setLive(null);
    setMessages((m) => [...m, { id: uid(), ...answer }]);
  }, [setMessages]);

  // A question handed over from another page (Overview quick ask, command palette, suggestions).
  useEffect(() => {
    if (pendingQuery) { setPendingQuery(null); void send(pendingQuery); }
  }, [pendingQuery, setPendingQuery, send]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, live?.text]);

  useEffect(() => { // grow the composer with its text
    const el = inputRef.current;
    if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 200)}px`; }
  }, [text]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); }
  };

  /** Re-ask the question before a failed answer, with the history as it was then. */
  const retry = (index: number) => {
    const q = messages[index - 1];
    if (q?.role !== "user") return;
    const before = messages.slice(0, index - 1);
    setMessages(() => before);
    void send(q.content, buildChatHistory(before, 5, config.historyMessageMaxChars));
  };

  const scopedMeeting = meetings.find((m) => m.id === scope.meetingId);
  const chips = [
    scope.meetingId && { k: "meetingId" as const, label: `Meeting: ${scopedMeeting ? meetingTitle(scopedMeeting) : scope.meetingId}` },
    scope.projectId && { k: "projectId" as const, label: `Project: ${scope.projectId}` },
    scope.speaker.trim() && { k: "speaker" as const, label: `Speaker: ${scope.speaker.trim()}` },
  ].filter(Boolean) as { k: "meetingId" | "projectId" | "speaker"; label: string }[];

  return (
    <div className="assistant-page">
      <div className="chat-scroll scroll-thin" ref={scrollRef}>
        <div className="chat-inner">
          {!messages.length && !live && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="stack" style={{ gap: "1.5rem" }}>
              <div className="chat-hero">
                <span className="chat-hero-mark"><Sparkles size={28} /></span>
                <h1 className="chat-hero-title">Ask your meetings <span className="gradient-text">anything</span></h1>
                <p className="chat-hero-sub">Get grounded answers from your transcripts, with the speaker and the moment for every source.</p>
              </div>
              <div className="suggestions">
                {SUGGESTIONS.map(({ icon: Icon, color, title, q }) => (
                  <button key={title} className={`suggestion c-${color}`} onClick={() => void send(q)}>
                    <span className={`icon-badge c-${color}`}><Icon size={17} /></span>
                    <div><b>{title}</b><span>{q}</span></div>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
          {messages.map((m, i) => (
            <Message key={m.id} msg={m} onRetry={m.role === "assistant" && m.error && !live ? () => retry(i) : undefined} />
          ))}
          <AnimatePresence>
            {live && (
              <motion.div className="msg assistant" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <div className="msg-avatar"><Bot size={17} /></div>
                <div className="msg-body">
                  {live.text
                    ? <div className="md" style={{ whiteSpace: "pre-wrap" }}>{live.text}<span className="caret" /></div>
                    : <span className="thinking"><span className="dots"><i /><i /><i /></span>{live.status}</span>}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="composer-wrap">
        {chips.length > 0 && (
          <div className="scope-chips">
            {chips.map((c) => (
              <span key={c.k} className="status-pill tone-accent">
                {c.label}
                <button className="chip-remove" aria-label={`Remove ${c.label}`}
                  onClick={() => setScope({ [c.k]: c.k === "speaker" ? "" : null })}><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <div className="composer">
          <ScopeMenu meetings={meetings} projects={projects} />
          <textarea ref={inputRef} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
            placeholder="Ask about decisions, topics, or what someone said…" aria-label="Your question" autoFocus />
          {live
            ? <button className="btn icon-btn" onClick={() => abortRef.current?.abort()} aria-label="Stop" title="Stop"><Square size={14} /></button>
            : <button className="btn btn-gradient icon-btn" disabled={!text.trim()} onClick={() => void send(text)} aria-label="Send"><ArrowUp size={17} /></button>}
        </div>
        <div className="disclaimer">Answers can contain mistakes. Verify critical facts against the cited sources.</div>
      </div>
    </div>
  );
}
