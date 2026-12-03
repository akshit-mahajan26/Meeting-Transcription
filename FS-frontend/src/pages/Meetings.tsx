/**
 * Meetings: Library (searchable card grid; a meeting opens in a side drawer) and Failed (retry or delete).
 * URL: /meetings/:id opens the drawer, ?view=failed shows Failed, ?project= filters the library.
 */
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "motion/react";
import { CalendarDays, CloudUpload, MessagesSquare, Search, X } from "lucide-react";
import { FailedView } from "../components/FailedView";
import { MeetingDetailView } from "../components/MeetingDetail";
import { colorFor, EmptyState, PageHeader, Pill, Segmented, Skeleton } from "../components/ui";
import { meetingTitle, plural, shortDate } from "../lib/format";
import { failedMeetings, filterByProject } from "../lib/status";
import type { Meeting } from "../lib/types";
import { processedOnly, useMeetings } from "../state/queries";

const GRID_LIMIT = 200; // cards shown at once; search narrows the rest
const ALL = "All projects";
const NONE = "No project";

function MeetingCard({ meeting, open, onOpen, index }: { meeting: Meeting; open: boolean; onOpen: () => void; index: number }) {
  const project = meeting.project_id || NONE;
  return (
    <motion.button type="button" className={`meeting-card c-${colorFor(project)}${open ? " open" : ""}`} onClick={onOpen}
      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 12) * 0.03 }}>
      <div className="meeting-card-title">{meetingTitle(meeting)}</div>
      <div><Pill tone={meeting.project_id ? "accent" : "neutral"}>{project}</Pill></div>
      <div className="meeting-card-foot">
        <span className="row" style={{ gap: 5 }}><CalendarDays size={14} />{shortDate(meeting.date)}</span>
        <span className="spacer" />
        <span className="row" style={{ gap: 5 }}><MessagesSquare size={14} />{plural(Number(meeting.total_turns || 0), "turn")}</span>
      </div>
    </motion.button>
  );
}

/** The open meeting, in a drawer that slides in from the right. */
function MeetingDrawer({ meetingId, onClose }: { meetingId: string | undefined; onClose: () => void }) {
  return (
    <Dialog.Root open={!!meetingId} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="drawer scroll-thin" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Meeting details</Dialog.Title>
          <Dialog.Close asChild>
            <button className="btn btn-ghost icon-btn drawer-close" aria-label="Close"><X size={18} /></button>
          </Dialog.Close>
          {meetingId && <MeetingDetailView key={meetingId} meetingId={meetingId} onDeleted={onClose} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Library({ meetings, loading }: { meetings: Meeting[]; loading: boolean }) {
  const navigate = useNavigate();
  const { meetingId } = useParams();
  const [params, setParams] = useSearchParams();
  const [needle, setNeedle] = useState("");
  const project = params.get("project") || ALL;
  const query = params.toString() ? `?${params}` : "";

  const projects = useMemo(
    () => [...new Set(meetings.map((m) => m.project_id).filter(Boolean) as string[])].sort(),
    [meetings],
  );
  const shown = useMemo(() => {
    const words = needle.trim().toLowerCase();
    return filterByProject(meetings, project).filter((m) => meetingTitle(m).toLowerCase().includes(words));
  }, [meetings, project, needle]);

  const setProject = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === ALL) next.delete("project");
    else next.set("project", value);
    setParams(next);
  };

  if (!loading && !meetings.length) {
    return (
      <EmptyState title="No meetings yet" text="Connect Fireflies or paste a meeting link on the Ingest page.">
        <button className="btn btn-primary" onClick={() => navigate("/ingest")}><CloudUpload size={16} />Go to Ingest</button>
      </EmptyState>
    );
  }

  return (
    <>
      <div className="toolbar">
        <div className="input-wrap">
          <Search size={16} />
          <input className="input" placeholder="Search by title…" value={needle} onChange={(e) => setNeedle(e.target.value)} aria-label="Search meetings" />
        </div>
        <select className="select" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          {[ALL, NONE, ...projects].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <span className="caption">{plural(shown.length, "meeting")}{shown.length > GRID_LIMIT ? `, first ${GRID_LIMIT} shown` : ""}</span>
      </div>

      {loading ? (
        <div className="meeting-grid">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={170} />)}</div>
      ) : !shown.length ? (
        <EmptyState title="No meetings match" text="Change the search or the project filter." />
      ) : (
        <div className="meeting-grid">
          {shown.slice(0, GRID_LIMIT).map((m, i) => (
            <MeetingCard key={m.id} meeting={m} index={i} open={m.id === meetingId}
              onOpen={() => navigate(`/meetings/${encodeURIComponent(m.id)}${query}`)} />
          ))}
        </div>
      )}

      <MeetingDrawer meetingId={meetingId} onClose={() => navigate(`/meetings${query}`, { replace: true })} />
    </>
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
      <PageHeader eyebrow="Meetings" title="Your library" sub="Browse your meetings, read transcripts, and manage projects.">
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
