export interface User { id: string | number; email: string; [k: string]: unknown }

export interface Meeting {
  id: string;
  title?: string | null;
  date?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  project_id?: string | null;
  total_turns?: number | null;
  status?: string | null; // PROCESSED | FAILED | ...
  ingestion_status?: string | null; // processed | queued | processing | retrying | retries_stopped | skipped
  status_label?: string | null;
  retry_until?: string | null;
  summary?: string | null;
  next_step?: string | null;
  source?: string | null; // link | fireflies_sync
  purge_at?: string | null;
}

export interface Turn {
  turn_number?: number | null;
  speaker_name?: string | null;
  text?: string | null;
  start_time?: number | null;
  end_time?: number | null;
}

export interface MeetingDetail extends Meeting { turns?: Turn[] }

export interface Citation {
  meeting_id?: string;
  meeting_title?: string;
  speaker?: string;
  start_time?: number | null;
  end_time?: number | null;
  exact_raw_text?: string;
  topic_context?: string;
  citation_type?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  error?: string;
  citations?: Citation[];
  routing_mode?: string;
  routing_reasoning?: string;
  llm_model_used?: string;
}

/** Every backend call resolves to one of these; it never throws. */
export type ApiResult<T = unknown> =
  | { success: true; status_code: number; data: T }
  | { success: false; status_code: number | null; error: string };
