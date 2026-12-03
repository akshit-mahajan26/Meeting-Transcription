/** Ingest: the Fireflies card and the Add a meeting card side by side, then Ingestion status. */
import { useCallback, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, Info, Plus, RefreshCw } from "lucide-react";
import { ingestLink } from "../api/meetings";
import { FirefliesPanel } from "../components/FirefliesPanel";
import { MeetingTable } from "../components/MeetingTable";
import { ProjectPicker } from "../components/ProjectPicker";
import { EmptyState, Field, FormError, PageHeader, SectionTitle, Skeleton, Spinner, Tiles } from "../components/ui";
import { countByStatus, filterRows, GROUP_TONE, STATUS_LABELS, TILES } from "../lib/status";
import { useKnownProjects, useMeetings } from "../state/queries";
import { useApp } from "../state/store";

const LINK_HELP = "Supported: a Fireflies meeting link (https://app.fireflies.ai/view/Title::ID or /view/ID), or a direct .mp3, .mp4, .wav or .m4a URL.";

function AddMeeting() {
  const qc = useQueryClient();
  const { data: meetings } = useMeetings();
  const projects = useKnownProjects(meetings);
  const { ingestProject, setIngestProject, registerProject } = useApp();
  const [link, setLink] = useState("");
  const [title, setTitle] = useState("");
  const [project, setProject] = useState<string | null>(ingestProject && projects.includes(ingestProject) ? ingestProject : projects[0] ?? null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ tone: "good" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!link.trim()) return setError("Paste a meeting link.");
    if (!project) return setError("Enter a name for the new project.");
    setBusy(true);
    const res = await ingestLink(link.trim(), project, title || null);
    setBusy(false);
    if (!res.success) return setError(res.error || "Could not add the meeting.");
    registerProject(project);
    setIngestProject(project);
    setLink(""); setTitle("");
    await qc.invalidateQueries();
    if (res.data?.already_ingested) {
      setNotice({ tone: "info", text: "This meeting is already in your library. It is only re-processed if its transcript has changed in Fireflies." });
    } else {
      toast.success(`Queued for project ${project}`);
      setNotice({ tone: "good", text: "Queued. It appears in Ingestion status below as Queued, then Processing, then Processed or Failed." });
    }
  };

  return (
    <form className="card card-lg" onSubmit={submit}>
      <div className="ing-head"><span className="ing-icon"><Plus size={18} /></span>
        <div><div className="section-title">Add a meeting</div><div className="section-sub">Paste a Fireflies meeting link or a direct recording URL.</div></div></div>
      <Field label="Meeting link" hint={LINK_HELP}>
        <input className="input" placeholder="https://app.fireflies.ai/view/Meeting-Title::01KT43KCH4XRVKJT1E65YNT051" value={link}
          onChange={(e) => { setLink(e.target.value); setError(""); }} onPaste={() => setNotice(null)} />
      </Field>
      <div className="grid-2">
        <Field label="Title (optional)"><input className="input" placeholder="Taken from the link when blank" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="field"><ProjectPicker label="Project" projects={projects} allowNone={false} value={project ?? ""} onChange={(p) => { setProject(p); setError(""); }} /></div>
      </div>
      <FormError>{error}</FormError>
      {notice && <div className={`banner banner-${notice.tone}`}>{notice.tone === "good" ? <CheckCircle2 size={15} /> : <Info size={15} />}<span className="grow">{notice.text}</span></div>}
      <div className="card-foot"><span className="spacer" />
        <button className="btn btn-primary" disabled={busy}>{busy ? <><Spinner />Submitting…</> : <><Plus size={15} />Add meeting</>}</button></div>
    </form>
  );
}

function IngestionStatus({ syncRunning }: { syncRunning: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: meetings = [], isLoading, isFetching } = useMeetings(syncRunning); // polls every 5 s while busy
  const [status, setStatus] = useState("All");
  const [source, setSource] = useState("All");
  const counts = countByStatus(meetings);
  const failed = (counts.retrying || 0) + (counts.needs_attention || 0);
  const rows = filterRows(meetings, status, source);
  return (
    <section className="card card-lg">
      <SectionTitle title="Ingestion status" sub="Every meeting in your account and where it is in processing.">
        <button className="btn btn-sm" onClick={() => void qc.invalidateQueries()}><RefreshCw size={14} className={isFetching ? "spin" : ""} />Refresh</button>
      </SectionTitle>
      <Tiles tiles={TILES.map((k) => ({
        label: STATUS_LABELS[k], value: counts[k] || 0, tone: counts[k] ? GROUP_TONE[k] : null,
        selected: status === STATUS_LABELS[k], onClick: () => setStatus((s) => (s === STATUS_LABELS[k] ? "All" : STATUS_LABELS[k])),
      }))} />
      {failed > 0 && (
        <div className="row"><span className="muted">{failed} failed. Retry or delete failed meetings on the Meetings page, in the Failed view.</span>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate("/meetings?view=failed")}>Open Failed view<ArrowRight size={14} /></button></div>
      )}
      <div className="row">
        <Field label="Status"><select className="select" value={status} onChange={(e) => setStatus(e.target.value)} style={{ minWidth: 180 }}>
          {["All", ...Object.values(STATUS_LABELS)].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Source"><select className="select" value={source} onChange={(e) => setSource(e.target.value)} style={{ minWidth: 160 }}>
          {["All", "Link", "Fireflies"].map((s) => <option key={s}>{s}</option>)}</select></Field>
      </div>
      {isLoading ? <Skeleton h={200} /> : !rows.length
        ? <EmptyState title="Nothing to show" text={meetings.length ? "No meetings match these filters." : "Add a meeting above to get started."} />
        : <MeetingTable rows={rows} />}
    </section>
  );
}

export function IngestPage() {
  const [syncRunning, setSyncRunning] = useState(false);
  const onRunning = useCallback((r: boolean) => setSyncRunning(r), []);
  return (
    <div className="stack">
      <PageHeader eyebrow="Ingest" title="Bring your meetings in." sub="Connect Fireflies, add meetings by link, and follow every ingestion." />
      <div className="split split-1-1">
        <FirefliesPanel onRunning={onRunning} />
        <AddMeeting />
      </div>
      <IngestionStatus syncRunning={syncRunning} />
    </div>
  );
}
