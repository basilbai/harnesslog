# HarnessLog

**The flight recorder and regression CI for AI coding agents.**

[English](README.md) | [简体中文](README.zh-CN.md)

You run Claude Code, Codex, OpenCode, DeepSeek Harness, OpenClaw, Hermes, Capy — maybe several of them. Your agents do the work, but nothing tells you what actually happened in each session, what it cost, why it failed, or whether last week's change to `AGENTS.md` / skills / hooks made things better or worse.

HarnessLog records every session from the harnesses you already use into one local, open format — then closes the loop:

- **Record** — zero-config discovery of local sessions; hooks/plugins for live capture when you want them.
- **See** — a local web UI: unified timeline, tool calls, file diffs, subagent tree, tokens & cost, context growth, loops, failure clusters, full-text search across sessions.
- **Prove** — turn any session into a regression test, run a matrix across harnesses and models in a sandbox, wire it into GitHub Actions so harness changes are measured, not guessed.
- **Share** — one-command redacted, replayable traces (self-contained HTML) for PRs, issues and the community.

> Status: **pre-alpha**. The Agent Trace Format spec is being drafted in [docs/atf-v0.1.md](docs/atf-v0.1.md); `hlog scan` works on local Claude Code sessions and imported Capy transcripts.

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
npm run build
node dist/cli.js scan                 # summarize recent sessions
node dist/cli.js scan --limit 10      # scan up to 10 sessions
node dist/cli.js scan --json          # machine-readable output
node dist/cli.js scan --root <dir>    # scan another home directory
```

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
  scan.ts                  Parses, summarizes and formats sessions
  types.ts                 ATF event types
  atf.ts                   ATF helpers (ids, truncation, timestamps)
  adapters/
    claude-code.ts         Claude Code JSONL → ATF events
    capy.ts                Capy thread transcript → ATF events
tests/                     vitest suite + synthetic fixtures
```

## Development

```bash
npm install
npm run build
npm test
node dist/cli.js --help
```

Requires Node.js >= 20.

## License

[Apache-2.0](LICENSE)
