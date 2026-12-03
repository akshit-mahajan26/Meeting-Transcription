/** Transcript tab: search, speaker chips, download, and a virtualized list (smooth for very long meetings). */
import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Download, Search, X } from "lucide-react";
import { downloadText, initials, speakerColor, transcriptToMarkdown } from "../lib/format";
import type { MeetingDetail } from "../lib/types";
import { TurnCard } from "./TurnCard";
import { EmptyState } from "./ui";

export function Transcript({ meeting, speakers }: { meeting: MeetingDetail; speakers: string[] }) {
  const turns = meeting.turns ?? [];
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => turns.filter((t) => {
    const spk = t.speaker_name || "Unknown";
    return (!picked.length || picked.includes(spk))
      && (!q || (t.text || "").toLowerCase().includes(q) || spk.toLowerCase().includes(q));
  }), [turns, picked, q]);

  const parentRef = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: shown.length, getScrollElement: () => parentRef.current, estimateSize: () => 92, overscan: 8, gap: 6 });
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

  return (
    <div className="stack" style={{ gap: "0.75rem" }}>
      <div className="row">
        <div className="input-wrap" style={{ flex: 1, minWidth: 200 }}>
          <Search size={16} />
          <input className="input" placeholder="Search text or speaker…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search transcript" />
        </div>
        <button className="btn" onClick={() => downloadText(`${meeting.id}.md`, transcriptToMarkdown(meeting, shown))}><Download size={15} />Download transcript</button>
      </div>
      {speakers.length > 1 && (
        <div className="chips" role="group" aria-label="Filter by speaker">
          {speakers.map((s) => (
            <button key={s} type="button" className={`chip-toggle${picked.includes(s) ? " on" : ""}`} aria-pressed={picked.includes(s)} onClick={() => toggle(s)}>
              <span className="dot" style={{ background: speakerColor(s) }}>{initials(s)}</span>{s}
            </button>
          ))}
          {picked.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setPicked([])}><X size={13} />All speakers</button>}
        </div>
      )}
      <div className="caption">Showing {shown.length} of {turns.length} turns</div>
      {!shown.length ? <EmptyState title="No turns match" text="Change the search or the speaker filter." /> : (
        <div ref={parentRef} className="transcript-scroll scroll-thin">
          <div style={{ height: virt.getTotalSize(), position: "relative" }}>
            {virt.getVirtualItems().map((v) => (
              <div key={v.key} data-index={v.index} ref={virt.measureElement} style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${v.start}px)` }}>
                <TurnCard turn={shown[v.index]} needle={query.trim()} onSpeaker={(s) => setPicked([s])} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
