/** Login state: restore from the cookie, refresh the token when due, expire on any 401, log out. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as authApi from "../api/auth";
import { setToken, setUnauthorizedHandler } from "../api/http";
import type { User } from "../lib/types";
import { useApp } from "../state/store";
import { deleteCookie, readCookie, writeCookie } from "./cookie";

type Status = "loading" | "anonymous" | "authenticated";

interface AuthValue {
  status: Status;
  user: User | null;
  expired: boolean;
  login: (email: string, password: string) => Promise<string | null>;
  signup: (email: string, password: string) => Promise<string | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [expired, setExpired] = useState(false);
  const refreshTimer = useRef<number>(undefined);
  const qc = useQueryClient();
  const resetApp = useApp((s) => s.reset);

  const clearLocal = useCallback(() => {
    window.clearTimeout(refreshTimer.current);
    setToken(null);
    deleteCookie();
    setUser(null);
    qc.clear(); // nothing from one account's cache survives into another login
    resetApp();
    setStatus("anonymous");
  }, [qc, resetApp]);

  const schedule = useCallback((refreshAfter?: string | null) => {
    window.clearTimeout(refreshTimer.current);
    if (!refreshAfter) return;
    const wait = Math.max(new Date(refreshAfter).getTime() - Date.now(), 0);
    refreshTimer.current = window.setTimeout(async () => {
      const res = await authApi.refreshToken();
      if (res.success && res.data.access_token) {
        setToken(res.data.access_token);
        writeCookie(res.data.access_token, res.data.expires_at);
        schedule(res.data.refresh_after);
      } else if (!res.success && res.status_code === 401) {
        clearLocal();
        setExpired(true);
      }
    }, Math.min(wait, 2_147_000_000));
  }, [clearLocal]);

  const start = useCallback((token: string, session: authApi.Session) => {
    setToken(token);
    writeCookie(token, session.expires_at);
    setUser(session.user);
    setExpired(false);
    setStatus("authenticated");
    schedule(session.refresh_after);
  }, [schedule]);

  // A backend call answered 401 (expired/invalid token): back to the login page.
  useEffect(() => {
    setUnauthorizedHandler(() => { clearLocal(); setExpired(true); });
  }, [clearLocal]);

  // Restore a login from the cookie (a page reload starts a new app).
  useEffect(() => {
    const cookie = readCookie();
    if (!cookie) { setStatus("anonymous"); return; }
    authApi.getSession(cookie).then((res) => {
      if (res.success) start(cookie, res.data);
      else {
        if (res.status_code === 401) { deleteCookie(); setExpired(true); }
        setStatus("anonymous");
      }
    });
    return () => window.clearTimeout(refreshTimer.current);
  }, [start]);

  const authenticate = useCallback(async (fn: typeof authApi.login, email: string, password: string) => {
    const res = await fn(email, password);
    if (!res.success) return res.status_code === null ? res.error : res.error || "Something went wrong.";
    const token = res.data.access_token!;
    let session = res.data;
    if (!session.expires_at) {
      const info = await authApi.getSession(token);
      if (info.success) session = { ...session, ...info.data };
    }
    qc.clear();
    resetApp();
    start(token, session);
    return null;
  }, [qc, resetApp, start]);

  const value = useMemo<AuthValue>(() => ({
    status, user, expired,
    login: (e, p) => authenticate(authApi.login, e, p),
    signup: (e, p) => authenticate(authApi.signup, e, p),
    logout: async () => { await authApi.logout(); setExpired(false); clearLocal(); },
  }), [status, user, expired, authenticate, clearLocal]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
