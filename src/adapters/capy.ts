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
  bash: "shell",
  shell: "shell",
  terminal: "shell",
  read: "file_read",
  read_file: "file_read",
  write: "file_write",
  create: "file_write",
  edit: "file_edit",
  patch: "file_edit",
  multiedit: "file_edit",
  grep: "search",
  glob: "search",
  search: "search",
  find: "search",
  ls: "search",
  web_search: "web",
  web_fetch: "web",
  fetch: "web",
  browse: "browser",
};

function toolKind(name: string): string {
  const key = name.toLowerCase();
  if (TOOL_KIND[key]) return TOOL_KIND[key];
  if (key.startsWith("mcp") || key.includes("__")) return "mcp";
  return "other";
}

interface CapyCall {
  tool?: string;
  durationMs?: number;
  input?: { text?: string; chars?: number };
  result?: { text?: string; chars?: number; is_error?: boolean };
}

interface CapyItem {
  id?: string;
  source?: string;
  text?: string;
  tool?: string;
  callId?: string;
  model?: string;
  authorName?: string;
  createdAt?: string;
  calls?: CapyCall[];
  input?: { text?: string; chars?: number };
  result?: { text?: string; chars?: number; is_error?: boolean };
}

interface CapyThreadMeta {
  id?: string;
  code?: string;
  title?: string;
  model?: { id?: string; reasoning?: string } | string;
  cost?: {
    dollars?: string;
    token_kinds?: {
      uncached_input?: number;
      cache_read?: number;
      cache_write?: number;
      output?: number;
      reasoning?: number;
    };
  };
}

interface CapyTranscriptSource {
  items: CapyItem[];
  thread: CapyThreadMeta;
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function extractCapyTranscript(input: unknown): CapyTranscriptSource {
  const data = typeof input === "string" ? JSON.parse(input) : input;
  if (Array.isArray(data)) return { items: data as CapyItem[], thread: {} };
  if (!isObject(data)) throw new Error("Capy transcript must be an object or an array of items");

  if (isObject(data.transcript) && Array.isArray(data.transcript.items)) {
    return {
      items: data.transcript.items as CapyItem[],
      thread: {
        id: typeof data.id === "string" ? data.id : undefined,
        code: typeof data.code === "string" ? data.code : undefined,
        title: typeof data.title === "string" ? data.title : undefined,
        model: data.model,
        cost: data.cost,
      },
    };
  }
  if (Array.isArray(data.items)) {
    return {
      items: data.items as CapyItem[],
      thread: {
        id: typeof data.id === "string" ? data.id : undefined,
        code: typeof data.code === "string" ? data.code : undefined,
        title: typeof data.title === "string" ? data.title : undefined,
        model: data.model,
        cost: data.cost,
      },
    };
  }
  throw new Error("Capy transcript has no items (expected { items } or { transcript: { items } })");
}

function parseInputText(text: string | undefined): unknown {
  if (!text) return undefined;
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? parsed : { value: parsed };
  } catch {
    return { text };
  }
}

function parseMoney(value: string | undefined): number | undefined {
  if (typeof value !== "string") return undefined;
  const n = Number(value.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function nonNegInt(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

function firstLine(text: string): string {
  const line = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? text;
  return line.trim().slice(0, 500);
}

export function parseCapyTranscript(input: unknown, pathHint?: string): AtfEvent[] {
  const { items, thread } = extractCapyTranscript(input);

  const modelId =
    (typeof thread.model === "string" ? thread.model : thread.model?.id) ??
    items.find((item) => typeof item.model === "string" && item.model)?.model;
  const reasoning = typeof thread.model === "object" ? thread.model?.reasoning : undefined;
  const provider = modelId?.includes("/") ? modelId.split("/")[0] : undefined;
  const traceId = thread.id ?? items.find((item) => typeof item.id === "string")?.id ?? newId();

  const firstCreatedAt = items.find((item) => typeof item.createdAt === "string")?.createdAt;
  const fallbackTs = new Date().toISOString();
  let ts = toIso(firstCreatedAt, fallbackTs);
  const body: AtfEvent[] = [];
  let turn = 0;
  let step = 0;

  const make = (fields: Record<string, unknown>): any => ({
    atf_version: ATF_VERSION,
    trace_id: traceId,
    id: newId(),
    seq: -1,
    ts,
    ...fields,
  });

  const emitCall = (
    callId: string,
    tool: string,
    input: unknown,
    result: CapyCall["result"],
    durationMs?: number,
  ): void => {
    body.push(
      make({
        type: "tool_call",
        call_id: callId,
        tool,
        tool_kind: toolKind(tool),
        input: input ?? {},
      }) as ToolCallEvent,
    );
    if (!result) return;
    const output = truncate(result.text ?? "", MAX_OUTPUT);
    const isError = result.is_error === true;
    const duration = nonNegInt(durationMs);
    const resultEvent = make({
      type: "tool_result",
      call_id: callId,
      status: isError ? "error" : "ok",
      ...(duration !== undefined ? { duration_ms: duration } : {}),
      output,
    }) as ToolResultEvent;
    body.push(resultEvent);
    if (isError) {
      body.push(
        make({
          type: "error",
          kind: "tool_error",
          message: firstLine(result.text ?? `${tool} failed`),
          recoverable: true,
          parent_id: resultEvent.id,
        }),
      );
    }
  };

  for (const item of items) {
    if (typeof item.createdAt === "string") ts = toIso(item.createdAt, ts);

    if (item.source === "user") {
      turn += 1;
      step = 0;
      const block: MessageContentBlock = { kind: "text", ...truncate(item.text ?? "", MAX_TEXT) };
      body.push(make({ type: "message", role: "user", turn, step, content: [block] }) as MessageEvent);
      continue;
    }

    if (item.source === "assistant") {
      step += 1;
      const block: MessageContentBlock = { kind: "text", ...truncate(item.text ?? "", MAX_TEXT) };
      body.push(make({ type: "message", role: "assistant", turn, step, content: [block] }) as MessageEvent);
      continue;
    }

    if (item.source === "tool") {
      step += 1;
      const calls = Array.isArray(item.calls) ? item.calls : [];
      if (calls.length > 0) {
        calls.forEach((call, index) => {
          const baseId = item.id ?? newId();
          const callId = calls.length === 1 ? baseId : `${baseId}#${index}`;
          const tool = call.tool ?? item.tool ?? "unknown";
          const input =
            parseInputText(call.input?.text) ?? parseInputText(item.input?.text) ?? (item.text ? { description: item.text } : {});
          emitCall(callId, tool, input, call.result, call.durationMs);
        });
      } else {
        const baseId = item.id ?? newId();
        const tool = item.tool ?? "unknown";
        const input = parseInputText(item.input?.text) ?? (item.text ? { description: item.text } : {});
        emitCall(baseId, tool, input, item.result);
      }
    }
  }

  const kinds = thread.cost?.token_kinds;
  if (kinds) {
    const costUsd = parseMoney(thread.cost?.dollars);
    body.push(
      make({
        type: "usage",
        scope: "trace",
        input_tokens: nonNegInt(kinds.uncached_input) ?? 0,
        output_tokens: nonNegInt(kinds.output) ?? 0,
        cache_read_tokens: nonNegInt(kinds.cache_read) ?? 0,
        cache_write_tokens: nonNegInt(kinds.cache_write) ?? 0,
        ...(costUsd !== undefined ? { cost_usd: costUsd } : {}),
      }) as UsageEvent,
    );
  }

  const header = make({
    ts: toIso(firstCreatedAt, fallbackTs),
    type: "header",
    harness: { name: "capy" },
    model: {
      ...(provider ? { provider } : {}),
      model: modelId ?? "unknown",
      ...(reasoning ? { reasoning } : {}),
    },
    env: { os: process.platform },
    source: { format: "capy-transcript", ...(pathHint ? { path_hint: pathHint } : {}) },
    ...(thread.title ? { title: thread.title } : {}),
    ...(thread.code ? { x_capy_thread_code: thread.code } : {}),
  }) as HeaderEvent;

  const events: AtfEvent[] = [header, ...body];
  events.forEach((event, index) => {
    event.seq = index;
  });
  return events;
}
