import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { aggregateEvents } from "./summarize.js";
import type {
  AtfEvent,
  HeaderEvent,
  MessageEvent,
  ToolCallEvent,
  ToolResultEvent,
} from "./types.js";

export interface SessionRecord {
  traceId: string;
  harness: string;
  title: string;
  cwd?: string;
  gitBranch?: string;
  model?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  messages: number;
  toolCalls: number;
  toolErrors: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  peakContextTokens: number;
  eventCount: number;
  sourcePath: string;
  sourceSize: number;
  sourceMtimeMs: number;
  indexedAt: string;
}

export interface IndexSource {
  path: string;
  size: number;
  mtimeMs: number;
}

export interface EventPage {
  events: AtfEvent[];
  total: number;
  limit: number;
  offset: number;
}

export interface SearchHit {
  traceId: string;
  seq: number;
  type: string;
  ts: string;
  snippet: string;
  sessionTitle: string;
}

export interface StoreStats {
  sessions: number;
  events: number;
  toolCalls: number;
  toolErrors: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface FlightStore {
  indexSession(events: AtfEvent[], source: IndexSource, opts?: { force?: boolean }): boolean;
  listSessions(): SessionRecord[];
  getSession(traceId: string): SessionRecord | undefined;
  getEvents(traceId: string, opts?: { limit?: number; offset?: number }): EventPage;
  search(query: string, opts?: { limit?: number }): SearchHit[];
  stats(): StoreStats;
  close(): void;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  trace_id TEXT PRIMARY KEY,
  harness TEXT NOT NULL,
  title TEXT NOT NULL,
  cwd TEXT,
  git_branch TEXT,
  model TEXT,
  started_at TEXT,
  ended_at TEXT,
  duration_ms INTEGER,
  messages INTEGER NOT NULL,
  tool_calls INTEGER NOT NULL,
  tool_errors INTEGER NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cache_read_tokens INTEGER NOT NULL,
  cache_write_tokens INTEGER NOT NULL,
  peak_context_tokens INTEGER NOT NULL,
  event_count INTEGER NOT NULL,
  source_path TEXT NOT NULL,
  source_size INTEGER NOT NULL,
  source_mtime_ms INTEGER NOT NULL,
  indexed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  trace_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  id TEXT NOT NULL,
  type TEXT NOT NULL,
  ts TEXT NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (trace_id, seq)
);
CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
  trace_id UNINDEXED,
  seq UNINDEXED,
  text,
  tokenize = 'trigram'
);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1');
`;

export function defaultDbPath(): string {
  return join(homedir(), ".harnesslog", "flight.db");
}

function eventSearchText(event: AtfEvent): string {
  switch (event.type) {
    case "header": {
      const header = event as HeaderEvent;
      return [header.title, header.env?.cwd, header.env?.git?.branch, header.model?.model, header.harness?.name]
        .filter(Boolean)
        .join("\n");
    }
    case "message": {
      const message = event as MessageEvent;
      return message.content
        .map((block) => block.text ?? "")
        .filter(Boolean)
        .join("\n");
    }
    case "tool_call": {
      const call = event as ToolCallEvent;
      const input = typeof call.input === "string" ? call.input : JSON.stringify(call.input ?? {});
      return [call.tool, call.tool_kind, input].filter(Boolean).join("\n");
    }
    case "tool_result": {
      const result = event as ToolResultEvent;
      return result.output?.text ?? "";
    }
    case "usage":
      return "";
    default:
      return JSON.stringify(event);
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function likeSnippet(text: string, query: string, radius = 60): string {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return text.slice(0, radius * 2);
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + query.length + radius);
  const before = start > 0 ? "…" : "";
  const after = end < text.length ? "…" : "";
  return `${before}${text.slice(start, index)}[${text.slice(index, index + query.length)}]${text.slice(index + query.length, end)}${after}`;
}

function toSessionRecord(row: Record<string, any>): SessionRecord {
  return {
    traceId: row.trace_id,
    harness: row.harness,
    title: row.title,
    ...(row.cwd ? { cwd: row.cwd } : {}),
    ...(row.git_branch ? { gitBranch: row.git_branch } : {}),
    ...(row.model ? { model: row.model } : {}),
    ...(row.started_at ? { startedAt: row.started_at } : {}),
    ...(row.ended_at ? { endedAt: row.ended_at } : {}),
    ...(row.duration_ms !== null && row.duration_ms !== undefined ? { durationMs: row.duration_ms } : {}),
    messages: row.messages,
    toolCalls: row.tool_calls,
    toolErrors: row.tool_errors,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    cacheReadTokens: row.cache_read_tokens,
    cacheWriteTokens: row.cache_write_tokens,
    peakContextTokens: row.peak_context_tokens,
    eventCount: row.event_count,
    sourcePath: row.source_path,
    sourceSize: row.source_size,
    sourceMtimeMs: row.source_mtime_ms,
    indexedAt: row.indexed_at,
  };
}

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(limit)));
}

export function openStore(dbPath: string): FlightStore {
  if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
  }
  db.exec(SCHEMA);

  const getExisting = db.prepare("SELECT source_mtime_ms, source_size FROM sessions WHERE trace_id = ?");
  const deleteEvents = db.prepare("DELETE FROM events WHERE trace_id = ?");
  const deleteFts = db.prepare("DELETE FROM events_fts WHERE trace_id = ?");
  const insertEvent = db.prepare("INSERT INTO events (trace_id, seq, id, type, ts, json) VALUES (?, ?, ?, ?, ?, ?)");
  const insertFts = db.prepare("INSERT INTO events_fts (trace_id, seq, text) VALUES (?, ?, ?)");
  const upsertSession = db.prepare(`
    INSERT INTO sessions (
      trace_id, harness, title, cwd, git_branch, model, started_at, ended_at, duration_ms,
      messages, tool_calls, tool_errors, input_tokens, output_tokens, cache_read_tokens,
      cache_write_tokens, peak_context_tokens, event_count, source_path, source_size,
      source_mtime_ms, indexed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(trace_id) DO UPDATE SET
      harness = excluded.harness, title = excluded.title, cwd = excluded.cwd,
      git_branch = excluded.git_branch, model = excluded.model, started_at = excluded.started_at,
      ended_at = excluded.ended_at, duration_ms = excluded.duration_ms, messages = excluded.messages,
      tool_calls = excluded.tool_calls, tool_errors = excluded.tool_errors,
      input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
      cache_read_tokens = excluded.cache_read_tokens, cache_write_tokens = excluded.cache_write_tokens,
      peak_context_tokens = excluded.peak_context_tokens, event_count = excluded.event_count,
      source_path = excluded.source_path, source_size = excluded.source_size,
      source_mtime_ms = excluded.source_mtime_ms, indexed_at = excluded.indexed_at
  `);

  return {
    indexSession(events, source, opts) {
      const traceId = events[0]?.trace_id;
      if (!traceId) throw new Error("cannot index an empty event list");

      const existing = getExisting.get(traceId) as { source_mtime_ms: number; source_size: number } | undefined;
      if (
        existing &&
        !opts?.force &&
        existing.source_mtime_ms === source.mtimeMs &&
        existing.source_size === source.size
      ) {
        return false;
      }

      const aggregate = aggregateEvents(events);
      const indexedAt = new Date().toISOString();

      db.exec("BEGIN IMMEDIATE");
      try {
        deleteEvents.run(traceId);
        deleteFts.run(traceId);
        for (const event of events) {
          insertEvent.run(traceId, event.seq, event.id, event.type, event.ts, JSON.stringify(event));
          const text = eventSearchText(event);
          if (text.trim().length > 0) insertFts.run(traceId, event.seq, text);
        }
        upsertSession.run(
          traceId,
          aggregate.harness,
          aggregate.title ?? traceId,
          aggregate.cwd ?? null,
          aggregate.gitBranch ?? null,
          aggregate.model ?? null,
          aggregate.startedAt ?? null,
          aggregate.endedAt ?? null,
          aggregate.durationMs ?? null,
          aggregate.messages,
          aggregate.toolCalls,
          aggregate.toolErrors,
          aggregate.inputTokens,
          aggregate.outputTokens,
          aggregate.cacheReadTokens,
          aggregate.cacheWriteTokens,
          aggregate.peakContextTokens,
          aggregate.eventCount,
          source.path,
          source.size,
          source.mtimeMs,
          indexedAt,
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return true;
    },

    listSessions() {
      const rows = db
        .prepare("SELECT * FROM sessions ORDER BY COALESCE(started_at, indexed_at) DESC, trace_id ASC")
        .all() as Array<Record<string, any>>;
      return rows.map(toSessionRecord);
    },

    getSession(traceId) {
      const row = db.prepare("SELECT * FROM sessions WHERE trace_id = ?").get(traceId) as
        | Record<string, any>
        | undefined;
      return row ? toSessionRecord(row) : undefined;
    },

    getEvents(traceId, opts) {
      const limit = clampLimit(opts?.limit, 200, 2000);
      const offset =
        opts?.offset !== undefined && Number.isFinite(opts.offset) ? Math.max(0, Math.trunc(opts.offset)) : 0;
      const total = (db.prepare("SELECT COUNT(*) AS count FROM events WHERE trace_id = ?").get(traceId) as {
        count: number;
      }).count;
      const rows = db
        .prepare("SELECT json FROM events WHERE trace_id = ? ORDER BY seq ASC LIMIT ? OFFSET ?")
        .all(traceId, limit, offset) as Array<{ json: string }>;
      return { events: rows.map((row) => JSON.parse(row.json) as AtfEvent), total, limit, offset };
    },

    search(query, opts) {
      const q = query.trim();
      if (!q) return [];
      const limit = clampLimit(opts?.limit, 50, 200);
      const terms = q.split(/\s+/).filter(Boolean);
      const useFts = terms.length > 0 && terms.every((term) => Array.from(term).length >= 3);

      if (useFts) {
        const match = terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(" AND ");
        const rows = db
          .prepare(
            `SELECT events_fts.trace_id AS trace_id, events_fts.seq AS seq,
                    snippet(events_fts, 2, '[', ']', '…', 16) AS snippet,
                    e.type AS type, e.ts AS ts, COALESCE(s.title, events_fts.trace_id) AS title
             FROM events_fts
             JOIN events e ON e.trace_id = events_fts.trace_id AND e.seq = events_fts.seq
             LEFT JOIN sessions s ON s.trace_id = events_fts.trace_id
             WHERE events_fts MATCH ?
             ORDER BY e.ts DESC, events_fts.seq ASC
             LIMIT ?`,
          )
          .all(match, limit) as Array<Record<string, any>>;
        return rows.map((row) => ({
          traceId: row.trace_id,
          seq: row.seq,
          type: row.type,
          ts: row.ts,
          snippet: row.snippet ?? "",
          sessionTitle: row.title,
        }));
      }

      const rows = db
        .prepare(
          `SELECT f.trace_id AS trace_id, f.seq AS seq, f.text AS text,
                  e.type AS type, e.ts AS ts, COALESCE(s.title, f.trace_id) AS title
           FROM events_fts f
           JOIN events e ON e.trace_id = f.trace_id AND e.seq = f.seq
           LEFT JOIN sessions s ON s.trace_id = f.trace_id
           WHERE f.text LIKE ? ESCAPE '\\'
           ORDER BY e.ts DESC, f.seq ASC
           LIMIT ?`,
        )
        .all(`%${escapeLike(q)}%`, limit) as Array<Record<string, any>>;
      return rows.map((row) => ({
        traceId: row.trace_id,
        seq: row.seq,
        type: row.type,
        ts: row.ts,
        snippet: likeSnippet(String(row.text ?? ""), q),
        sessionTitle: row.title,
      }));
    },

    stats() {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS sessions,
                  COALESCE(SUM(event_count), 0) AS events,
                  COALESCE(SUM(tool_calls), 0) AS tool_calls,
                  COALESCE(SUM(tool_errors), 0) AS tool_errors,
                  COALESCE(SUM(input_tokens), 0) AS input_tokens,
                  COALESCE(SUM(output_tokens), 0) AS output_tokens,
                  COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                  COALESCE(SUM(cache_write_tokens), 0) AS cache_write_tokens
           FROM sessions`,
        )
        .get() as Record<string, number>;
      return {
        sessions: row.sessions,
        events: row.events,
        toolCalls: row.tool_calls,
        toolErrors: row.tool_errors,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        cacheReadTokens: row.cache_read_tokens,
        cacheWriteTokens: row.cache_write_tokens,
      };
    },

    close() {
      db.close();
    },
  };
}
