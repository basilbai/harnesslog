export type AtfEventType =
  | "header"
  | "message"
  | "tool_call"
  | "tool_result"
  | "file_edit"
  | "command"
  | "subagent"
  | "usage"
  | "approval"
  | "error"
  | "annotation"
  | "outcome";

export interface AtfEventBase {
  atf_version: "0.1";
  type: AtfEventType;
  trace_id: string;
  id: string;
  seq: number;
  ts: string;
  actor?: string;
  turn?: number;
  step?: number;
  parent_id?: string;
  redacted?: boolean;
}

export interface HeaderEvent extends AtfEventBase {
  type: "header";
  harness: { name: string; version?: string };
  model: { provider?: string; model: string; reasoning?: string };
  env: {
    cwd?: string;
    os?: string;
    host?: string;
    git?: { branch?: string; sha?: string; dirty?: boolean };
  };
  source?: { format?: string; path_hint?: string };
  redaction?: { engine?: string; rules?: string[] };
  title?: string;
  tags?: string[];
  parent_trace_id?: string;
  outcome?: "success" | "partial" | "failure" | "aborted" | "unknown";
}

export interface MessageContentBlock {
  kind: "text" | "thinking" | "tool_ref" | "image";
  text?: string;
  call_id?: string;
  alt?: string;
  truncated?: boolean;
  original_bytes?: number;
}

export interface MessageEvent extends AtfEventBase {
  type: "message";
  role: "user" | "assistant" | "system" | "developer" | "tool";
  content: MessageContentBlock[];
}

export interface ToolCallEvent extends AtfEventBase {
  type: "tool_call";
  call_id: string;
  tool: string;
  tool_kind?: string;
  input?: unknown;
}

export interface ToolResultEvent extends AtfEventBase {
  type: "tool_result";
  call_id: string;
  status: "ok" | "error" | "denied" | "timeout" | "cancelled";
  duration_ms?: number;
  exit_code?: number;
  output?: { text?: string; truncated?: boolean; original_bytes?: number };
  error?: { kind?: string; message?: string };
}

export interface UsageEvent extends AtfEventBase {
  type: "usage";
  scope: "step" | "turn" | "trace";
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  cost_usd?: number;
  context_tokens?: number;
  context_window?: number;
}

export type AtfEvent = HeaderEvent | MessageEvent | ToolCallEvent | ToolResultEvent | UsageEvent;
