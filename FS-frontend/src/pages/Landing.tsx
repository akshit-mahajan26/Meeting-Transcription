/**
 * Public landing page. Each section pairs a short explanation with a live-looking preview of the app
 * (components/landing/Previews.tsx), and leads to sign-up / log-in.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, Check, KeyRound, Lock, MessageSquare, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { BrandMark } from "../components/BrandMark";
import { ThemeToggle } from "../components/ThemeToggle";
import type { AccentColor } from "../components/ui";
import {
  AnswerPreview, AppPreview, CitationPreview, ConnectPreview, PipelinePreview, ScopePreview,
} from "../components/landing/Previews";

const FEATURES: { icon: ReactNode; color: AccentColor; title: string; text: string }[] = [
  { icon: <MessageSquare size={18} />, color: "indigo", title: "Ask across every meeting", text: "Plain-language questions, answered from your transcripts, not from guesswork." },
  { icon: <RefreshCw size={18} />, color: "teal", title: "Fireflies, synced", text: "Link your account once. New meetings arrive and are processed on their own." },
  { icon: <ShieldCheck size={18} />, color: "amber", title: "Answers you can verify", text: "Every answer cites the speaker and the moment, one click from the transcript." },
];

const STEPS: { title: string; text: string; points: string[]; preview: ReactNode }[] = [
  {
    title: "Bring your meetings",
    text: "Connect your Fireflies account, or paste a single meeting link or recording URL.",
    points: ["Auto-sync picks up new meetings", "Sort meetings into projects as they arrive"],
    preview: <ConnectPreview />,
  },
  {
    title: "We index every turn",
    text: "Each meeting is split into speaker turns, tagged with topics and summarised.",
    points: ["Follow each meeting from Queued to Processed", "Failed meetings can be retried in one click"],
    preview: <PipelinePreview />,
  },
  {
    title: "Ask anything",
    text: "Type a question the way you would ask a colleague, and get an answer as it is written.",
    points: ["Answers stream in as they are written", "Every claim links to its source"],
    preview: <AnswerPreview />,
  },
];

const ASSISTANT: { eyebrow: string; title: string; text: string; preview: ReactNode }[] = [
  {
    eyebrow: "Verify",
    title: "Check every source in a click.",
    text: "Hover a source to see the exact quote, who said it and when. Open the meeting to read the turns around it.",
    preview: <CitationPreview />,
  },
  {
    eyebrow: "Focus",
    title: "Narrow it down when you need to.",
    text: "Limit a question to one meeting, one project or one speaker, or leave it open and let the assistant find the right meetings.",
    preview: <ScopePreview />,
  },
];

// Use-case cards (gradients: .use-1 … .use-3 in landing.css).
const USES: { kicker: string; title: string; questions: string[] }[] = [
  {
    kicker: "Product teams",
    title: "Find every decision behind a roadmap.",
    questions: ["What did we decide about the Q3 roadmap?", "Which features were cut, and why?", "Who owns the onboarding redesign?"],
  },
  {
    kicker: "Client services",
    title: "Know what you promised each client.",
    questions: ["What did we promise the client last week?", "Which deadlines did they ask for?", "What concerns came up on the last call?"],
  },
  {
    kicker: "Leadership",
    title: "Catch blockers before they slip.",
    questions: ["What blockers came up this month?", "Which teams flagged hiring risks?", "What changed since the last review?"],
  },
];

const PROMISES: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Lock size={18} />, title: "Private by account", text: "Each account sees only its own meetings." },
  { icon: <Trash2 size={18} />, title: "Deleted means deleted", text: "Deleting a meeting removes its transcript and topics for good." },
  { icon: <KeyRound size={18} />, title: "Keys you control", text: "Your Fireflies key is removed the moment you disconnect." },
];

/** Fades and lifts its content in the first time it scrolls into view. */
function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}

function SectionHead({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <Reveal className="land-section-head">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="land-h2">{title}</h2>
      {text && <p className="land-text">{text}</p>}
    </Reveal>
  );
}

/** Text on one side, a preview on the other. `flip` puts the preview first. */
function SplitRow({ flip, preview, children }: { flip?: boolean; preview: ReactNode; children: ReactNode }) {
  return (
    <div className={`land-split${flip ? " flip" : ""}`}>
      <Reveal className="land-split-text">{children}</Reveal>
      <Reveal delay={0.12} className="land-split-visual">{preview}</Reveal>
    </div>
  );
}

function Wave({ seed }: { seed: number }) {
  const bars = Array.from({ length: 40 }, (_, i) => 12 + Math.abs(Math.sin(i * 0.55 + seed) * Math.cos(i * 0.21 + seed * 1.7)) * 88);
  return (
    <svg className="use-wave" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((h, i) => <rect key={i} x={i * 10 + 2} y={60 - h / 2} width="4" height={h} rx="2" />)}
    </svg>
  );
}

export function LandingPage() {
  const { status } = useAuth();
  const signedIn = status === "authenticated";
  const startLink = signedIn ? "/overview" : "/login?mode=signup";

  return (
    <div className="landing">
      <header className="navbar">
        <div className="navbar-inner">
          <Link to="/" className="brand"><BrandMark /><span className="brand-name">Meeting Intelligence</span></Link>
          <nav className="nav-links land-links" aria-label="Sections">
            <a className="nav-link" href="#product">Product</a>
            <a className="nav-link" href="#how">How it works</a>
            <a className="nav-link" href="#assistant">Assistant</a>
            <a className="nav-link" href="#uses">Use cases</a>
            <a className="nav-link" href="#security">Security</a>
          </nav>
          <div className="nav-right">
            <ThemeToggle />
            {signedIn ? <Link to="/overview" className="btn btn-primary">Open app<ArrowRight size={16} /></Link> : (
              <>
                <Link to="/login" className="btn btn-ghost land-login">Log in</Link>
                <Link to="/login?mode=signup" className="btn btn-primary">Get started</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="land-hero land-wrap">
        <motion.span className="land-tag" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <b>New</b>Ask questions across every meeting you have recorded
        </motion.span>
        <h1 className="land-h1">
          {["Every meeting,", "one question away."].map((line, i) => (
            <span key={line} className="land-line">
              <motion.span initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.1 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
                className={i === 1 ? "gradient-text" : undefined}>{line}</motion.span>
            </span>
          ))}
        </h1>
        <Reveal delay={0.35}>
          <p className="land-lede">Turn recorded meetings into a knowledge base you can question in plain language, with every answer cited to the speaker and the moment it was said.</p>
        </Reveal>
        <Reveal delay={0.45} className="land-actions">
          <Link to={startLink} className="btn btn-gradient btn-lg">{signedIn ? "Open app" : "Start free"}<ArrowRight size={18} /></Link>
          <a href="#how" className="btn btn-lg">See how it works</a>
        </Reveal>
      </section>

      <section id="product" className="land-wrap land-section">
        <SplitRow preview={<AppPreview />}>
          <p className="eyebrow">Product</p>
          <h2 className="land-h2">Everything said, now searchable.</h2>
          <p className="land-text">Meeting Intelligence keeps every recorded meeting in one library, organised by project, and lets you question all of it at once.</p>
          <ul className="land-features">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <span className={`icon-badge c-${f.color}`}>{f.icon}</span>
                <div><b>{f.title}</b><span>{f.text}</span></div>
              </li>
            ))}
          </ul>
        </SplitRow>
      </section>

      <section id="how" className="land-wrap land-section">
        <SectionHead eyebrow="How it works" title="From recording to answer in three steps." />
        {STEPS.map((s, i) => (
          <SplitRow key={s.title} flip={i % 2 === 1} preview={s.preview}>
            <span className="land-step-n">{i + 1}</span>
            <h3 className="land-h3">{s.title}</h3>
            <p className="land-text">{s.text}</p>
            <ul className="land-checks">{s.points.map((p) => <li key={p}><Check size={16} />{p}</li>)}</ul>
          </SplitRow>
        ))}
      </section>

      <section id="assistant" className="land-wrap land-section">
        <SectionHead eyebrow="The assistant" title="Answers you can trust, and check."
          text="The assistant only answers from your own transcripts. When it can't find something, it says so." />
        {ASSISTANT.map((a, i) => (
          <SplitRow key={a.title} flip={i % 2 === 0} preview={a.preview}>
            <p className="eyebrow">{a.eyebrow}</p>
            <h3 className="land-h3">{a.title}</h3>
            <p className="land-text">{a.text}</p>
          </SplitRow>
        ))}
      </section>

      <section id="uses" className="land-wrap land-section">
        <SectionHead eyebrow="Use cases" title="Built for the teams who meet the most." />
        <div className="land-cards">
          {USES.map((u, i) => (
            <Reveal key={u.kicker} delay={i * 0.1} className="land-use">
              <div className={`land-use-img use-${i + 1}`}><Wave seed={i + 1} /></div>
              <div className="land-use-body">
                <p className="eyebrow">{u.kicker}</p>
                <h3>{u.title}</h3>
                <ul className="land-questions">{u.questions.map((q) => <li key={q}>“{q}”</li>)}</ul>
                <Link to={startLink} className="text-link">Try it <ArrowRight size={14} /></Link>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="security" className="land-wrap land-section">
        <Reveal className="land-cta-band">
          <div className="land-cta-head">
            <h2 className="land-h2">Your meetings stay yours.</h2>
            <Link to={startLink} className="btn btn-lg land-white-btn">{signedIn ? "Open app" : "Create your account"}<ArrowRight size={18} /></Link>
          </div>
          <div className="land-promises">
            {PROMISES.map((p) => (
              <div key={p.title} className="land-promise">
                <span className="land-promise-icon">{p.icon}</span>
                <b>{p.title}</b>
                <span>{p.text}</span>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      <footer className="land-wrap land-footer">
        <span className="brand"><BrandMark />Meeting Intelligence</span>
        <nav className="row" aria-label="Footer" style={{ gap: "1.75rem" }}>
          <a href="#product">Product</a><a href="#how">How it works</a><a href="#security">Security</a>
          <Link to="/login">Log in</Link>
        </nav>
        <p>© {new Date().getFullYear()} Meeting Intelligence</p>
      </footer>
    </div>
  );
}
