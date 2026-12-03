/** App shell: fixed navbar (brand, page links, search, account menu), animated page outlet, command palette. */
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import * as Popover from "@radix-ui/react-popover";
import { AnimatePresence, motion } from "motion/react";
import { CloudUpload, LayoutDashboard, LogOut, Search, Sparkles, Video } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { groupOf } from "../lib/status";
import { useMeetings } from "../state/queries";
import { CommandPalette } from "./CommandPalette";
import { BrandMark } from "./BrandMark";
import { ThemeToggle } from "./ThemeToggle";

export const PAGES = [
  { to: "/overview", label: "Overview", icon: LayoutDashboard, key: "1" },
  { to: "/assistant", label: "Assistant", icon: Sparkles, key: "2" },
  { to: "/meetings", label: "Meetings", icon: Video, key: "3" },
  { to: "/ingest", label: "Ingest", icon: CloudUpload, key: "4" },
];

function AccountMenu() {
  const { user, logout } = useAuth();
  const email = user?.email ?? "";
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="avatar-btn" aria-label="Account menu" title={email}>
          {(email[0] || "?").toUpperCase()}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" align="end" sideOffset={8} style={{ width: 260 }}>
          <div className="caption">Signed in as <b style={{ color: "var(--text)" }}>{email}</b></div>
          <button className="btn btn-block" onClick={() => void logout()}><LogOut size={16} />Log out</button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { data: meetings = [] } = useMeetings();
  const attention = meetings.filter((m) => groupOf(m) === "needs_attention").length;

  // ⌘K / Ctrl+K opens the palette; Alt+1…4 jumps between pages.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      const page = e.altKey && PAGES.find((p) => e.code === `Digit${p.key}`);
      if (page) { e.preventDefault(); navigate(page.to); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <>
      <header className="navbar">
        <div className="navbar-inner">
          <NavLink to="/overview" className="brand"><BrandMark /><span className="brand-name">Meeting Intelligence</span></NavLink>
        <nav className="nav-links" aria-label="Pages">
          {PAGES.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`} title={label}>
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", bounce: 0.15, duration: 0.45 }} />}
                  <Icon size={16} /><span className="label">{label}</span>
                  {to === "/meetings" && attention > 0 && <span className="nav-badge" aria-label={`${attention} need attention`}>{attention}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="nav-right">
          <button className="search-trigger" onClick={() => setPaletteOpen(true)} aria-label="Search or ask">
            <Search size={15} /><span className="search-text">Search or ask…</span><span className="kbd">{isMac ? "⌘" : "Ctrl"} K</span>
          </button>
          <ThemeToggle />
          <AccountMenu />
        </div>
        </div>
      </header>
      <main className="main">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18, ease: "easeOut" }}>
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  );
}
