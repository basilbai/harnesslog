import { ATF_VERSION, newId, toIso, truncate } from "../atf.js";
import type {
  AtfEvent,
  HeaderEvent,
  MessageContentBlock,
  MessageEvent,
  ToolCallEvent,
  ToolResultEvent,
  UsageEvent,
} from "../types.js";

const MAX_TEXT = 32_000;
const MAX_OUTPUT = 64_000;

const TOOL_KIND: Record<string, string> = {
  Bash: "shell",
  Read: "file_read",
  Glob: "search",
  Grep: "search",
  LS: "search",
  Edit: "file_edit",
  MultiEdit: "file_edit",
  NotebookEdit: "file_edit",
  Write: "file_write",
  WebFetch: "web",
  WebSearch: "web",
  Task: "subagent",
  Agent: "subagent",
};

function toolKind(name: string): string {
  if (TOOL_KIND[name]) return TOOL_KIND[name];
  if (name.startsWith("mcp__")) return "mcp";
  return "other";
}

type RawEntry = Record<string, any>;

function nonNegInt(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b: any) => (typeof b === "string" ? b : typeof b?.text === "string" ? b.text : ""))
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

export function parseClaudeCodeSession(raw: string, pathHint?: string): AtfEvent[] {
  const entries: RawEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      entries.push(JSON.parse(trimmed));
    } catch {
      // skip malformed lines
    }
  }

  let sessionId: string | undefined;
  let version: string | undefined;
  let cwd: string | undefined;
  let gitBranch: string | undefined;
  let model: string | undefined;
  let title: string | undefined;
  let firstTs: string | undefined;

  for (const e of entries) {
    if (typeof e.sessionId === "string" && !sessionId) sessionId = e.sessionId;
    if (typeof e.version === "string" && !version) version = e.version;
    if (typeof e.cwd === "string" && !cwd) cwd = e.cwd;
    if (typeof e.gitBranch === "string" && !gitBranch) gitBranch = e.gitBranch;
    if (e.type === "assistant" && typeof e.message?.model === "string" && !model) model = e.message.model;
    if (e.type === "custom-title" && typeof e.customTitle === "string") title = e.customTitle;
    if (e.type === "agent-name" && typeof e.agentName === "string" && !title) title = e.agentName;
    if (typeof e.timestamp === "string" && !firstTs) firstTs = e.timestamp;
  }

  const traceId = sessionId ?? newId();
  let ts = toIso(firstTs, new Date().toISOString());
  const body: AtfEvent[] = [];
  let turn = 0;
  let step = 0;
  const callStartedAt = new Map<string, number>();

  const make = (fields: Record<string, unknown>): any => ({
    atf_version: ATF_VERSION,
    trace_id: traceId,
    id: newId(),
    seq: -1,
    ts,
    ...fields,
  });

  for (const e of entries) {
    ts = toIso(e.timestamp, ts);
    const msg = e.message;

    if (e.type === "user" && msg) {
      const content = msg.content;
      if (typeof content === "string") {
        turn += 1;
        step = 0;
        const block: MessageContentBlock = { kind: "text", ...truncate(content, MAX_TEXT) };
        body.push(make({ type: "message", role: "user", turn, step, content: [block] }) as MessageEvent);
      } else if (Array.isArray(content)) {
        const blocks: MessageContentBlock[] = [];
        const results: ToolResultEvent[] = [];
        for (const b of content) {
          if (b?.type === "text" && typeof b.text === "string") {
            blocks.push({ kind: "text", ...truncate(b.text, MAX_TEXT) });
          } else if (b?.type === "tool_result" && typeof b.tool_use_id === "string" && b.tool_use_id) {
            const callId = b.tool_use_id;
            const output = truncate(toolResultText(b.content), MAX_OUTPUT);
            const started = callStartedAt.get(callId);
            const ended = Date.parse(ts);
            const duration =
              started !== undefined && !Number.isNaN(ended) ? Math.max(0, ended - started) : undefined;
            results.push(
              make({
                type: "tool_result",
                call_id: callId,
                status: b.is_error ? "error" : "ok",
                ...(duration !== undefined ? { duration_ms: duration } : {}),
                output,
              }) as ToolResultEvent,
            );
          }
        }
        if (blocks.length > 0) {
          turn += 1;
          step = 0;
          body.push(make({ type: "message", role: "user", turn, step, content: blocks }) as MessageEvent);
        }
        for (const r of results) body.push(r);
      }
      continue;
    }

    if (e.type === "assistant" && msg && Array.isArray(msg.content)) {
      step += 1;
      const blocks: MessageContentBlock[] = [];
      const calls: ToolCallEvent[] = [];
      for (const b of msg.content) {
        if (b?.type === "text" && typeof b.text === "string") {
          blocks.push({ kind: "text", ...truncate(b.text, MAX_TEXT) });
        } else if (b?.type === "thinking" && typeof b.thinking === "string") {
          blocks.push({ kind: "thinking", ...truncate(b.thinking, MAX_TEXT) });
        } else if (b?.type === "tool_use") {
          const callId = typeof b.id === "string" && b.id ? b.id : newId();
          const name = typeof b.name === "string" && b.name ? b.name : "unknown";
          blocks.push({ kind: "tool_ref", call_id: callId });
          calls.push(
            make({
              type: "tool_call",
              call_id: callId,
              tool: name,
              tool_kind: toolKind(name),
              input: b.input ?? {},
            }) as ToolCallEvent,
          );
        }
      }
      const messageEvent = make({
        type: "message",
        role: "assistant",
        turn,
        step,
        content: blocks,
      }) as MessageEvent;
      body.push(messageEvent);
      for (const c of calls) {
        c.parent_id = messageEvent.id;
        callStartedAt.set(c.call_id, Date.parse(ts));
        body.push(c);
      }

      const u = msg.usage;
      if (u && typeof u === "object") {
        const input = nonNegInt(u.input_tokens);
        const output = nonNegInt(u.output_tokens);
        const cacheRead = nonNegInt(u.cache_read_input_tokens);
        const cacheWrite = nonNegInt(u.cache_creation_input_tokens);
        body.push(
          make({
            type: "usage",
            scope: "step",
            turn,
            step,
            parent_id: messageEvent.id,
            input_tokens: input,
            output_tokens: output,
            cache_read_tokens: cacheRead,
            cache_write_tokens: cacheWrite,
            context_tokens: input + cacheRead + cacheWrite,
          }) as UsageEvent,
        );
      }
    }
  }

  const header = make({
    ts: toIso(firstTs, new Date().toISOString()),
    type: "header",
    harness: { name: "claude-code", ...(version ? { version } : {}) },
    model: { provider: "anthropic", model: model ?? "unknown" },
    env: {
      ...(cwd ? { cwd } : {}),
      os: process.platform,
      ...(gitBranch ? { git: { branch: gitBranch } } : {}),
    },
    source: { format: "claude-code-jsonl", ...(pathHint ? { path_hint: pathHint } : {}) },
    ...(title ? { title } : {}),
  }) as HeaderEvent;

  const events: AtfEvent[] = [header, ...body];
  events.forEach((event, index) => {
    event.seq = index;
  });
  return events;
}
