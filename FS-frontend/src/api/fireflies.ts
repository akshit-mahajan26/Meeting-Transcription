import { call } from "./http";

export interface SyncResult {
  outcome?: string;
  finished_at?: string;
  new_or_updated?: number;
  unchanged?: number;
  skipped_other_account?: number;
  skipped_other_account_meetings?: { id?: string; title?: string }[];
  restored?: number;
  removed_from_fireflies?: number;
  full_sync?: boolean;
  error?: string;
}

export interface FirefliesStatus {
  linked?: boolean;
  account_email?: string;
  auto_sync?: boolean;
  sync_project?: string | null;
  sync_running?: boolean;
  sync_heartbeat_at?: string;
  last_sync_result?: SyncResult | null;
  pending_deletion?: { meetings?: number; purge_at?: string } | null;
  deleted_meetings?: number;
}

export const firefliesStatus = () => call<FirefliesStatus>("GET", "/fireflies/status");
export const firefliesConnect = (password: string, apiKey: string, syncProject: string | null) =>
  call("POST", "/fireflies/connect", { json: { password, api_key: apiKey, sync_project: syncProject }, timeoutMs: 60_000 });
/** Sends only the given fields. sync_project "" clears the project. */
export const firefliesUpdateSettings = (body: { auto_sync?: boolean; sync_project?: string }) =>
  call("PATCH", "/fireflies/settings", { json: body });
export const firefliesSync = (includeDeleted = false) =>
  call("POST", "/fireflies/sync", { json: { include_deleted: includeDeleted } });
export const firefliesDisconnect = (password: string) => call("POST", "/fireflies/disconnect", { json: { password } });
