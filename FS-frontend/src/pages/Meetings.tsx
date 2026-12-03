/** Meetings: Library (searchable list + detail) and Failed (retry or delete). URL: /meetings/:id, ?view=failed, ?project=. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CloudUpload, Search } from "lucide-react";
import { FailedView } from "../components/FailedView";
import { MeetingDetailView } from "../components/MeetingDetail";
import { EmptyState, PageHeader, Segmented, Skeleton } from "../components/ui";
import { meetingTitle, plural, shortDate } from "../lib/format";
import { failedMeetings, filterByProject } from "../lib/status";
import type { Meeting } from "../lib/types";
import { processedOnly, useMeetings } from "../state/queries";

const LIST_LIMIT = 200; // rows in the library list; search narrows the rest
const ALL = "All projects";
const NONE = "No project";

function Library({ meetings, loading }: { meetings: Meeting[]; loading: boolean }) {
  const navigate = useNavigate();
  const { meetingId } = useParams();
  const [params, setParams] = useSearchParams();
  const [needle, setNeedle] = useState("");
  const project = params.get("project") || ALL;
  const projects = useMemo(() => [...new Set(meetings.map((m) => m.project_id).filter(Boolean) as string[])].sort(), [meetings]);
  const listRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => filterByProject(meetings, project)
    .filter((m) => meetingTitle(m).toLowerCase().includes(needle.trim().toLowerCase())), [meetings, project, needle]);

  // A meeting opened by link (Overview, palette, a citation) is shown even when the filters would hide it.
  const linked = meetingId && meetings.some((m) => m.id === meetingId) ? meetingId : null;
  const picked = linked ?? shown[0]?.id ?? null;
  const open = (id: string) => navigate(`/meetings/${encodeURIComponent(id)}${params.toString() ? `?${params}` : ""}`, { replace: !!meetingId });

  useEffect(() => { // keep the selected row in view
    listRef.current?.querySelector(".list-row.selected")?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = shown.findIndex((m) => m.id === picked);
    const next = shown[Math.min(Math.max(i + (e.key === "ArrowDown" ? 1 : -1), 0), shown.length - 1)];
    if (next) open(next.id);
  };

  if (!loading && !meetings.length) {
    return (
      <EmptyState title="No meetings yet" text="Connect Fireflies or paste a meeting link on the Ingest page.">
        <button className="btn btn-primary" onClick={() => navigate("/ingest")}><CloudUpload size={16} />Go to Ingest</button>
      </EmptyState>
    );
  }

  return (
    <div className="split split-list">
      <section className="card list-panel" onKeyDown={onKey}>
        <div className="input-wrap"><Search size={16} />
          <input className="input" placeholder="Search by title…  (↑ ↓ to move)" value={needle} onChange={(e) => setNeedle(e.target.value)} aria-label="Search meetings" /></div>
        <select className="select" aria-label="Project" value={project}
          onChange={(e) => { const p = new URLSearchParams(params); if (e.target.value === ALL) p.delete("project"); else p.set("project", e.target.value); setParams(p); }}>
          {[ALL, NONE, ...projects].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <div className="caption">{plural(shown.length, "meeting")}{shown.length > LIST_LIMIT ? `, first ${LIST_LIMIT} listed` : ""}</div>
        <div className="rows list-scroll scroll-thin" ref={listRef} role="listbox" aria-label="Meetings" tabIndex={0}>
          {loading ? [0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={46} />) : shown.slice(0, LIST_LIMIT).map((m) => (
            <button key={m.id} role="option" aria-selected={m.id === picked} className={`list-row${m.id === picked ? " selected" : ""}`} onClick={() => open(m.id)}>
              <div className="row-main">
                <div className="row-title">{meetingTitle(m)}</div>
                <div className="row-meta">{shortDate(m.date)} · {m.project_id || NONE} · {plural(Number(m.total_turns || 0), "turn")}</div>
              </div>
            </button>
          ))}
        </div>
      </section>
      <section className="card card-lg">
        {picked ? <MeetingDetailView key={picked} meetingId={picked} onDeleted={() => navigate("/meetings", { replace: true })} />
          : loading ? <Skeleton h={300} /> : <EmptyState title="No meetings match" text="Change the search or the project filter." />}
      </section>
    </div>
  );
}

export function MeetingsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: all = [], isLoading } = useMeetings();
  const view = params.get("view") === "failed" ? "failed" : "library";
  const processed = processedOnly(all);
  const failed = failedMeetings(all);
  return (
    <div>
      <PageHeader eyebrow="Meetings" title="Your library." sub="Browse your library, read transcripts, and manage your meetings.">
        <Segmented label="View" value={view}
          onChange={(v) => (v === "failed" ? setParams({ view: "failed" }) : navigate("/meetings"))}
          options={[
            { value: "library", label: <>Library <span className="count">{processed.length}</span></> },
            { value: "failed", label: <>Failed <span className="count">{failed.length}</span></> },
          ]} />
      </PageHeader>
      {view === "failed" ? <FailedView meetings={all} /> : <Library meetings={processed} loading={isLoading} />}
    </div>
  );
}
