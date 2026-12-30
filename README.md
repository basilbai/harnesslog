# HarnessLog

> **Archived (2026-12-30).** HarnessLog was archived one day after its first commit. It bundled four products under one positioning (local session viewer, regression CI, redacted sharing, an open trace format), and the part that was built — a local session viewer — is a commodity in a crowded category. See [docs/retrospective.md](docs/retrospective.md) for why it was archived and what was learned. The code stays public as a reference and portfolio piece; the README below is kept as it was.

**The flight recorder and regression CI for AI coding agents.**

[English](README.md) | [简体中文](README.zh-CN.md)

You run Claude Code, Codex, OpenCode, DeepSeek Harness, OpenClaw, Hermes, Capy — maybe several of them. Your agents do the work, but nothing tells you what actually happened in each session, what it cost, why it failed, or whether last week's change to `AGENTS.md` / skills / hooks made things better or worse.

HarnessLog records every session from the harnesses you already use into one local, open format — then closes the loop:

- **Record** — zero-config discovery of local sessions; hooks/plugins for live capture when you want them.
- **See** — a local web UI: unified timeline, tool calls, file diffs, subagent tree, tokens & cost, context growth, loops, failure clusters, full-text search across sessions.
- **Prove** — turn any session into a regression test, run a matrix across harnesses and models in a sandbox, wire it into GitHub Actions so harness changes are measured, not guessed.
- **Share** — one-command redacted, replayable traces (self-contained HTML) for PRs, issues and the community.

> Status: **pre-alpha**. The Agent Trace Format spec is in [docs/atf-v0.1.md](docs/atf-v0.1.md); `hlog scan` indexes local Claude Code sessions and imported Capy transcripts into SQLite, and `hlog ui` serves a local timeline UI with search.

## Principles

1. **Local-first** — read local session files; zero telemetry; cloud features are opt-in.
2. **Neutral** — no vendor lock-in; adapters for every harness.
3. **Open format** — Agent Trace Format (ATF): think HAR files for agent sessions.
4. **Least privilege** — read-only by default; hooks/plugins only when you opt in.
5. **Redact by default** — secrets and PII are stripped before anything leaves your machine.

## Supported harnesses

| Harness | Source | Status |
|---|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` | `hlog scan` adapter implemented |
| Capy | exported thread transcript JSON in `~/.capy/exports/` or `~/.harnesslog/imports/capy/` | adapter implemented (import) |
| Codex | `~/.codex/sessions/**/*.jsonl` | discovery only; adapter pending |
| OpenCode | `~/.local/share/opencode/opencode.db` | detected; adapter pending |
| Gemini CLI | `~/.gemini` | detected; adapter pending |

A Capy transcript is the JSON returned by `thread.get` (with `transcript`), the public API `GET /api/v1/threads/{threadId}/messages` page, or a plain array of transcript items. Drop one file per thread into `~/.harnesslog/imports/capy/` (or `~/.capy/exports/`) and `hlog scan` picks it up.

## Usage

```bash
npm install
npm --prefix ui install
npm run build                         # compiles the CLI and builds the UI bundle

node dist/cli.js scan                 # summarize + index into ~/.harnesslog/flight.db
node dist/cli.js scan --limit 10      # scan up to 10 sessions
node dist/cli.js scan --no-index      # read-only summary, leave the index untouched
node dist/cli.js scan --force         # reindex unchanged files
node dist/cli.js scan --json          # machine-readable output
node dist/cli.js scan --root <dir>    # scan another home directory

node dist/cli.js ui                   # serve the local UI at http://127.0.0.1:4318
node dist/cli.js ui --port 4400 --no-open
```

The UI is read-only and binds `127.0.0.1` only. It shows a session sidebar, a timeline of messages/tool calls/tool results/errors/usage, a context-growth chart and token breakdown, and full-text search across all indexed sessions (English + CJK). Events are paginated (200 per page).

Every parsed event conforms to [`schema/atf-0.1.schema.json`](schema/atf-0.1.schema.json).

## Repository layout

```
docs/
  atf-v0.1.md              Agent Trace Format specification (draft)
  roadmap.md               Milestones and the 90-day plan
schema/
  atf-0.1.schema.json      JSON Schema for ATF event streams
src/
  cli.ts                   CLI entry point (hlog / harnesslog)
  discover.ts              Finds local session stores per harness
  scan.ts                  Parses, summarizes, formats and indexes sessions
  summarize.ts             Shared event aggregation
  store.ts                 SQLite index (sessions, events, FTS5 search)
  server.ts                Local read-only API + static UI server
  types.ts                 ATF event types
  atf.ts                   ATF helpers (ids, truncation, timestamps)
  adapters/
    claude-code.ts         Claude Code JSONL → ATF events
    capy.ts                Capy thread transcript → ATF events
ui/                        Vite + React + Tailwind local UI (builds to ui/dist)
tests/                     vitest suite + synthetic fixtures
```

## Development

```bash
npm install
npm run build
npm test
node dist/cli.js --help
```

Requires Node.js >= 22.13 (uses built-in `node:sqlite`).

## License

[Apache-2.0](LICENSE)
