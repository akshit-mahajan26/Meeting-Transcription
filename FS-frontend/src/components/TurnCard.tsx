/** One transcript turn: speaker avatar (click to filter by speaker), name, turn number, time span, text. */
import { memo, type ReactNode } from "react";
import { formatTimestamp, initials, speakerColor } from "../lib/format";
import type { Turn } from "../lib/types";

/** Wrap case-insensitive matches of `needle` in <mark> (text stays escaped: React renders strings). */
export function highlight(text: string, needle: string): ReactNode {
  if (!needle) return text;
  const lower = text.toLowerCase();
  const n = needle.toLowerCase();
  const out: ReactNode[] = [];
  let i = 0;
  for (let hit = lower.indexOf(n); hit !== -1; hit = lower.indexOf(n, i)) {
    if (hit > i) out.push(text.slice(i, hit));
    out.push(<mark key={hit}>{text.slice(hit, hit + n.length)}</mark>);
    i = hit + n.length;
  }
  out.push(text.slice(i));
  return out;
}

export const TurnCard = memo(function TurnCard({ turn, needle, onSpeaker }: { turn: Turn; needle: string; onSpeaker?: (name: string) => void }) {
  const spk = turn.speaker_name || "Unknown";
  return (
    <div className="turn">
      <button type="button" className="avatar" style={{ background: speakerColor(spk) }} title={`Show only ${spk}`}
        onClick={() => onSpeaker?.(spk)}>{initials(spk)}</button>
      <div className="turn-body">
        <div className="turn-head">
          <span className="turn-spk">{highlight(spk, needle)} <span className="turn-num">#{turn.turn_number || 0}</span></span>
          <span className="turn-time">{formatTimestamp(turn.start_time)} – {formatTimestamp(turn.end_time)}</span>
        </div>
        <div className="turn-text">{highlight(turn.text || "", needle)}</div>
      </div>
    </div>
  );
});
