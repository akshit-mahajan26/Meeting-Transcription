/** Meeting detail: header (Ask about it, Manage), tiles, and Summary / Transcript / Speakers tabs. */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Popover from "@radix-ui/react-popover";
import * as Tabs from "@radix-ui/react-tabs";
import { motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BarChart3, CalendarDays, Clock, FileText, MessagesSquare, MessageCircle, Save, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { deleteMeeting, setMeetingProject } from "../api/meetings";
import { deleteError } from "../lib/actions";
import { formatMeetingDate, formatTimestamp, speakerColor, speakerTalkTime } from "../lib/format";
import { useKnownProjects, useMeeting, useMeetings } from "../state/queries";
import { useApp } from "../state/store";
import { Markdown } from "./Markdown";
import { ProjectPicker } from "./ProjectPicker";
import { Transcript } from "./Transcript";
import { EmptyState, FormError, PasswordDialog, Pill, Skeleton, Tiles } from "./ui";

const DELETE_TEXT = "This permanently deletes the meeting, its transcript and its topics from your library. It cannot be undone. "
  + "A meeting synced from Fireflies is not added again by later syncs. To add it back, paste its link on the Ingest page, "
  + "or turn on Bring back deleted meetings there before Sync now.";

function Manage({ meetingId, current, onDelete }: { meetingId: string; current: string | null; onDelete: () => void }) {
  const qc = useQueryClient();
  const { data: all } = useMeetings();
  const projects = useKnownProjects(all);
  const registerProject = useApp((s) => s.registerProject);
  const [choice, setChoice] = useState<string | null>(current ?? "");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const save = async () => {
    if (choice === null) return setError("Enter a project name.");
    const res = await setMeetingProject(meetingId, choice || null);
    if (!res.success) return setError(res.error || "Could not save the project.");
    if (choice) registerProject(choice);
    await qc.invalidateQueries();
    toast.success(choice ? `Moved to ${choice}` : "Removed from its project");
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); setError(""); setChoice(current ?? ""); }}>
      <Popover.Trigger asChild><button className="btn"><SlidersHorizontal size={15} />Manage</button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" align="end" sideOffset={8}>
          <ProjectPicker label="Move to project" projects={projects} value={choice ?? ""} onChange={(v) => { setChoice(v); setError(""); }} />
          <FormError>{error}</FormError>
          <button className="btn btn-block" onClick={() => void save()}><Save size={15} />Save project</button>
          <hr />
          <button className="btn btn-danger btn-block" onClick={() => { setOpen(false); onDelete(); }}><Trash2 size={15} />Delete meeting</button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function MeetingDetailView({ meetingId, onDeleted }: { meetingId: string; onDeleted: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const setScope = useApp((s) => s.setScope);
  const { data: meeting, isLoading, isError } = useMeeting(meetingId);
  const [tab, setTab] = useState("summary");
  const [confirm, setConfirm] = useState(false);

  if (isLoading) return <div className="stack"><Skeleton h={28} w="60%" /><Skeleton h={16} w="40%" /><Skeleton h={78} /><Skeleton h={300} /></div>;
  if (isError || !meeting) return <EmptyState title="Could not load this meeting" text="Is the backend reachable? Try again in a moment." />;

  const turns = meeting.turns ?? [];
  const talk = speakerTalkTime(turns);
  const duration = Math.max(0, ...turns.map((t) => Number(t.end_time || 0)));
  const [day, clock] = formatMeetingDate(meeting.date).split(", ");
  const summary = (meeting.summary || "").trim();
  const turnCounts = new Map<string, number>();
  for (const t of turns) turnCounts.set(t.speaker_name || "Unknown", (turnCounts.get(t.speaker_name || "Unknown") || 0) + 1);
  const maxTalk = talk[0]?.[1] || 1;

  const tabs = [
    { v: "summary", label: "Summary", icon: FileText },
    { v: "transcript", label: "Transcript", icon: MessagesSquare },
    { v: "speakers", label: "Speakers", icon: BarChart3 },
  ];

  return (
    <div className="stack">
      <div className="detail-head">
        <div style={{ flex: 1, minWidth: 240 }}>
          <h2 className="detail-title">{meeting.title || meetingId}</h2>
          <div className="detail-meta">
            <span>{formatMeetingDate(meeting.date)}</span>
            {meeting.project_id ? <Pill tone="accent">{meeting.project_id}</Pill> : <Pill>No project</Pill>}
            <span>From {meeting.source === "fireflies_sync" ? "Fireflies" : "Link"}</span>
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => { setScope({ meetingId, projectId: null }); navigate("/assistant"); }}><MessageCircle size={15} />Ask about it</button>
        <Manage meetingId={meetingId} current={meeting.project_id ?? null} onDelete={() => setConfirm(true)} />
      </div>
      {meeting.purge_at && <div className="banner banner-warn"><Trash2 size={15} />Will be deleted on {formatMeetingDate(meeting.purge_at)}.</div>}
      <Tiles tiles={[
        { label: "Held on", value: day, sub: clock, color: "indigo", icon: <CalendarDays size={16} /> },
        { label: "Turns", value: turns.length, color: "teal", icon: <MessagesSquare size={16} /> },
        { label: "Speakers", value: talk.length, color: "violet", icon: <Users size={16} /> },
        { label: "Duration", value: formatTimestamp(duration), color: "amber", icon: <Clock size={16} /> },
      ]} />
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="tabs-list" aria-label="Meeting sections">
          {tabs.map(({ v, label, icon: Icon }) => (
            <Tabs.Trigger key={v} value={v} className="tab"><Icon size={15} />{label}
              {tab === v && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: "spring", bounce: 0.15, duration: 0.4 }} />}</Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="summary">{summary ? <Markdown>{summary}</Markdown> : <div className="caption">No summary available for this meeting.</div>}</Tabs.Content>
        <Tabs.Content value="transcript"><Transcript meeting={meeting} speakers={talk.map(([s]) => s)} /></Tabs.Content>
        <Tabs.Content value="speakers">
          {!talk.length ? <div className="caption">No speaker data available.</div> : (
            <div className="stack">
              <b style={{ fontSize: "0.9rem" }}>Talk time (minutes)</b>
              <div className="bar-list">
                {talk.map(([spk, secs], i) => (
                  <div key={spk} className="bar-row">
                    <span className="bar-name"><span className="bar-dot" style={{ background: speakerColor(spk) }} />{spk}</span>
                    <div className="bar-track"><motion.div className="bar-fill" style={{ background: speakerColor(spk) }}
                      initial={{ width: 0 }} animate={{ width: `${(secs / maxTalk) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.05, ease: "easeOut" }} /></div>
                    <span className="bar-val">{(secs / 60).toFixed(2)} min · {turnCounts.get(spk) || 0} turns</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Tabs.Content>
      </Tabs.Root>
      <PasswordDialog open={confirm} onOpenChange={setConfirm} title="Delete meeting" text={DELETE_TEXT} confirmLabel="Delete"
        onConfirm={async (pw) => {
          const res = await deleteMeeting(meetingId, pw);
          if (!res.success) return deleteError(res);
          await qc.invalidateQueries();
          toast.success("Meeting deleted.");
          onDeleted();
          return null;
        }} />
    </div>
  );
}
