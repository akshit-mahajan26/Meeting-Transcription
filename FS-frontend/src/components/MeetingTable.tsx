/** Sortable meeting status table, with optional row selection (Failed view). */
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { formatMeetingDate } from "../lib/format";
import { nextStepText, reasonText, sourceLabel, statusText, toneOf } from "../lib/status";
import type { Meeting } from "../lib/types";

type Col = "title" | "source" | "project" | "status" | "reason" | "next" | "updated";
const COLUMNS: { k: Col; label: string; cls?: string; get: (m: Meeting) => string }[] = [
  { k: "title", label: "Meeting", cls: "mid", get: (m) => m.title || m.id },
  { k: "source", label: "Source", get: sourceLabel },
  { k: "project", label: "Project", get: (m) => m.project_id || "—" },
  { k: "status", label: "Status", cls: "mid", get: statusText },
  { k: "reason", label: "Reason", cls: "wide", get: reasonText },
  { k: "next", label: "Next step", cls: "mid", get: nextStepText },
  { k: "updated", label: "Last updated", get: (m) => m.updated_at || "" },
];

/** Status cells take their tone's color; the title cell is emphasised. */
function cellClass(col: Col, m: Meeting, base?: string): string | undefined {
  const extra = col === "status" ? `tone-text tone-${toneOf(m)}` : col === "title" ? "title-cell" : "";
  return [base, extra].filter(Boolean).join(" ") || undefined;
}

interface Props {
  rows: Meeting[];
  hide?: Col[];
  selected?: Set<string>;
  onSelect?: (ids: Set<string>) => void;
}

export function MeetingTable({ rows, hide = [], selected, onSelect }: Props) {
  const [sort, setSort] = useState<{ k: Col; dir: 1 | -1 } | null>(null);
  const cols = COLUMNS.filter((c) => !hide.includes(c.k));
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = COLUMNS.find((c) => c.k === sort.k)!;
    return [...rows].sort((a, b) => col.get(a).localeCompare(col.get(b)) * sort.dir);
  }, [rows, sort]);
  const allOn = !!selected && rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) => {
    if (!selected || !onSelect) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onSelect(next);
  };
  const cycle = (k: Col) => setSort((s) => (s?.k !== k ? { k, dir: 1 } : s.dir === 1 ? { k, dir: -1 } : null));

  return (
    <div className="table-wrap scroll-thin">
      <table className="table">
        <thead>
          <tr>
            {onSelect && (
              <th style={{ width: 36 }}>
                <input type="checkbox" className="check" aria-label="Select all" checked={allOn}
                  onChange={() => onSelect(allOn ? new Set() : new Set(rows.map((r) => r.id)))} />
              </th>
            )}
            {cols.map((c) => (
              <th key={c.k} aria-sort={sort?.k === c.k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                <button onClick={() => cycle(c.k)}>{c.label}
                  {sort?.k !== c.k ? <ArrowUpDown size={12} opacity={0.4} /> : sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((m) => {
            const on = selected?.has(m.id);
            return (
              <tr key={m.id} className={on ? "sel" : ""} onClick={onSelect ? () => toggle(m.id) : undefined} style={onSelect ? { cursor: "pointer" } : undefined}>
                {onSelect && <td><input type="checkbox" className="check" checked={!!on} onChange={() => toggle(m.id)} onClick={(e) => e.stopPropagation()} aria-label={`Select ${m.title || m.id}`} /></td>}
                {cols.map((c) => (
                  <td key={c.k} className={cellClass(c.k, m, c.cls)}>
                    {c.k === "updated" ? formatMeetingDate(m.updated_at) : c.get(m)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
