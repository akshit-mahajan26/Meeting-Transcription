/**
 * Routes: "/" is the public landing page, "/login" the sign-in page, and every app page requires a login,
 * so each account only ever sees its own data.
 */
import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { Shell } from "./components/Shell";
import { Skeleton, Spinner } from "./components/ui";
import { LoginPage } from "./pages/Login";

// Each page loads on first visit, so the first screen downloads less.
const LandingPage = lazy(() => import("./pages/Landing").then((m) => ({ default: m.LandingPage })));
const OverviewPage = lazy(() => import("./pages/Overview").then((m) => ({ default: m.OverviewPage })));
const AssistantPage = lazy(() => import("./pages/Assistant").then((m) => ({ default: m.AssistantPage })));
const MeetingsPage = lazy(() => import("./pages/Meetings").then((m) => ({ default: m.MeetingsPage })));
const IngestPage = lazy(() => import("./pages/Ingest").then((m) => ({ default: m.IngestPage })));

const Boot = () => <div className="boot"><Spinner size={22} /></div>;
const page = (el: ReactNode) => <Suspense fallback={<div className="stack"><Skeleton h={32} w={220} /><Skeleton h={300} /></div>}>{el}</Suspense>;

/** App pages: a signed-out visitor goes to the login page, and comes back here after signing in. */
function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <Boot />;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** The login page; once signed in, continue to the page the visitor first asked for (default Overview). */
function LoginRoute() {
  const { status } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;
  if (status === "loading") return <Boot />;
  if (status === "authenticated") return <Navigate to={from && from !== "/login" ? from : "/overview"} replace />;
  return <LoginPage />;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Suspense fallback={<Boot />}><LandingPage /></Suspense>} />
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<RequireAuth />}>
        <Route element={<Shell />}>
          <Route path="/overview" element={page(<OverviewPage />)} />
          <Route path="/assistant" element={page(<AssistantPage />)} />
          <Route path="/meetings" element={page(<MeetingsPage />)} />
          <Route path="/meetings/:meetingId" element={page(<MeetingsPage />)} />
          <Route path="/ingest" element={page(<IngestPage />)} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
