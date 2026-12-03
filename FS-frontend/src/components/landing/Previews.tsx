/**
 * Small, static previews of the app for the landing page. They are decorative (aria-hidden)
 * and use clearly made-up sample data; nothing here talks to the backend.
 */
import type { ReactNode } from "react";
import { CalendarDays, Clock, FolderKanban, Link2, MessagesSquare, RefreshCw, Sparkles, User, Video, X } from "lucide-react";
import { BrandMark } from "../BrandMark";
import { initials, speakerColor } from "../../lib/format";

/** The window frame every preview sits in. */
function Frame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`pv-frame ${className}`} aria-hidden="true">
      <div className="pv-dots"><i /><i /><i /></div>
      {children}
    </div>
  );
}

/** Overview page in miniature: three stats and the latest meetings. */
export function AppPreview() {
  const stats = [
    { label: "Meetings", value: "24", color: "indigo", icon: <Video size={13} /> },
    { label: "Projects", value: "5", color: "teal", icon: <FolderKanban size={13} /> },
    { label: "Speaker turns", value: "3,180", color: "violet", icon: <MessagesSquare size={13} /> },
  ];
  const meetings = [
    { day: "28", month: "Nov", title: "Q3 Planning", meta: "growth · 42 turns", color: "indigo" },
    { day: "27", month: "Nov", title: "Client check-in", meta: "accounts · 31 turns", color: "teal" },
    { day: "25", month: "Nov", title: "Weekly sync", meta: "No project · 18 turns", color: "amber" },
  ];
  return (
    <Frame>
      <div className="pv-title">Your meetings, <span className="gradient-text">at a glance.</span></div>
      <div className="pv-stats">
        {stats.map((s) => (
          <div key={s.label} className={`pv-stat c-${s.color}`}>
            <span className="pv-stat-icon">{s.icon}</span>
            <b>{s.value}</b>
            <span>{s.label}</span>
          </div>
        ))}
      </div>
      <div className="pv-list">
        {meetings.map((m) => (
          <div key={m.title} className="pv-row">
            <span className={`date-chip c-${m.color}`}><b>{m.day}</b><span>{m.month}</span></span>
            <div><div className="pv-row-title">{m.title}</div><div className="pv-row-meta">{m.meta}</div></div>
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** Step 1: the Fireflies card, connected. */
export function ConnectPreview() {
  return (
    <Frame>
      <div className="card-head">
        <span className="icon-badge c-violet"><Link2 size={17} /></span>
        <div className="card-head-text">
          <div className="pv-row-title">Fireflies <span className="status-pill tone-good">Connected</span></div>
          <div className="pv-row-meta">Meetings from your Fireflies account</div>
        </div>
      </div>
      <div className="pv-account">
        <span className="pv-avatar">A</span>
        <div><div className="pv-label">Linked account</div><div className="pv-row-title">alex@example.com</div></div>
      </div>
      <div className="pv-foot">
        <span className="pv-row-meta">Auto-sync is on</span>
        <span className="pv-btn"><RefreshCw size={13} />Sync now</span>
      </div>
    </Frame>
  );
}

/** Step 2: meetings moving through processing. */
export function PipelinePreview() {
  const rows = [
    { title: "Design review", source: "Fireflies", status: "Queued", tone: "neutral" },
    { title: "Sprint retro", source: "Link", status: "Processing", tone: "accent", live: true },
    { title: "Q3 Planning", source: "Fireflies", status: "Processed", tone: "good" },
  ];
  return (
    <Frame>
      <div className="pv-subtitle">Ingestion status</div>
      <div className="pv-table">
        {rows.map((r) => (
          <div key={r.title} className="pv-table-row">
            <span className="pv-row-title">{r.title}</span>
            <span className="pv-row-meta">{r.source}</span>
            <span className={`status-pill tone-${r.tone}${r.live ? " live" : ""}`}>{r.status}</span>
          </div>
        ))}
      </div>
      <div className="pv-chips">
        <span className="pv-chip">4 speakers</span>
        <span className="pv-chip">6 topics</span>
        <span className="pv-chip">Summary ready</span>
      </div>
    </Frame>
  );
}

/** A question and a cited answer. */
export function AnswerPreview() {
  return (
    <Frame>
      <div className="pv-q">What did we decide about the launch date?</div>
      <div className="pv-a">
        <span className="pv-a-mark"><BrandMark size={16} /></span>
        <div className="pv-a-body">
          <p>The team agreed to <b>launch on the 14th</b>, after the final security review. Neha owns the release checklist.</p>
          <div className="pv-chips">
            <span className="pv-cite"><b>[1]</b> Q3 Planning · 12:40</span>
            <span className="pv-cite"><b>[2]</b> Weekly sync · 03:15</span>
          </div>
        </div>
      </div>
    </Frame>
  );
}

/** A source opened: the exact quote, who said it, and when. */
export function CitationPreview() {
  const speaker = "Neha";
  return (
    <Frame className="pv-frame-soft">
      <div className="pv-a-body">
        <p>…agreed to <b>launch on the 14th</b> <span className="pv-cite pv-cite-open"><b>[1]</b> Q3 Planning</span></p>
      </div>
      <div className="pv-popover">
        <div className="pv-pop-top">
          <span className="popover-badge">Source [1]</span>
          <span className="popover-time"><Clock size={11} />12:40 – 12:58</span>
        </div>
        <div className="pv-row-title">Q3 Planning</div>
        <div className="pv-speaker">
          <span className="pv-speaker-dot" style={{ background: speakerColor(speaker) }}>{initials(speaker)}</span>
          {speaker}
        </div>
        <div className="popover-quote">“Let's lock the 14th. Security review is done by the 10th, so we have a few days of buffer.”</div>
        <div className="pv-row-meta"><CalendarDays size={12} /> 28 Nov · Open meeting →</div>
      </div>
    </Frame>
  );
}

/** Narrowing a question to one meeting, project or speaker. */
export function ScopePreview() {
  const chips = [
    { icon: <Video size={12} />, label: "Meeting: Q3 Planning" },
    { icon: <FolderKanban size={12} />, label: "Project: growth" },
    { icon: <User size={12} />, label: "Speaker: Neha" },
  ];
  return (
    <Frame>
      <div className="pv-chips">
        {chips.map((c) => <span key={c.label} className="status-pill tone-accent">{c.icon}{c.label}<X size={11} /></span>)}
      </div>
      <div className="pv-composer">
        <Sparkles size={15} />
        <span>What did Neha commit to?</span>
        <span className="pv-send">↑</span>
      </div>
    </Frame>
  );
}
