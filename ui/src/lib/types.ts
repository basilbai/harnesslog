export interface AtfEvent {
  atf_version: string;
  type: string;
  trace_id: string;
  id: string;
  seq: number;
  ts: string;
  turn?: number;
  step?: number;
  parent_id?: string;
  [key: string]: unknown;
}

export interface MessageBlock {
  kind: string;
  text?: string;
  call_id?: string;
  truncated?: boolean;
}

export interface HeaderEvent extends AtfEvent {
  type: "header";
  harness: { name: string; version?: string };
  model: { provider?: string; model: string; reasoning?: string };
  env?: { cwd?: string; git?: { branch?: string } };
  title?: string;
}

export interface MessageEvent extends AtfEvent {
  type: "message";
  role: string;
  content: MessageBlock[];
}

export interface ToolCallEvent extends AtfEvent {
  type: "tool_call";
  call_id: string;
  tool: string;
  tool_kind?: string;
  input?: unknown;
}

export interface ToolResultEvent extends AtfEvent {
  type: "tool_result";
  call_id: string;
  status: string;
  duration_ms?: number;
  output?: { text?: string; truncated?: boolean };
  error?: { kind?: string; message?: string };
}

export interface UsageEvent extends AtfEvent {
  type: "usage";
  scope: string;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  context_tokens?: number;
  cost_usd?: number;
}

export interface ErrorEvent extends AtfEvent {
  type: "error";
  kind: string;
  message: string;
  recoverable?: boolean;
}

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

export interface EventPage {
  traceId: string;
  events: AtfEvent[];
  total: number;
  limit: number;
  offset: number;
}
