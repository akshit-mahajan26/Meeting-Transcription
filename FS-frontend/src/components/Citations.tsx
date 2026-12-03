/** Source chips under an answer; each opens a popover with the quote (positions itself, never clipped). */
import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Clock, User } from "lucide-react";
import { formatTimestamp } from "../lib/format";
import type { Citation } from "../lib/types";

function Chip({ c, i }: { c: Citation; i: number }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const label = c.meeting_title || "Meeting";
  const start = formatTimestamp(c.start_time);
  const span = c.end_time !== null && c.end_time !== undefined ? `${start} – ${formatTimestamp(c.end_time)}` : start;
  const quote = c.exact_raw_text || c.topic_context || "Referenced in transcript";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="chip" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
          <span className="chip-num">[{i}]</span><span className="chip-label">{label}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="cite-pop" side="top" align="start" sideOffset={8} collisionPadding={12}
          onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="popover-top">
            <span className="popover-badge">Source [{i}]</span>
            <span className="popover-time"><Clock size={11} />{span}</span>
          </div>
          <div className="popover-title">{label}</div>
          <div className="popover-speaker"><User size={12} />{c.speaker || "Unknown"}</div>
          <div className="popover-quote">“{quote}”</div>
          <div className="popover-foot">
            <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><CheckCircle2 size={12} />Verified provenance</span>
            {c.meeting_id && <button type="button" onClick={() => navigate(`/meetings/${encodeURIComponent(c.meeting_id!)}`)}>Open meeting →</button>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Citations({ citations }: { citations?: Citation[] }) {
  if (!citations?.length) return null;
  return (
    <div className="sources">
      <span className="sources-label">Sources:</span>
      {citations.map((c, i) => <Chip key={i} c={c} i={i + 1} />)}
    </div>
  );
}
