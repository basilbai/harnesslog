# HarnessLog W3–4 design: SQLite index + `hlog ui` local timeline

Date: 2026-12-30
Status: approved by scope (roadmap W3–4; UI stack confirmed by owner)

## Intent

`hlog scan` currently parses sessions and prints a summary, then forgets everything. W3–4 turns it into a local flight recorder you can actually browse: every scanned session is indexed into SQLite (`~/.harnesslog/flight.db`), and `hlog ui` serves a localhost-only web app with a session timeline, token/context charts, and full-text search across sessions.

## Goals

- `hlog scan` indexes parsed sessions into `~/.harnesslog/flight.db` (idempotent; unchanged files skipped by mtime+size; `--force` reindexes; `--no-index` keeps the old read-only behavior; `--db <path>` overrides the path).
- `hlog ui` starts a local HTTP server (default `127.0.0.1:4318`) serving JSON API + built SPA; `--port`, `--db`, `--no-open`.
- API: session list, paginated session events, FTS search across all events, aggregate stats.
- Search works for English and CJK: FTS5 trigram tokenizer for queries ≥ 3 chars per term, LIKE fallback for 1–2 char terms.
- UI (Vite + React + TypeScript + Tailwind v4 + shadcn-style components): session sidebar, timeline of messages/tool calls/tool results/errors/usage, context growth chart and token breakdown, cross-session search with highlighted snippets.
- Performance: event API paginates (default 200); UI renders one page at a time with `content-visibility: auto`; cold start target < 2 s.

## Non-goals (this slice)

- No `hlog share` / redaction engine, no `hlog test`, no live capture.
- No Codex/OpenCode adapters (discovery only, unchanged).
- No auth: the server binds 127.0.0.1 only and is read-only.
- No dark-mode toggle UI; light theme with system dark tokens is enough.

## Anti-goals

- No telemetry, no network calls from the UI.
- No native dependencies (no better-sqlite3, no Electron).

## Constraints

- Node.js >= 22.13 (uses built-in `node:sqlite`, `DatabaseSync`; verified on Node 24.15 / SQLite 3.51.3 with FTS5 trigram).
- CLI runtime stays dependency-free; UI dependencies live under `ui/` and build to `ui/dist` (served by the CLI; not committed).
- Root `npm test` runs all vitest tests including `ui/src/lib/*.test.ts` (pure TS, no jsdom).
- ATF events are stored verbatim as JSON; the index never mutates events.

## Approaches considered

1. **`node:sqlite` + `node:http` + Vite React SPA (chosen)** — zero runtime dependencies, no native addon build on Windows, FTS5 trigram gives CJK substring search, Vite build output is static files served by the CLI.
2. **better-sqlite3 + Express/Fastify** — mature ecosystem, but a native addon (Windows build toolchain) and runtime dependencies; rejected for a CLI people install with one command.
3. **Static JSON export + client-side search** — simplest, but no cross-session index, no FTS, and scanning 100k events in the browser fails the roadmap target; rejected.

## Design

### Data model (`src/store.ts`)

- `sessions`: one row per trace (`trace_id` PK) with harness, title, cwd, git_branch, model, started_at, ended_at, duration_ms, messages, tool_calls, tool_errors, input/output/cache_read/cache_write tokens, peak_context_tokens, event_count, source_path, source_size, source_mtime_ms, indexed_at.
- `events`: `(trace_id, seq)` PK, `id`, `type`, `ts`, `json` (full ATF event).
- `events_fts`: FTS5 `(trace_id UNINDEXED, seq UNINDEXED, text)` with `tokenize='trigram'`. Text is derived per event: header → title/cwd/branch/model; message → text/thinking blocks; tool_call → tool, kind, JSON input; tool_result → output text; error → message; others → JSON.
- `meta(key, value)` stores `schema_version = 1`.

`indexSession(events, source, { force })`: computes the aggregate via shared `aggregateEvents`, returns `false` when the stored `(source_mtime_ms, source_size)` matches and not forced; otherwise replaces the trace's events + FTS rows and upserts the session row in one transaction.

`search(query, { limit })`: trim; split on whitespace. If every term has ≥ 3 characters → FTS5 `MATCH` with quoted phrase terms joined by `AND`, snippet via `snippet(events_fts, 2, '[', ']', '…', 16)`. Otherwise → `LIKE` with escaped `%`/`_`/`\` on the full query and a JS-built snippet. Hits join `events` (type, ts) and `sessions` (title), newest first.

`aggregateEvents(events)` moves to `src/summarize.ts` so `scan.ts` and `store.ts` share one implementation.

### Scan + CLI

- `scan({ root, limit, dbPath, force })`: `dbPath` defaults to `null` (no indexing) so unit tests never touch the real home; the CLI passes `defaultDbPath()` unless `--no-index`.
- `ScanResult.index?: { dbPath, indexed, skipped, failed }`; `formatScan` prints one `Index:` line when present.
- `hlog ui` options: `--port <n>` (default 4318), `--db <path>`, `--no-open`, `--help`.

### HTTP API (`src/server.ts`)

- `GET /api/sessions` → `{ sessions: SessionRecord[] }` (newest first).
- `GET /api/sessions/:traceId/events?limit=&offset=` → `{ traceId, total, limit, offset, events }`; 404 unknown trace; 400 invalid pagination; limit clamped 1..2000, offset ≥ 0.
- `GET /api/search?q=&limit=` → `{ query, hits }`; limit default 50, clamp 1..200.
- `GET /api/stats` → `{ stats }`.
- `GET /api/health` → `{ ok: true }`.
- Static files from `uiDir` (default `../ui/dist/` relative to the compiled module), path traversal blocked, SPA fallback to `index.html` for extension-less paths, 503 text when the bundle is missing.
- Bind `127.0.0.1`; non-GET/HEAD → 405.

### UI (`ui/`)

- Vite 8 + React 19 + TypeScript + Tailwind v4 (`@tailwindcss/vite`) + shadcn-style primitives (`Button`, `Badge`, `Card`, `Input`; `cn` = clsx + tailwind-merge; CSS-variable theme tokens). Components are hand-written in the shadcn idiom instead of running the interactive shadcn CLI — same tokens, same `cn` helper, no Radix dependency yet.
- `src/lib/format.ts`: token/duration/date formatting, tool input summary.
- `src/lib/timeline.ts`: `buildTimeline(events)` pairs `tool_call`/`tool_result` by `call_id`, attaches `error` events by `parent_id`, keeps messages/usage in order; `usageSeries(events)` feeds the chart.
- `src/App.tsx`: sidebar session list + search box; main panel with header stats, Timeline/Charts tabs, "Load more" pagination; search results replace the main panel while a query is active.

## Decisions left to the builder

- Exact Tailwind token values and component styling.
- Chart dimensions and colors (SVG, no chart library).
- Wording of empty/loading/error states.
