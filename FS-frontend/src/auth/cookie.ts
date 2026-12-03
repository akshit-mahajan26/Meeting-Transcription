/** The `mi_session` login cookie (same name and rules as the Streamlit app, so existing logins carry over). */
import { config } from "../lib/config";

const NAME = "mi_session";
const secure = () => (location.protocol === "https:" ? "; Secure" : "");

export function readCookie(): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${NAME}=`));
  return hit ? decodeURIComponent(hit.slice(NAME.length + 1)) : null;
}

export function writeCookie(token: string, expiresAt?: string | null): void {
  let age = "";
  if (config.sessionCookiePersistent && expiresAt) {
    const secs = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000);
    if (secs > 0) age = `; Max-Age=${secs}`;
  }
  document.cookie = `${NAME}=${encodeURIComponent(token)}; Path=/; SameSite=Strict${age}${secure()}`;
}

export function deleteCookie(): void {
  document.cookie = `${NAME}=; Path=/; Max-Age=0; SameSite=Strict${secure()}`;
}
