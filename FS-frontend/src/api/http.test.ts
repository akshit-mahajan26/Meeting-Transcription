import { afterEach, describe, expect, it, vi } from "vitest";
import { call, setToken, setUnauthorizedHandler } from "./http";
import { logout } from "./auth";

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => { vi.unstubAllGlobals(); setToken(null); });

describe("backend calls", () => {
  it("sends the bearer token, and none without one", async () => {
    const fetch = reply(200, { ok: 1 });
    vi.stubGlobal("fetch", fetch);
    setToken("tok");
    await call("GET", "/x");
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ Authorization: "Bearer tok" });
    setToken(null);
    await call("GET", "/x");
    expect((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].headers).not.toHaveProperty("Authorization");
  });

  it("a 429 returns the detail and keeps the session", async () => {
    vi.stubGlobal("fetch", reply(429, { detail: "Too many requests" }));
    const expired = vi.fn();
    setUnauthorizedHandler(expired);
    expect(await call("POST", "/meetings/ingest-link", { json: {} })).toEqual({ success: false, status_code: 429, error: "Too many requests" });
    expect(expired).not.toHaveBeenCalled();
  });

  it("a 401 ends the session", async () => {
    vi.stubGlobal("fetch", reply(401, { detail: "bad token" }));
    const expired = vi.fn();
    setUnauthorizedHandler(expired);
    await call("GET", "/meetings/");
    expect(expired).toHaveBeenCalledOnce();
  });

  it("validation errors are joined without the 'Value error' prefix", async () => {
    vi.stubGlobal("fetch", reply(422, { detail: [{ msg: "Value error, bad link" }, { msg: "too long" }] }));
    expect(await call("POST", "/x", { json: {} })).toMatchObject({ error: "bad link; too long" });
  });

  it("an unreachable backend is a message, not an exception", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("down"); }));
    expect(await call("GET", "/x")).toEqual({ success: false, status_code: null, error: "Cannot reach the backend. Try again in a moment." });
  });

  it("logout calls the endpoint with the token and ignores failures", async () => {
    const fetch = reply(204, {});
    vi.stubGlobal("fetch", fetch);
    setToken("tok");
    await logout();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/logout");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await expect(logout()).resolves.toMatchObject({ success: false });
  });
});
