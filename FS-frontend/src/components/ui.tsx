/** Small presentational building blocks shared by every page. */
import { useId, useState, type FormEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as RSwitch from "@radix-ui/react-switch";
import { motion } from "motion/react";
import { AlertCircle, Inbox, Loader2 } from "lucide-react";
import type { Tone } from "../lib/status";

/** Accent colors for stat tiles, icon badges and project strips (see styles/tokens.css). */
export type AccentColor = "indigo" | "violet" | "teal" | "sky" | "amber" | "rose";
const ACCENTS: AccentColor[] = ["indigo", "teal", "violet", "amber", "sky", "rose"];

/** A stable accent color for any text, so the same project always gets the same color. */
export function colorFor(text: string): AccentColor {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return ACCENTS[hash % ACCENTS.length];
}

/** Page header: small label, title, an optional line under it, actions on the right. */
export function PageHeader({ eyebrow, title, sub, children }: { eyebrow: string; title: ReactNode; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="page-head-text">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

/** Card heading: a colored icon badge, a title and a subtitle, with optional actions on the right. */
export function CardHead({ icon, color = "indigo", title, sub, children }:
  { icon: ReactNode; color?: AccentColor; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="card-head">
      <span className={`icon-badge c-${color}`}>{icon}</span>
      <div className="card-head-text">
        <div className="section-title">{title}</div>
        {sub && <div className="section-sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export function Pill({ children, tone = "neutral", live }: { children: ReactNode; tone?: Tone; live?: boolean }) {
  return <span className={`status-pill tone-${tone}${live ? " live" : ""}`}>{children}</span>;
}

export interface TileSpec {
  label: string;
  value: ReactNode;
  color?: AccentColor;
  icon?: ReactNode;
  sub?: string;
  onClick?: () => void;
  selected?: boolean;
}

/** A row of small stat cards. Tiles with onClick are buttons. */
export function Tiles({ tiles }: { tiles: TileSpec[] }) {
  return (
    <div className="tiles">
      {tiles.map((t) => {
        const className = `tile c-${t.color ?? "indigo"}${t.selected ? " selected" : ""}`;
        const body = (
          <>
            <div className="tile-top">
              <span className="tile-label">{t.label}</span>
              {t.icon && <span className="tile-icon">{t.icon}</span>}
            </div>
            <div className="tile-value">{t.value}</div>
            {t.sub && <div className="tile-sub">{t.sub}</div>}
          </>
        );
        return t.onClick
          ? <button key={t.label} type="button" className={className} onClick={t.onClick} aria-pressed={t.selected}>{body}</button>
          : <div key={t.label} className={className}>{body}</div>;
      })}
    </div>
  );
}

export function EmptyState({ title, text, icon, children }: { title: string; text: string; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon ?? <Inbox size={28} />}</div>
      <div className="empty-title">{title}</div>
      <div className="empty-text">{text}</div>
      {children}
    </div>
  );
}

export const Skeleton = ({ h = 16, w = "100%" }: { h?: number; w?: number | string }) =>
  <div className="skeleton" style={{ height: h, width: w }} />;

export function Spinner({ size = 16 }: { size?: number }) {
  return <Loader2 size={size} className="spin" aria-label="Loading" />;
}

export function Segmented<T extends string>({ value, options, onChange, label }:
  { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  const id = useId();
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value}
          className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.value === value && <motion.span layoutId={`seg-${id}`} className="seg-bg" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled, title }:
  { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; title?: string }) {
  const id = useId();
  return (
    <label className="switch-row" htmlFor={id} title={title}>
      <RSwitch.Root id={id} className="switch" checked={checked} onCheckedChange={onChange} disabled={disabled}>
        <RSwitch.Thumb className="switch-thumb" />
      </RSwitch.Root>
      {label}
    </label>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export const FormError = ({ children }: { children: ReactNode }) =>
  children ? <div className="form-error" role="alert"><AlertCircle size={15} />{children}</div> : null;

/** Confirm dialog that asks for the platform password. `onConfirm` returns an error message, or null when done. */
export function PasswordDialog({ open, onOpenChange, title, text, confirmLabel, onConfirm }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; text: ReactNode; confirmLabel: string;
  onConfirm: (password: string) => Promise<string | null>;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const close = (o: boolean) => { if (!o) { setPassword(""); setError(""); } onOpenChange(o); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) { setError("Enter your platform password."); return; }
    setBusy(true);
    const err = await onConfirm(password);
    setBusy(false);
    setPassword(""); // the secret never outlives an attempt
    if (err) setError(err);
    else close(false);
  };
  return (
    <Dialog.Root open={open} onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog" aria-describedby={undefined}>
          <Dialog.Title className="dialog-title">{title}</Dialog.Title>
          <div className="dialog-text">{text}</div>
          <form onSubmit={submit} className="stack">
            <Field label="Your platform password">
              <input className="input" type="password" autoComplete="current-password" autoFocus value={password}
                onChange={(e) => { setPassword(e.target.value); setError(""); }} />
            </Field>
            <FormError>{error}</FormError>
            <div className="dialog-actions">
              <Dialog.Close asChild><button type="button" className="btn">Cancel</button></Dialog.Close>
              <button type="submit" className="btn btn-danger-solid" disabled={busy}>{busy ? <Spinner /> : confirmLabel}</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
