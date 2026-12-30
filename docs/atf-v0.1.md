# Agent Trace Format (ATF) v0.1 — Draft

> Status: draft, subject to change until v1.0.
> A harness-neutral, local-first, append-only format for AI coding-agent sessions.
> Think **HAR files for agent sessions**: one file any tool can read, replay, diff, evaluate or share.

## 1. Goals

- **Harness-neutral.** Claude Code, Codex, OpenCode, DeepSeek Harness, OpenClaw, Hermes, Gemini CLI, Qwen Code, Antigravity, Copilot CLI, Cursor, custom loops — all normalized into one event stream.
- **Lossless enough.** Keep what matters for debugging, costing, auditing and replay: messages, tool calls and results, file edits, commands, subagents, errors, approvals, token usage and cost.
- **Safe to share.** Redaction is part of the format, not an afterthought.
- **OpenTelemetry-friendly.** Field names map cleanly to the OTel GenAI semantic conventions so a trace can be exported over OTLP without a second model.
- **Forward compatible.** Unknown event types and `x_*` extension fields are preserved and ignored by older readers.

Non-goals for v0.1: binary payload capture, streaming partial events, model training datasets, multi-tenant access control (that belongs to a hosted service).

## 2. File format

- **Encoding:** UTF-8, one JSON object per line (JSONL). Line endings `\n`.
- **Extension:** `.atf.jsonl` (uncompressed) or `.atf.jsonl.gz`.
- **First line:** a `header` event. Every following line is an event sharing the same `trace_id`.
- **Ordering:** events are appended in chronological order; `seq` is monotonically increasing from 0 within a trace.
- **Timestamps:** `ts` is RFC 3339 with millisecond precision, UTC (`2026-12-30T05:58:51.123Z`). `duration_ms` is used where timing matters more than wall clock.

## 3. Envelope

Every event shares this envelope:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `atf_version` | string | yes | `"0.1"` on every line (cheap streaming validation). |
| `type` | string | yes | Event type; see §4. Unknown types must be preserved. |
| `trace_id` | string | yes | UUIDv7 recommended; stable across exports. |
| `id` | string | yes | Unique event id (UUIDv7 recommended). |
| `seq` | integer | yes | 0-based, monotonic within a trace. |
| `ts` | string | yes | RFC 3339 UTC, ms precision. |
| `actor` | string | no | `main` (default) or `subagent:<id>`. |
| `turn` | integer | no | 0-based user↔agent turn index. |
| `step` | integer | no | 0-based step index within a turn. |
| `parent_id` | string | no | Event this one responds to / continues (e.g. a `tool_result` → its `tool_call`). |
| `redacted` | boolean | no | Present and `true` if any part of this event was redacted. |
| `x_*` | any | no | Vendor extensions; readers must pass them through. |

## 4. Event types (v0.1)

### 4.1 `header`

Must be the first line. Describes the trace and its environment.

```json
{"atf_version":"0.1","type":"header","trace_id":"0193b8a0-6a1f-7b3c-9d1e-2f5a7c0b9e10","id":"0193b8a0-6a1f-7b3c-9d1e-2f5a7c0b9e11","seq":0,"ts":"2026-12-30T05:58:51.000Z","harness":{"name":"claude-code","version":"2.4.1"},"model":{"provider":"anthropic","model":"claude-sonnet-4-6"},"env":{"cwd":"/repo","git":{"branch":"main","sha":"6aa7382"},"os":"windows"},"source":{"format":"claude-code-jsonl","path_hint":"~/.claude/projects/-repo/<id>.jsonl"},"redaction":{"engine":"harnesslog-redact/0.1","rules":["secrets/v1","pii/v1"]}}
```

Fields: `harness {name, version}`, `model {provider, model, reasoning?}`, `env {cwd, git {branch, sha, dirty?}, os, host?}`, `source {format, path_hint?}`, `redaction {engine, rules[]}`, `title?`, `tags?`, `parent_trace_id?` (for subagent traces), `outcome?` (if known at export time).

### 4.2 `message`

A conversational message. `role`: `user | assistant | system | developer | tool`.

```json
{"atf_version":"0.1","type":"message","trace_id":"…","id":"…","seq":3,"ts":"…","role":"assistant","content":[{"kind":"text","text":"I'll fix the failing test first."},{"kind":"thinking","text":"The test expects…"}]}
```

`content` is an array of blocks: `{kind:"text", text}`, `{kind:"thinking", text?}`, `{kind:"tool_ref", call_id}`, `{kind:"image", alt?}`. Large text may be truncated with `truncated: true` and `original_bytes`.

### 4.3 `tool_call` / `tool_result`

```json
{"atf_version":"0.1","type":"tool_call","trace_id":"…","id":"c1","seq":4,"ts":"…","call_id":"call_01","tool":"bash","input":{"command":"pnpm test"},"tool_kind":"shell"}
{"atf_version":"0.1","type":"tool_result","trace_id":"…","id":"r1","seq":5,"ts":"…","call_id":"call_01","parent_id":"c1","status":"error","duration_ms":18320,"exit_code":1,"output":{"text":"FAIL src/…","truncated":true,"original_bytes":182233},"error":{"kind":"command_failed","message":"exit code 1"}}
```

- `call_id` links a result to its call. `status`: `ok | error | denied | timeout | cancelled`.
- `tool_kind` (optional, normalized): `shell | file_read | file_write | file_edit | search | web | browser | mcp | subagent | other`.
- `input` / `output` are redacted per §5 and may be truncated.

### 4.4 `file_edit`

One record per edited file (a summary of a patch, not necessarily a raw diff).

```json
{"atf_version":"0.1","type":"file_edit","trace_id":"…","id":"f1","seq":6,"ts":"…","path":"src/auth.ts","change":"modify","additions":12,"deletions":3,"diff":"@@ -10,3 +10,12 @@\n…","parent_id":"c1"}
```

`change`: `add | modify | delete | rename`. `diff` is a unified diff (may be omitted or truncated for large files, with `diff_truncated: true`).

### 4.5 `command`

Normalized view of shell execution when the harness exposes it separately from tool calls.

```json
{"atf_version":"0.1","type":"command","trace_id":"…","id":"cmd1","seq":7,"ts":"…","command":"git status --short","cwd":"/repo","exit_code":0,"duration_ms":412,"parent_id":"c1"}
```

### 4.6 `subagent`

Marks the start or end of a delegated agent.

```json
{"atf_version":"0.1","type":"subagent","trace_id":"…","id":"s1","seq":8,"ts":"…","subagent_id":"explore-1","name":"explore","action":"start","task":"Find where retries are configured"}
{"atf_version":"0.1","type":"subagent","trace_id":"…","id":"s2","seq":9,"ts":"…","subagent_id":"explore-1","action":"end","status":"ok","summary":"3 files","child_trace_id":"0193b8a0-…","duration_ms":42100}
```

`action`: `start | end`. `status` on end: `ok | error | cancelled`.

### 4.7 `usage`

Token and cost accounting, either per step or cumulative for the trace.

```json
{"atf_version":"0.1","type":"usage","trace_id":"…","id":"u1","seq":10,"ts":"…","scope":"step","input_tokens":18234,"output_tokens":512,"cache_read_tokens":16000,"cache_write_tokens":1200,"cost_usd":0.0412,"context_tokens":21000,"context_window":200000,"parent_id":"c1"}
```

`scope`: `step | turn | trace`. `cost_usd` is optional (pricing tables drift); when absent, readers may compute from `model` + token fields. `context_tokens` / `context_window` feed the context-growth chart.

### 4.8 `approval`

A permission prompt and its decision.

```json
{"atf_version":"0.1","type":"approval","trace_id":"…","id":"a1","seq":11,"ts":"…","action":"shell: rm -rf dist","decision":"denied","policy":"destructive-command","parent_id":"c1"}
```

`decision`: `approved | denied | auto_approved | timeout`.

### 4.9 `error`

```json
{"atf_version":"0.1","type":"error","trace_id":"…","id":"e1","seq":12,"ts":"…","kind":"context_overflow","message":"Prompt exceeds context window","recoverable":false}
```

Normalized `kind` values (v0.1): `tool_error | command_failed | permission_denied | context_overflow | rate_limited | model_error | timeout | loop_detected | user_abort | unknown`.

### 4.10 `annotation`

Human or tool-added labels, notes and outcomes — stored alongside the raw trace.

```json
{"atf_version":"0.1","type":"annotation","trace_id":"…","id":"n1","seq":13,"ts":"…","tags":["flaky-test","golden"],"note":"Good run to turn into a regression test","outcome":"success"}
```

`outcome`: `success | partial | failure | aborted | unknown` (optional).

### 4.11 `outcome`

Final summary, usually the last line.

```json
{"atf_version":"0.1","type":"outcome","trace_id":"…","id":"o1","seq":14,"ts":"…","status":"success","summary":"Fixed flaky test and opened PR","duration_ms":412000,"total_cost_usd":0.87,"total_tokens":{"input":182000,"output":9200,"cache_read":150000}}
```

`status`: `success | partial | failure | aborted | unknown`.

## 5. Redaction

- Redaction runs **before** an event is written to a shareable file. Local-only traces may keep raw data.
- Placeholder format: `«REDACTED:<kind>»`, e.g. `«REDACTED:api_key»`, `«REDACTED:pii:email»`.
- When anything in an event is replaced, the event gets `"redacted": true`. The header records `redaction.engine` and the rule set versions.
- Built-in rule families (v0.1): `secrets/v1` (API keys, tokens, private keys, connection strings, `.env` values), `pii/v1` (emails, phone numbers, IPs), `paths/v1` (home dir, usernames, internal hostnames).
- Redaction must be **deterministic** for the same input + rule set, and **reversible only by the original owner** (replacement map is never exported by default).

## 6. Mapping to OpenTelemetry GenAI conventions

| ATF | OTel GenAI (indicative) |
|---|---|
| `header.model.provider` | `gen_ai.system` |
| `header.model.model` | `gen_ai.request.model` / `gen_ai.response.model` |
| `message` (assistant) | span `gen_ai.operation.name = chat`, event `gen_ai.content.completion` |
| `message` (user) | event `gen_ai.content.prompt` |
| `tool_call` / `tool_result` | span `gen_ai.operation.name = execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.call.id` |
| `usage.input_tokens` | `gen_ai.usage.input_tokens` |
| `usage.output_tokens` | `gen_ai.usage.output_tokens` |
| `error.kind` | span status `ERROR` + `error.type` |
| `trace_id` | W3C trace id (derived, 32 hex chars) |

Exact mapping tables live in `schema/otel-genai-map.md` once OTel stabilizes the conventions.

## 7. Versioning & conformance

- `atf_version` uses `major.minor`. Minor versions add optional fields and new event types; readers must ignore unknown types and fields.
- A **conformance suite** (`atf-conformance`) will ship fixture traces per harness; an adapter is "ATF 0.1 conformant" only when it passes.
- Adapters must never invent semantics: if a harness does not expose cost, omit `cost_usd` instead of estimating without a `x_cost_estimated: true` marker.

## 8. Open questions

1. Streaming: append `message_delta` events live, or only write finalized messages?
2. Subagents: inline events with `actor: subagent:<id>` vs. separate child traces linked by `child_trace_id` (v0.1 allows both; pick one for v1.0).
3. Cost: embed a pricing snapshot in the header (`pricing_version`) so historical costs are reproducible.
4. Encryption: optional envelope encryption for local-at-rest traces.
5. Binary artifacts (screenshots, recordings): reference by content hash (`x_artifact`) rather than inline.

## 9. Example (complete minimal trace)

```jsonl
{"atf_version":"0.1","type":"header","trace_id":"t1","id":"e0","seq":0,"ts":"2026-12-30T05:58:51.000Z","harness":{"name":"claude-code","version":"2.4.1"},"model":{"provider":"anthropic","model":"claude-sonnet-4-6"},"env":{"cwd":"/repo","git":{"branch":"fix/login","sha":"6aa7382"},"os":"windows"},"redaction":{"engine":"harnesslog-redact/0.1","rules":["secrets/v1","pii/v1"]}}
{"atf_version":"0.1","type":"message","trace_id":"t1","id":"e1","seq":1,"ts":"2026-12-30T05:58:52.000Z","turn":0,"step":0,"role":"user","content":[{"kind":"text","text":"The login test is flaky, fix it."}]}
{"atf_version":"0.1","type":"message","trace_id":"t1","id":"e2","seq":2,"ts":"2026-12-30T05:58:55.000Z","turn":0,"step":1,"role":"assistant","content":[{"kind":"text","text":"I'll run the test first."},{"kind":"tool_ref","call_id":"call_01"}]}
{"atf_version":"0.1","type":"tool_call","trace_id":"t1","id":"e3","seq":3,"ts":"2026-12-30T05:58:55.100Z","turn":0,"step":1,"call_id":"call_01","tool":"bash","tool_kind":"shell","input":{"command":"pnpm test login"}}
{"atf_version":"0.1","type":"tool_result","trace_id":"t1","id":"e4","seq":4,"ts":"2026-12-30T05:59:13.000Z","turn":0,"step":1,"call_id":"call_01","parent_id":"e3","status":"error","duration_ms":17900,"exit_code":1,"output":{"text":"FAIL test/login.test.ts …","truncated":true,"original_bytes":182233}}
{"atf_version":"0.1","type":"file_edit","trace_id":"t1","id":"e5","seq":5,"ts":"2026-12-30T06:00:02.000Z","turn":0,"step":2,"path":"test/login.test.ts","change":"modify","additions":4,"deletions":4,"diff":"@@ -18,7 +18,7 @@\n-  await sleep(500)\n+  await waitFor(() => screen.getByText('Welcome'))","parent_id":"e3"}
{"atf_version":"0.1","type":"usage","trace_id":"t1","id":"e6","seq":6,"ts":"2026-12-30T06:00:03.000Z","scope":"step","input_tokens":18234,"output_tokens":512,"cache_read_tokens":16000,"cost_usd":0.0412,"context_tokens":21000,"context_window":200000}
{"atf_version":"0.1","type":"outcome","trace_id":"t1","id":"e7","seq":7,"ts":"2026-12-30T06:01:20.000Z","status":"success","summary":"Replaced fixed sleep with waitFor; test passes.","duration_ms":149000,"total_cost_usd":0.41,"total_tokens":{"input":64000,"output":2300,"cache_read":50000}}
```
