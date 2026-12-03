/** Overview: welcome card with the ask box, stat tiles, recent meetings and meetings by project. */
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, CloudUpload, FolderKanban, Loader, MessagesSquare, Sparkles, Video } from "lucide-react";
import { colorFor, EmptyState, Skeleton, Tiles } from "../components/ui";
import { meetingTitle, plural } from "../lib/format";
import { countByStatus } from "../lib/status";
import type { Meeting } from "../lib/types";
import { processedOnly, useKnownProjects, useMeetings } from "../state/queries";
import { useApp } from "../state/store";

const RECENT = 6;
const NO_PROJECT = "No project";

const newest = (a: Meeting, b: Meeting) => (b.date || b.created_at || "").localeCompare(a.date || a.created_at || "");

function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** Day and short month for the calendar chip, e.g. { day: "27", month: "Nov" }. */
function dayAndMonth(iso?: string | null): { day: string; month: string } {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return { day: "–", month: "" };
  return { day: String(date.getDate()), month: date.toLocaleString("en", { month: "short" }) };
}

function AskBox() {
  const navigate = useNavigate();
  const setPendingQuery = useApp((s) => s.setPendingQuery);
  const [question, setQuestion] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setPendingQuery(question.trim());
    navigate("/assistant");
  };

  return (
    <form className="ask-box" onSubmit={submit}>
      <Sparkles size={20} />
      <input aria-label="Ask a question" placeholder="Ask anything across all your meetings…"
        value={question} onChange={(e) => setQuestion(e.target.value)} />
      <button className="btn btn-gradient" disabled={!question.trim()}>Ask<ArrowRight size={16} /></button>
    </form>
  );
}

function RecentMeetings({ meetings, loading }: { meetings: Meeting[]; loading: boolean }) {
  const navigate = useNavigate();
  const recent = [...meetings].sort(newest).slice(0, RECENT);
  return (
    <section className="card">
      <div className="card-title-row">
        <div className="section-title">Recent meetings</div>
        {meetings.length > RECENT && <Link to="/meetings" className="text-link">View all →</Link>}
      </div>
      <div className="rows">
        {loading && [0, 1, 2, 3].map((i) => <Skeleton key={i} h={60} />)}
        {recent.map((m, i) => {
          const { day, month } = dayAndMonth(m.date);
          const project = m.project_id || NO_PROJECT;
          return (
            <motion.button key={m.id} className="list-row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }} onClick={() => navigate(`/meetings/${encodeURIComponent(m.id)}`)}>
              <span className={`date-chip c-${colorFor(project)}`}><b>{day}</b><span>{month}</span></span>
              <div className="row-main">
                <div className="row-title">{meetingTitle(m)}</div>
                <div className="row-meta">{project} · {plural(Number(m.total_turns || 0), "turn")}</div>
              </div>
              <ArrowRight size={18} className="row-arrow" />
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}

function ProjectBars({ meetings }: { meetings: Meeting[] }) {
  const counts = new Map<string, number>();
  for (const m of meetings) {
    const project = m.project_id || NO_PROJECT;
    counts.set(project, (counts.get(project) || 0) + 1);
  }
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const max = rows[0]?.[1] || 1;

  return (
    <section className="card">
      <div className="section-title">By project</div>
      <div className="project-bars">
        {rows.map(([project, count], i) => (
          <Link key={project} className={`project-bar c-${colorFor(project)}`} to={`/meetings?project=${encodeURIComponent(project)}`}>
            <span className="project-bar-head"><span>{project}</span><span className="mono">{count}</span></span>
            <span className="project-bar-track">
              <motion.span className="project-bar-fill" initial={{ width: 0 }} animate={{ width: `${(count / max) * 100}%` }}
                transition={{ duration: 0.7, delay: 0.1 + i * 0.06, ease: [0.22, 1, 0.36, 1] }} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function OverviewPage() {
  const navigate = useNavigate();
  const { data: all, isLoading } = useMeetings();
  const meetings = processedOnly(all);
  const projects = useKnownProjects(meetings);
  const counts = countByStatus(all ?? []);

  const totalTurns = meetings.reduce((sum, m) => sum + Number(m.total_turns || 0), 0);
  const perMeeting = meetings.length ? Math.floor(totalTurns / meetings.length) : 0;
  const inProgress = (counts.queued || 0) + (counts.processing || 0);
  const attention = counts.needs_attention || 0;

  return (
    <div className="overview">
      <section className="welcome">
        <div className="welcome-head">
          <div>
            <p className="eyebrow">{greeting()}</p>
            <h1 className="welcome-title">Your meetings, <span className="gradient-text">at a glance.</span></h1>
          </div>
          {attention > 0 && (
            <Link to="/meetings?view=failed" className="attention-link">
              <span className="attention-num">{attention}</span>
              {attention === 1 ? "failed meeting needs" : "failed meetings need"} your action →
            </Link>
          )}
        </div>
        <AskBox />
      </section>

      {isLoading ? <Skeleton h={120} /> : (
        <Tiles tiles={[
          { label: "Meetings", value: meetings.length, sub: "ready to query", color: "indigo", icon: <Video size={16} />, onClick: () => navigate("/meetings") },
          { label: "Projects", value: projects.length, color: "teal", icon: <FolderKanban size={16} /> },
          { label: "Speaker turns", value: totalTurns.toLocaleString(), sub: perMeeting ? `${perMeeting.toLocaleString()} per meeting` : undefined, color: "violet", icon: <MessagesSquare size={16} /> },
          { label: "In progress", value: inProgress, sub: "queued or processing", color: "amber", icon: <Loader size={16} />, onClick: () => navigate("/ingest") },
        ]} />
      )}

      {!isLoading && !meetings.length ? (
        <EmptyState title="No meetings yet" text="Connect Fireflies or paste a meeting link on the Ingest page.">
          <button className="btn btn-primary" onClick={() => navigate("/ingest")}><CloudUpload size={16} />Go to Ingest</button>
        </EmptyState>
      ) : (
        <div className="overview-grid">
          <RecentMeetings meetings={meetings} loading={isLoading} />
          {isLoading ? <Skeleton h={240} /> : <ProjectBars meetings={meetings} />}
        </div>
      )}
    </div>
  );
}
