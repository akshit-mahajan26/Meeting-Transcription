import { call } from "./http";
import type { User } from "../lib/types";

export interface Session {
  access_token?: string;
  user: User;
  expires_at?: string | null;
  refresh_after?: string | null;
}

export const login = (email: string, password: string) =>
  call<Session>("POST", "/auth/login", { json: { email, password }, ignore401: true });
export const signup = (email: string, password: string) =>
  call<Session>("POST", "/auth/signup", { json: { email, password }, ignore401: true });
export const getSession = (token: string) => call<Session>("GET", "/auth/session", { token, ignore401: true });
export const refreshToken = () => call<Session>("POST", "/auth/refresh", { ignore401: true });
/** Revoke the token server-side; failures are ignored. */
export const logout = () => call("POST", "/auth/logout", { timeoutMs: 5_000, ignore401: true });
