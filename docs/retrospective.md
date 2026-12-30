# HarnessLog retrospective — why this project was archived

Status: archived on 2026-12-30, one day after the first commit.

## What was built

- ATF v0.1 draft spec and JSON Schema; adapters for Claude Code JSONL and Capy transcripts.
- `hlog scan` → SQLite index (FTS5 trigram + LIKE fallback for CJK).
- `hlog ui` — local read-only server with a session timeline, context/token charts and cross-session search.
- About 4k lines, 45 tests, working on 8 real sessions / 1,505 events.
- `share`, `test` and `export` existed only as CLI placeholders.

## Why it was archived

- **No single value proposition.** The README bundled four products — record (flight recorder), see (local viewer), prove (harness regression CI), share (redacted traces) — plus an open format (ATF). Each has a different user, a different frequency of use and a different reason to exist.
- **The part that was built is a commodity.** Local session viewers / "flight recorders" for coding agents are a crowded category with a dozen-plus open-source projects; Claude Code and Codex export OpenTelemetry natively; harness vendors ship their own viewers. No willingness to pay, no defensibility, no distribution advantage.
- **The only part with real demand was not built, and it is the hardest part.** "Prove" — turning a real failure into a regression test for the harness (AGENTS.md, skills, hooks, model choice) — maps to a real and growing practice, but needs sandboxing, handles nondeterminism, costs model tokens and competes with established eval tooling.
- **ATF as an open standard was a solo standards play against OTel GenAI conventions.** Formats win through vendor adoption, not spec quality.
- **No target user, and vanity metrics.** The north star ("weekly recorded sessions") measured use of the commodity part; star targets had no distribution behind them; 50+ adapters would be a maintenance treadmill, not a moat.
- **Process failure.** The product was proposed and built in one sitting — 44 minutes from first commit to "W1–W4 complete" — before any real-world demand check. Execution speed masked the absence of a thesis.

## What was learned (for the next project)

1. Start from a specific person's recurring pain, with evidence from the real world — not from a product-shaped narrative.
2. Do the 10-minute competitive scan and the "why would anyone switch" check before writing code, not after.
3. One wedge, one sentence: if a user cannot say what it does for them in five seconds, cut until they can.
4. Write the kill criteria before the experiment; time-box validation to two weeks; talk to real users before writing a roadmap.
5. Measure second use, unprompted asks, and willingness to change a workflow or pay — not stars, commits or lines of code.

## What is kept

The repository stays public as a portfolio piece. If a real problem ever needs them, these parts are reusable: the ATF event model and schema, the Claude Code / Capy adapters, the SQLite FTS5 index, the local read-only server and timeline UI, and the test suite.
