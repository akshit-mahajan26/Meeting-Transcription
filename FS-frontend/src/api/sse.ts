/** Server-sent-event parsing: feed text chunks, get (event, JSON data) pairs; events without valid JSON are skipped. */
export type SseEvent = { event: string; data: Record<string, unknown> };

export class SseParser {
  private buffer = "";
  private event = "message";
  private data: string[] = [];

  /** Feed a chunk; returns the events it completed. Call `end()` when the stream closes. */
  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? "";
    return lines.flatMap((line) => this.line(line));
  }

  end(): SseEvent[] {
    const out = this.buffer ? this.line(this.buffer) : [];
    this.buffer = "";
    return [...out, ...this.flush()]; // the stream ended without the blank line that closes an event
  }

  private line(line: string): SseEvent[] {
    if (line === "") return this.flush();
    if (line.startsWith("event:")) this.event = line.slice(6).trim();
    else if (line.startsWith("data:")) this.data.push(line.slice(5).trimStart());
    return [];
  }

  private flush(): SseEvent[] {
    const out: SseEvent[] = [];
    if (this.data.length) {
      try { out.push({ event: this.event, data: JSON.parse(this.data.join("\n")) }); } catch { /* skipped */ }
    }
    this.event = "message";
    this.data = [];
    return out;
  }
}
