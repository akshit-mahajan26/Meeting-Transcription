/** Overview: attention link, quick-ask line, count tiles, recent meetings and meetings by project. */
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, CloudUpload } from "lucide-react";
import { EmptyState, PageHeader, Skeleton, Tiles } from "../components/ui";
import { meetingTitle, plural, shortDate } from "../lib/format";
import { countByStatus } from "../lib/status";
import type { Meeting } from "../lib/types";
import { processedOnly, useKnownProjects, useMeetings } from "../state/queries";
import { useApp } from "../state/store";

const RECENT = 8;
const newest = (a: Meeting, b: Meeting) => (b.date || b.created_at || "").localeCompare(a.date || a.created_at || "");

function ProjectBars({ meetings }: { meetings: Meeting[] }) {
  const counts = new Map<string, number>();
  for (const m of meetings) counts.set(m.project_id || "No project", (counts.get(m.project_id || "No project") || 0) + 1);
  const data = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const max = data[0]?.[1] || 1;
  return (
    <div className="project-bars">
      {data.map(([project, n], i) => (
        <Link key={project} className="project-bar" to={`/meetings?project=${encodeURIComponent(project)}`}>
          <span className="project-bar-head"><span>{project}</span><span className="mono">{n}</span></span>
          <span className="project-bar-track">
            <motion.span className="project-bar-fill" initial={{ width: 0 }} animate={{ width: `${(n / max) * 100}%` }}
              transition={{ duration: 0.7, delay: 0.1 + i * 0.06, ease: [0.22, 1, 0.36, 1] }} />
          </span>
        </Link>
      ))}
    </div>
  );
}

export function OverviewPage() {
  const navigate = useNavigate();
  const setPendingQuery = useApp((s) => s.setPendingQuery);
  const { data: all, isLoading } = useMeetings();
  const meetings = processedOnly(all);
  const projects = useKnownProjects(meetings);
  const counts = countByStatus(all ?? []);
  const [q, setQ] = useState("");

  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setPendingQuery(q.trim());
    navigate("/assistant");
  };

  const totalTurns = meetings.reduce((s, m) => s + Number(m.total_turns || 0), 0);
  const inProgress = (counts.queued || 0) + (counts.processing || 0);
  const attention = counts.needs_attention || 0;

  return (
    <div className="stack" style={{ gap: "3rem" }}>
      <PageHeader eyebrow="Overview" title={<>Your meetings,<br />at a glance.</>}>
        {attention > 0 && (
          <Link to="/meetings?view=failed" className="attention-link">
            <span className="attention-num">{attention}</span>
            <span>failed {attention === 1 ? "meeting needs" : "meetings need"} your action. They are not retried automatically. <b>Review →</b></span>
          </Link>
        )}
      </PageHeader>

      <form className="ask-line" onSubmit={ask}>
        <label htmlFor="ov-ask" className="eyebrow" style={{ color: "var(--accent-text)" }}>Ask</label>
        <input id="ov-ask" placeholder="Anything across all your meetings…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="ask-go" disabled={!q.trim()} aria-label="Ask"><ArrowRight size={22} /></button>
      </form>

      {isLoading ? <Skeleton h={130} /> : (
        <Tiles tiles={[
          { label: "Meetings", value: meetings.length, sub: "ready to query", onClick: () => navigate("/meetings") },
          { label: "Projects", value: projects.length },
          { label: "Speaker turns", value: totalTurns.toLocaleString(), sub: meetings.length ? `${Math.floor(totalTurns / meetings.length).toLocaleString()} per meeting` : "" },
          { label: "In progress", value: inProgress, tone: inProgress ? "accent" : null, sub: "queued or processing", onClick: () => navigate("/ingest") },
        ]} />
      )}

      {!isLoading && !meetings.length ? (
        <EmptyState title="No meetings yet" text="Connect Fireflies or paste a meeting link on the Ingest page.">
          <button className="btn btn-primary" onClick={() => navigate("/ingest")}><CloudUpload size={16} />Go to Ingest</button>
        </EmptyState>
      ) : (
        <div className="overview-grid">
          <section>
            <div className="block-head">
              <h2 className="block-title">Recent meetings</h2>
              {meetings.length > RECENT && <Link to="/meetings" className="text-link">All meetings →</Link>}
            </div>
            <div className="rows">
              {isLoading ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={56} />) :
                [...meetings].sort(newest).slice(0, RECENT).map((m, i) => (
                  <motion.button key={m.id} className="list-row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                    onClick={() => navigate(`/meetings/${encodeURIComponent(m.id)}`)}>
                    <span className="row-date">{shortDate(m.date)}</span>
                    <div className="row-main">
                      <div className="row-title">{meetingTitle(m)}</div>
                      <div className="row-meta">{m.project_id || "No project"} · {plural(Number(m.total_turns || 0), "turn")}</div>
                    </div>
                    <ArrowRight size={18} className="row-arrow" />
                  </motion.button>
                ))}
            </div>
          </section>
          <aside>
            <div className="block-head"><h2 className="block-title">By project</h2></div>
            {isLoading ? <Skeleton h={200} /> : <ProjectBars meetings={meetings} />}
          </aside>
        </div>
      )}
    </div>
  );
}
