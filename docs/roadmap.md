# HarnessLog Roadmap

> **Status: archived (2026-12-30).** This roadmap is historical and is not being executed. See [retrospective.md](retrospective.md) for why the project was archived.

> Source: the HarnessLog product plan (2026-12-30). This file tracks what we build now, in order.

## North star

**Weekly recorded sessions** (and repos wired into HarnessLog CI). Stars follow.

| Milestone | Window | Ship | Star target |
|---|---|---|---:|
| Pre-launch | Weeks 1–6 | ATF v0.1 + JSON Schema · `hlog scan` / `hlog ui` / `hlog export` · adapters: Claude Code, Codex, OpenCode · redaction engine · local UI | 500 |
| Launch | Weeks 7–8 | `hlog share` self-contained HTML · GitHub Action (beta) · multi-language README · launch posts | 3,000 |
| V1 | Months 3–6 | 8–12 adapters (DeepSeek Harness, OpenClaw, Hermes, Gemini CLI, Qwen Code, Antigravity, Copilot CLI, …) · hook/plugin live capture · `hlog test` sandbox matrix · compare view · personal dashboard · leaderboard beta · OTLP export | 10,000 |
| V2 | Months 6–12 | 50+ adapters · scenario library & public harness leaderboard · skills behavior verification · opt-in team cloud · enterprise audit export · monthly ecosystem report | 30,000 (stretch 100,000) |

## 90-day plan

| Week | Deliverable | Done when |
|---|---|---|
| W1–2 | ATF v0.1 spec + JSON Schema + `hlog scan` prototype (Claude Code, Codex parsers) | 100 real sessions parse with zero errors; every emitted line validates against `schema/atf-0.1.schema.json` |
| W3–4 | `hlog ui`: local timeline, cost & context charts, SQLite FTS search | 100k events render < 1s; cold start < 2s |
| W5–6 | OpenCode adapter · redaction engine · `hlog share` self-contained HTML · README/site/demo GIF | shared files contain zero secrets on a 100-case test set |
| W7–8 | **Public launch** (Show HN, Product Hunt, X, Reddit, V2EX, 掘金, 即刻) + fix feedback | 1,500★ in week one; 500+ installs |
| W9–10 | DeepSeek Harness / OpenClaw / Hermes adapters · hook live capture · `hlog export --otlp` | adapter conformance suite green |
| W11–12 | `hlog test` beta (scenario YAML, Docker sandbox, assertions) · GitHub Action · run compare view | 3 real repos wired into CI; 5,000–10,000★ by day 90 |

## Current sprint (W1–2)

- [x] Repo scaffold: `package.json`, `tsconfig.json`, CLI skeleton (`src/cli.ts`), LICENSE, README (EN + zh-CN)
- [x] `docs/atf-v0.1.md` draft spec
- [x] `schema/atf-0.1.schema.json` draft JSON Schema
- [x] Session discovery: Claude Code (`~/.claude/projects/**/*.jsonl`), Codex (`~/.codex/sessions/**/*.jsonl`) paths, Capy transcript imports (`~/.capy/exports/`, `~/.harnesslog/imports/capy/`); OpenCode / Gemini CLI stores are detected and reported as adapter-pending
- [x] `@harnesslog/adapter-claude-code` prototype (`src/adapters/claude-code.ts`): header, message (text/thinking/tool_ref), tool_call (with `tool_kind`), tool_result (status + `duration_ms`), usage (step scope, `context_tokens`); `file_edit`/`command`/`outcome` derived events still pending
- [x] `@harnesslog/adapter-capy` prototype (`src/adapters/capy.ts`): Capy thread transcript JSON (`thread.get` output, public API `TranscriptPage`, or item array) → header, message, tool_call/tool_result (sub-calls split per call, `duration_ms`, `is_error` → `error` event), trace-scope usage from thread cost totals
- [ ] `@harnesslog/adapter-codex`: raw rollout JSONL → ATF events
- [x] `hlog scan` writes to `~/.harnesslog/flight.db` (SQLite, WAL; `--db`, `--no-index`, `--force`) — implemented in W3–4 below
- [ ] Conformance fixtures: synthetic `tests/fixtures/claude-code-mini.jsonl` and `tests/fixtures/capy-transcript-mini.json` added; captured real traces per harness still pending
- [x] Tests: `vitest` suite — schema examples, adapter output validated against `schema/atf-0.1.schema.json`, discover/scan summary
- [x] Real-data check (2026-12-30): 7 local Claude Code sessions → 1,394 ATF events, 0 schema violations; 268 tool calls paired with 268 tool results. Real Capy thread transcript (55 items) → 111 ATF events, 0 schema violations; usage totals match the thread's cost report
- [x] Publishing: public repo at `basilbai/harnesslog` (personal account); initial commit pushed

## Current sprint (W3–4) — `hlog ui`

- [x] SQLite index (`src/store.ts`, `src/summarize.ts`): `sessions`, `events`, `events_fts` (FTS5 trigram) + `meta`; idempotent `indexSession` keyed on source mtime+size; search uses FTS5 trigram for terms ≥ 3 chars and LIKE fallback for 1–2 char terms (CJK included)
- [x] `hlog scan` indexes into `~/.harnesslog/flight.db` (`--db`, `--no-index`, `--force`); `formatScan` prints an `Index:` line
- [x] `hlog ui` (`src/server.ts`, `src/cli.ts`): 127.0.0.1-only server, `--port` (default 4318), `--db`, `--no-open`; `/api/sessions`, `/api/sessions/:traceId/events?limit&offset`, `/api/search?q&limit`, `/api/stats`, `/api/health`; serves `ui/dist` with SPA fallback, traversal guard and 503 when the bundle is missing
- [x] UI (`ui/`): Vite 8 + React 19 + TypeScript + Tailwind 4 + shadcn-style primitives; session sidebar, timeline with paired tool calls/results/errors/usage, context-growth chart, token breakdown, cross-session search with highlighted snippets, load-more pagination (200 events/page)
- [x] Tests: 45 tests across 8 files — store, scan indexing, server API (pagination, validation, traversal, missing bundle), UI lib (`format`, `timeline`)
- [x] Verification (2026-12-30): 8 real sessions / 1,505 events indexed into `~/.harnesslog/flight.db`; server boot 23 ms; 111-event page 10 ms; EN/CJK search 31 ms; headless Chrome rendered the timeline UI
- [ ] 100k-event render benchmark (< 1 s target) — needs a synthetic 100k-event dataset; current UI paginates 200 events per request

## Open decisions

1. **Publishing**: public repo at `basilbai/harnesslog` (decided 2026-12-30, personal account).
2. **License**: Apache-2.0 for core + spec (chosen); hosted/enterprise modules stay out of this repo (open-core).
3. **Cost estimation**: rely on harness-reported cost when present; otherwise compute from a versioned pricing table (`pricing_version` in header) — do not guess silently.
4. **Subagent model**: inline events with `actor: subagent:<id>` for v0.1; decide single representation for v1.0 (see ATF §8).
5. **UI stack**: Vite + React + Tailwind + shadcn/ui served by the local CLI (confirmed 2026-12-30).
