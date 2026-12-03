/** Login / sign-up: brand panel on the left, sign-in card on the right. */
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Eye, EyeOff, Lock, LogIn, Mail, MessageSquare, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { BrandMark } from "../components/BrandMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { Field, FormError, Segmented, Spinner, type AccentColor } from "../components/ui";

const MIN_PASSWORD_LENGTH = 6;

const FEATURES: { icon: ReactNode; color: AccentColor; title: string; text: string }[] = [
  { icon: <MessageSquare size={18} />, color: "indigo", title: "Ask across every meeting", text: "Questions in plain language, answered from your transcripts." },
  { icon: <RefreshCw size={18} />, color: "teal", title: "Fireflies, synced", text: "Link your account once; new meetings arrive on their own." },
  { icon: <ShieldCheck size={18} />, color: "amber", title: "Answers you can verify", text: "Every answer cites the speaker and the moment it was said." },
];

/** Strength meter colors, from weakest to strongest. */
const STRENGTH_COLORS = ["var(--bad)", "var(--c-rose)", "var(--c-amber)", "var(--c-teal)", "var(--good)"];

function PasswordInput({ value, onChange, autoComplete }: { value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="input-wrap">
      <Lock size={16} />
      <input className="input" type={show ? "text" : "password"} autoComplete={autoComplete} value={value}
        onChange={(e) => onChange(e.target.value)} style={{ paddingRight: 40 }} />
      <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

function Strength({ password }: { password: string }) {
  const score = [password.length >= MIN_PASSWORD_LENGTH, password.length >= 10, /[A-Z]/.test(password) && /[a-z]/.test(password), /[\d\W]/.test(password)].filter(Boolean).length;
  const color = STRENGTH_COLORS[score];
  return <div className="strength" aria-hidden="true">{[0, 1, 2, 3].map((i) => <i key={i} style={{ background: i < score ? color : undefined }} />)}</div>;
}

function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const { login, signup } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError(mode === "login" ? "Enter your email and password." : "Enter an email and a password.");
    if (mode === "signup" && password.length < MIN_PASSWORD_LENGTH) return setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (mode === "signup" && password !== confirm) return setError("The two passwords do not match.");
    setBusy(true);
    const err = await (mode === "login" ? login : signup)(email.trim(), password);
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <form className="auth-form" onSubmit={submit} noValidate>
      <Field label="Email">
        <div className="input-wrap"><Mail size={16} />
          <input className="input" type="email" autoComplete="email" placeholder="you@company.com" autoFocus value={email}
            onChange={(e) => { setEmail(e.target.value); setError(""); }} /></div>
      </Field>
      <Field label="Password" hint={mode === "signup" ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined}>
        <PasswordInput value={password} onChange={(v) => { setPassword(v); setError(""); }} autoComplete={mode === "login" ? "current-password" : "new-password"} />
        {mode === "signup" && password && <Strength password={password} />}
      </Field>
      {mode === "signup" && (
        <Field label="Confirm password">
          <PasswordInput value={confirm} onChange={(v) => { setConfirm(v); setError(""); }} autoComplete="new-password" />
        </Field>
      )}
      <FormError>{error}</FormError>
      <button className="btn btn-gradient btn-lg btn-block" disabled={busy}>
        {busy ? <><Spinner />{mode === "login" ? "Signing in…" : "Creating your account…"}</>
          : mode === "login" ? <><LogIn size={17} />Log in</> : <><UserPlus size={17} />Create account</>}
      </button>
    </form>
  );
}

export function LoginPage() {
  const { expired } = useAuth();
  const [params, setParams] = useSearchParams();
  const mode: "login" | "signup" = params.get("mode") === "signup" ? "signup" : "login";
  const setMode = (m: "login" | "signup") => setParams(m === "signup" ? { mode: "signup" } : {}, { replace: true });
  return (
    <div className="auth-wrap">
      <div className="auth-theme"><ThemeToggle /></div>
      <motion.div className="auth-brand" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4 }}>
        <Link to="/" className="auth-logo"><BrandMark />Meeting Intelligence</Link>
        <p className="eyebrow">Transcript intelligence</p>
        <h1 className="auth-headline">Every meeting,<br />one question<br /><span className="gradient-text">away.</span></h1>
        <p className="auth-lede">Meeting Intelligence turns your recorded meetings into a knowledge base you can search and question,
          with answers grounded in what was actually said.</p>
        <div className="auth-features">
          {FEATURES.map(({ icon, color, title, text }, i) => (
            <motion.div key={title} className="auth-feature" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08 }}>
              <span className={`icon-badge c-${color}`}>{icon}</span>
              <div><div className="auth-feature-title">{title}</div><div className="auth-feature-text">{text}</div></div>
            </motion.div>
          ))}
        </div>
      </motion.div>
      <motion.div className="auth-card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.05 }}>
        <div>
          <div className="auth-card-title">Welcome</div>
          <div className="auth-card-sub">Log in to open your projects and meetings, or create an account.</div>
        </div>
        {expired && <div className="banner banner-info">Your session has expired. Please log in again.</div>}
        <Segmented label="Log in or sign up" value={mode} onChange={setMode}
          options={[{ value: "login", label: "Log in" }, { value: "signup", label: "Sign up" }]} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={mode} initial={{ opacity: 0, x: mode === "login" ? -10 : 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            <AuthForm mode={mode} />
          </motion.div>
        </AnimatePresence>
        <div className="auth-foot">Your meetings are private to your account.</div>
      </motion.div>
    </div>
  );
}
