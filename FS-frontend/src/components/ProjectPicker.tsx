/** A project select with "Add new project…", which reveals a name field. */
import { useState } from "react";
import { Field } from "./ui";

export const NO_PROJECT = "No project";
export const ADD_NEW = "Add new project…";

interface Props {
  label: string;
  projects: string[];
  /** Selected project; "" means No project. */
  value: string;
  onChange: (project: string | null) => void; // null while "Add new" has no name yet
  allowNone?: boolean;
  hint?: string;
}

export function ProjectPicker({ label, projects, value, onChange, allowNone = true, hint }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const options = [...(allowNone ? [NO_PROJECT] : []), ...projects];
  const selected = adding ? ADD_NEW : value === "" && allowNone ? NO_PROJECT : value;
  return (
    <>
      <Field label={label} hint={adding ? undefined : hint}>
        <select className="select" value={options.includes(selected) || adding ? selected : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (v === ADD_NEW) { setAdding(true); onChange(name.trim() || null); return; }
            setAdding(false);
            onChange(v === NO_PROJECT ? "" : v);
          }}>
          {!options.includes(selected) && !adding && <option value="" disabled>Choose a project</option>}
          {options.map((p) => <option key={p} value={p}>{p}</option>)}
          <option value={ADD_NEW}>{ADD_NEW}</option>
        </select>
      </Field>
      {adding && (
        <Field label="New project name" hint={hint}>
          <input className="input" autoFocus placeholder="e.g. proj-marketing-q4" value={name}
            onChange={(e) => { setName(e.target.value); onChange(e.target.value.trim() || null); }} />
        </Field>
      )}
    </>
  );
}
