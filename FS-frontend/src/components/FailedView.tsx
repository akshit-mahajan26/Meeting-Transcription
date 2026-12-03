/** Meetings page, Failed view: every failed meeting with its reason, and Retry / Delete for the selected rows. */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Info, RotateCcw, Trash2, X } from "lucide-react";
import { deleteMeeting, retryMeeting } from "../api/meetings";
import { deleteMessage, deleteRows, retryRows } from "../lib/actions";
import { failedMeetings } from "../lib/status";
import type { Meeting } from "../lib/types";
import { MeetingTable } from "./MeetingTable";
import { EmptyState, PasswordDialog, Spinner } from "./ui";

export function FailedView({ meetings }: { meetings: Meeting[] }) {
  const qc = useQueryClient();
  const rows = failedMeetings(meetings);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const picked = rows.filter((r) => selected.has(r.id));

  if (!rows.length) {
    return <EmptyState icon={<CheckCircle2 size={28} />} title="No failed meetings" text="Every meeting in your account was ingested, or is still being processed." />;
  }

  const retry = async () => {
    setBusy(true);
    setMsg(await retryRows(picked, retryMeeting));
    setBusy(false);
    setSelected(new Set());
    await qc.invalidateQueries();
  };

  return (
    <div className="stack">
      <div className="caption">Meetings marked Retrying are retried automatically. The others need you: fix the cause and press Retry, or delete them. Select rows to act on them.</div>
      <AnimatePresence initial={false}>
        {picked.length > 0 && (
          <motion.div className="action-bar" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <b style={{ fontSize: "0.86rem" }}>{picked.length} selected</b>
            <span className="spacer" />
            <button className="btn btn-primary btn-sm" onClick={() => void retry()} disabled={busy}>{busy ? <Spinner size={14} /> : <RotateCcw size={14} />}Retry</button>
            <button className="btn btn-danger btn-sm" onClick={() => setConfirm(true)} disabled={busy}><Trash2 size={14} />Delete</button>
            <button className="btn btn-ghost btn-sm icon-btn" onClick={() => setSelected(new Set())} aria-label="Clear selection"><X size={14} /></button>
          </motion.div>
        )}
      </AnimatePresence>
      <MeetingTable rows={rows} hide={["project"]} selected={selected} onSelect={setSelected} />
      {msg && <div className="banner banner-info"><Info size={15} /><span className="grow">{msg}</span><button className="btn btn-ghost btn-sm icon-btn" onClick={() => setMsg("")} aria-label="Dismiss"><X size={14} /></button></div>}
      <PasswordDialog open={confirm} onOpenChange={setConfirm} title="Delete meetings" confirmLabel="Delete"
        text={`Permanently delete the ${picked.length} selected meeting(s)? This cannot be undone.`}
        onConfirm={async (pw) => {
          const { deleted, failures, wrongPassword } = await deleteRows(picked, pw, deleteMeeting);
          if (wrongPassword && !deleted && !failures.length) return "Incorrect password.";
          setMsg(deleteMessage(deleted, failures) + (wrongPassword ? " Stopped: incorrect password." : ""));
          setSelected(new Set());
          await qc.invalidateQueries();
          return null;
        }} />
    </div>
  );
}
