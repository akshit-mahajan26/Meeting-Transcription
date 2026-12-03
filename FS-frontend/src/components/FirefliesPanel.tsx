/** Ingest page, Fireflies card: connect, then auto-sync, sync now, sync project and disconnect. Polls while syncing. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { KeyRound, Link2, Link2Off, RefreshCw, Save, Settings } from "lucide-react";
import * as ff from "../api/fireflies";
import { fmtDate, purgeDateOr7Days, statusLines } from "../lib/fireflies";
import { keys, useFirefliesStatus, useKnownProjects, useMeetings } from "../state/queries";
import { useApp } from "../state/store";
import { ProjectPicker } from "./ProjectPicker";
import { Field, FormError, PasswordDialog, Pill, Skeleton, Spinner, Switch } from "./ui";

const KEY_URL = "https://app.fireflies.ai/integrations/custom/fireflies";
const SYNC_CAPTION = "New meetings from Fireflies go into this project. Meetings already stored keep their project; change those on the Meetings page.";

function Head({ state, detail, children }: { state: "Not connected" | "Connected" | "Syncing"; detail: string; children?: ReactNode }) {
  const tone = state === "Connected" ? "good" : state === "Syncing" ? "accent" : "neutral";
  return (
    <div className="ing-head">
      <span className="ing-icon"><Link2 size={18} /></span>
      <div style={{ flex: 1 }}>
        <div className="section-title">Fireflies <Pill tone={tone} live={state === "Syncing"}>{state}</Pill></div>
        <div className="section-sub">{detail}</div>
      </div>
      {children}
    </div>
  );
}

function NotLinked({ projects }: { projects: string[] }) {
  const qc = useQueryClient();
  const registerProject = useApp((s) => s.registerProject);
  const [apiKey, setApiKey] = useState("");
  const [password, setPassword] = useState("");
  const [project, setProject] = useState<string | null>("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || !password) return setError("Enter your Fireflies API key and your platform password.");
    setBusy(true);
    const res = await ff.firefliesConnect(password, apiKey.trim(), project || null);
    setBusy(false);
    setApiKey(""); setPassword(""); // secrets never outlive an attempt
    if (res.success) {
      if (project) registerProject(project);
      toast.success("Fireflies connected");
      await qc.invalidateQueries({ queryKey: keys.fireflies });
    } else setError(res.status_code === 403 ? "Incorrect password." : res.error || "Something went wrong.");
  };
  return (
    <form className="stack" onSubmit={submit} style={{ gap: "1rem" }}>
      <Head state="Not connected" detail="Link your Fireflies account to bring in every meeting it can see." />
      <div className="row">
        <a className="btn" href={KEY_URL} target="_blank" rel="noreferrer"><KeyRound size={15} />Get my API key</a>
        <span className="caption">Log in to Fireflies, copy the API key on that page, paste it here.</span>
      </div>
      <div className="grid-2">
        <Field label="Fireflies API key"><input className="input" type="password" autoComplete="off" value={apiKey} onChange={(e) => { setApiKey(e.target.value); setError(""); }} /></Field>
        <Field label="Your platform password"><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} /></Field>
      </div>
      <ProjectPicker label="Sync project (optional)" projects={projects} value={project ?? ""} onChange={setProject}
        hint="All meetings synced from this Fireflies account go into this project. Leave as No project to sort them later on the Meetings page." />
      <FormError>{error}</FormError>
      <div className="card-foot"><span className="spacer" />
        <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <Link2 size={15} />}Connect</button></div>
    </form>
  );
}

function SettingsMenu({ status, projects, onDisconnect }: { status: ff.FirefliesStatus; projects: string[]; onDisconnect: () => void }) {
  const qc = useQueryClient();
  const registerProject = useApp((s) => s.registerProject);
  const current = status.sync_project || "";
  const [open, setOpen] = useState(false);
  const [project, setProject] = useState<string | null>(current);
  const [error, setError] = useState("");
  const save = async () => {
    if (project === null) return;
    const res = await ff.firefliesUpdateSettings({ sync_project: project });
    if (!res.success) return setError(res.error || "Something went wrong.");
    if (project) registerProject(project);
    await qc.invalidateQueries({ queryKey: keys.fireflies });
    toast.success("Sync project saved");
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); setProject(current); setError(""); }}>
      <Popover.Trigger asChild><button className="btn btn-sm"><Settings size={15} />Settings</button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" align="end" sideOffset={8}>
          <ProjectPicker label="Sync project" projects={[...(current ? [current] : []), ...projects.filter((p) => p !== current)]}
            value={project ?? ""} onChange={setProject} hint={SYNC_CAPTION} />
          <FormError>{error}</FormError>
          <button className="btn btn-block" disabled={project === null} onClick={() => void save()}><Save size={15} />Save project</button>
          <hr />
          <button className="btn btn-danger btn-block" onClick={() => { setOpen(false); onDisconnect(); }}><Link2Off size={15} />Disconnect</button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Linked({ status, projects }: { status: ff.FirefliesStatus; projects: string[] }) {
  const qc = useQueryClient();
  const running = !!status.sync_running;
  const [restore, setRestore] = useState(false);
  const [disconnect, setDisconnect] = useState(false);
  const deleted = Number(status.deleted_meetings || 0);
  const skipped = status.last_sync_result?.skipped_other_account_meetings ?? [];
  const pendingCount = status.pending_deletion?.meetings ?? 0;

  const setAuto = async (auto: boolean) => {
    const res = await ff.firefliesUpdateSettings({ auto_sync: auto });
    if (!res.success) toast.error(res.error || "Something went wrong.");
    await qc.invalidateQueries({ queryKey: keys.fireflies });
  };
  const sync = async () => {
    const res = await ff.firefliesSync(restore);
    if (!res.success) return void toast.error(res.error || "Something went wrong.");
    setRestore(false); // applies to this sync only
    toast.success("Sync started");
    await qc.invalidateQueries({ queryKey: keys.fireflies });
  };

  return (
    <div className="stack" style={{ gap: "1rem" }}>
      <Head state={running ? "Syncing" : "Connected"} detail="Meetings from your Fireflies account">
        <SettingsMenu status={status} projects={projects} onDisconnect={() => setDisconnect(true)} />
      </Head>
      {status.account_email && (
        <div className="ff-account"><span className="ff-avatar">{status.account_email[0].toUpperCase()}</span>
          <span><span className="ff-account-label">Linked account</span><span className="ff-account-email">{status.account_email}</span></span></div>
      )}
      <div className="row" style={{ gap: "1.5rem" }}>
        <Switch label="Auto-sync" checked={!!status.auto_sync} onChange={(v) => void setAuto(v)} title="Syncs this account automatically in the background." />
        {deleted > 0 && <Switch label={`Bring back deleted meetings (${deleted})`} checked={restore} onChange={setRestore}
          title="Applies to the next Sync now only (auto-sync never brings them back). Deleted meetings that are still in your Fireflies account are added to your library again. Turns itself off after the sync." />}
      </div>
      <div className="card-foot">
        <div className="ff-lines" aria-live="polite">{statusLines(status).map((l) => <span key={l}>{l}</span>)}</div>
        <button className="btn btn-primary" disabled={running} onClick={() => void sync()}><RefreshCw size={15} className={running ? "spin" : ""} />Sync now</button>
      </div>
      {skipped.length > 0 && (
        <details className="skipped"><summary>{skipped.length} meetings skipped: already in another account on this platform</summary>
          <ul>{skipped.map((s, i) => <li key={s.id ?? i}>{s.title || s.id}</li>)}</ul></details>
      )}
      <PasswordDialog open={disconnect} onOpenChange={setDisconnect} title="Disconnect Fireflies" confirmLabel="Disconnect"
        text={`Disconnecting removes your Fireflies API key from this platform now. The ${pendingCount} meetings synced from Fireflies will be permanently deleted on ${purgeDateOr7Days(status)} (7 days from now). Meetings you added by link are not affected. Reconnecting the same Fireflies account before then keeps them. Your key still works at Fireflies: to revoke it, regenerate it in Fireflies (Integrations → Fireflies API).`}
        onConfirm={async (pw) => {
          const res = await ff.firefliesDisconnect(pw);
          if (!res.success) return res.status_code === 403 ? "Incorrect password." : res.error || "Something went wrong.";
          toast.success("Fireflies disconnected");
          await qc.invalidateQueries();
          return null;
        }} />
    </div>
  );
}

/** Returns nothing; reports `running` up so the status table can poll while a sync runs. */
export function FirefliesPanel({ onRunning }: { onRunning: (running: boolean) => void }) {
  const qc = useQueryClient();
  const { data: status, isLoading, error } = useFirefliesStatus();
  const { data: meetings } = useMeetings();
  const projects = useKnownProjects(meetings);
  const running = !!status?.sync_running;
  const was = useRef(running);
  useEffect(() => {
    onRunning(running);
    if (was.current && !running) void qc.invalidateQueries({ queryKey: keys.meetings }); // sync finished: refresh the rest
    was.current = running;
  }, [running, onRunning, qc]);

  return (
    <section className="card card-lg">
      {isLoading ? <><Skeleton h={38} w="60%" /><Skeleton h={120} /></>
        : error ? <div className="banner banner-bad">{(error as Error).message || "Something went wrong."}</div>
          : status?.linked ? <Linked status={status} projects={projects} /> : <NotLinked projects={projects} />}
      {status?.pending_deletion && (
        <div className="banner banner-warn">{status.pending_deletion.meetings ?? 0} synced meetings will be deleted on {fmtDate(status.pending_deletion.purge_at)}.</div>
      )}
    </section>
  );
}
