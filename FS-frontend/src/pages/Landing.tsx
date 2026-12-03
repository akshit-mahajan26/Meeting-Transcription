/** Public landing page: bold editorial sections that explain the product and lead to sign-up / log-in. */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, Check } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { BrandMark } from "../components/BrandMark";

const PILLARS = [
  { n: "01", title: "Ask across every meeting", text: "Plain-language questions, answered from your transcripts, not from guesswork." },
  { n: "02", title: "Fireflies, synced", text: "Link your account once. New meetings arrive and are processed on their own." },
  { n: "03", title: "Answers you can verify", text: "Every answer cites the speaker and the moment, one click from the transcript." },
];
const STEPS = [
  { n: "01", title: "Bring your meetings", text: "Connect Fireflies, or paste a meeting link or a recording URL." },
  { n: "02", title: "We index every turn", text: "Speakers, topics and a summary are processed for each meeting." },
  { n: "03", title: "Ask anything", text: "Scope by meeting, project or speaker, and get cited answers." },
];
// Use-case cards. To use photos, put files in public/ and set `image` (e.g. "/uses/product.jpg").
const USES: { kicker: string; title: string; tone: string; image?: string }[] = [
  { kicker: "Product teams", title: "Find every decision behind a roadmap.", tone: "#1E1B4B" },
  { kicker: "Client services", title: "Know what you promised each client.", tone: "#0C4A6E" },
  { kicker: "Leadership", title: "Catch blockers before they slip.", tone: "#262626" },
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
  return (
    <div className="landing">
      <header className="navbar">
        <div className="navbar-inner">
          <Link to="/" className="brand"><BrandMark /><span className="brand-name">Meeting Intelligence</span></Link>
          <nav className="nav-links land-links" aria-label="Sections">
            <a className="nav-link" href="#product">Product</a>
            <a className="nav-link" href="#how">How it works</a>
            <a className="nav-link" href="#uses">Use cases</a>
            <a className="nav-link" href="#security">Security</a>
          </nav>
          <div className="nav-right">
            {signedIn ? <Link to="/overview" className="btn btn-light">Open app<ArrowRight size={16} /></Link> : (
              <>
                <Link to="/login" className="btn btn-ghost land-login">Log in</Link>
                <Link to="/login?mode=signup" className="btn btn-light">Get started</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="land-hero land-wrap">
        <motion.p className="eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }}>Transcript intelligence</motion.p>
        <h1 className="land-h1">
          {["Every meeting,", "one question", "away."].map((line, i) => (
            <span key={line} className="land-line">
              <motion.span initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.1 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
                className={i === 2 ? "accent" : undefined}>{line}</motion.span>
            </span>
          ))}
        </h1>
        <Reveal delay={0.45} className="land-hero-foot">
          <p className="land-lede">Turn recorded meetings into a knowledge base you can question in plain language, with every answer cited to the speaker and the moment it was said.</p>
          <div className="row">
            <Link to={signedIn ? "/overview" : "/login?mode=signup"} className="btn btn-primary btn-lg">{signedIn ? "Open app" : "Start free"}<ArrowRight size={18} /></Link>
            <a href="#how" className="btn btn-lg">See how it works</a>
          </div>
        </Reveal>
      </section>

      <section id="product" className="land-band">
        <div className="land-wrap land-pillars">
          {PILLARS.map((p, i) => (
            <Reveal key={p.n} delay={i * 0.1} className="land-pillar">
              <span className="land-num">{p.n}</span>
              <h2>{p.title}</h2>
              <p>{p.text}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="land-light">
        <div className="land-wrap land-split">
          <Reveal className="land-split-text">
            <p className="eyebrow" style={{ color: "#525252" }}>The assistant</p>
            <h2 className="land-h2">Ask. Get the answer. See who said it.</h2>
            <p>Answers stream in as they are written, and every claim links to the exact turn in the transcript.</p>
          </Reveal>
          <Reveal delay={0.15} className="land-demo">
            <div className="land-q">What did we decide about the launch date?</div>
            <div className="land-a">
              <span className="land-a-mark"><BrandMark size={18} /></span>
              <div>
                <p>The answer is written from your transcripts, in plain language, as it streams in.</p>
                <div className="row" style={{ gap: 8 }}>
                  <span className="land-cite">[1] Meeting · 12:40</span>
                  <span className="land-cite">[2] Meeting · 03:15</span>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section id="how" className="land-wrap land-section">
        <Reveal><h2 className="land-h2 land-h2-xl">From recording to answer in three steps.</h2></Reveal>
        <ol className="land-steps">
          {STEPS.map((s, i) => (
            <motion.li key={s.n} className="land-step" initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.7, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] }}>
              <span className="land-step-n">{s.n}</span><h3>{s.title}</h3><p>{s.text}</p>
            </motion.li>
          ))}
        </ol>
      </section>

      <section id="uses" className="land-band">
        <div className="land-wrap land-section">
          <Reveal><h2 className="land-h2">Built for the teams<br />who meet the most.</h2></Reveal>
          <div className="land-uses">
            {USES.map((u, i) => (
              <Reveal key={u.kicker} delay={i * 0.1}>
                <Link to={signedIn ? "/assistant" : "/login?mode=signup"} className="land-use">
                  <div className="land-use-img" style={{ background: u.image ? `center / cover url(${u.image})` : u.tone }}>{!u.image && <Wave seed={i + 1} />}</div>
                  <p className="eyebrow">{u.kicker}</p>
                  <h3>{u.title}</h3>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section id="security" className="land-accent">
        <div className="land-wrap land-cta">
          <Reveal><h2 className="land-h2 land-h2-xl">Your meetings stay yours.</h2></Reveal>
          <Reveal delay={0.15} className="land-cta-side">
            <ul>
              <li><Check size={18} />Each account sees only its own meetings.</li>
              <li><Check size={18} />Deleting a meeting removes its transcript and topics for good.</li>
              <li><Check size={18} />Your Fireflies key is removed the moment you disconnect.</li>
            </ul>
            <Link to={signedIn ? "/overview" : "/login?mode=signup"} className="btn btn-lg land-dark-btn">{signedIn ? "Open app" : "Create your account"}<ArrowRight size={18} /></Link>
          </Reveal>
        </div>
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
