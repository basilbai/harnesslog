import type { AtfEvent, HeaderEvent, ToolCallEvent, ToolResultEvent, UsageEvent } from "./types.js";

export interface EventAggregate {
  harness: string;
  title?: string;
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
  topTools: Array<{ tool: string; count: number }>;
}

export function aggregateEvents(events: AtfEvent[]): EventAggregate {
  const header = events.find((event) => event.type === "header") as HeaderEvent | undefined;
  let messages = 0;
  let toolCalls = 0;
  let toolErrors = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let peakContextTokens = 0;
  let firstTs: number | undefined;
  let lastTs: number | undefined;
  const toolCounts = new Map<string, number>();

  for (const event of events) {
    if (event.type === "message") messages += 1;
    if (event.type === "tool_call") {
      toolCalls += 1;
      const call = event as ToolCallEvent;
      toolCounts.set(call.tool, (toolCounts.get(call.tool) ?? 0) + 1);
    }
    if (event.type === "tool_result" && (event as ToolResultEvent).status === "error") toolErrors += 1;
    if (event.type === "usage") {
      const usage = event as UsageEvent;
      inputTokens += usage.input_tokens ?? 0;
      outputTokens += usage.output_tokens ?? 0;
      cacheReadTokens += usage.cache_read_tokens ?? 0;
      cacheWriteTokens += usage.cache_write_tokens ?? 0;
      peakContextTokens = Math.max(peakContextTokens, usage.context_tokens ?? 0);
    }
    const ms = Date.parse(event.ts);
    if (!Number.isNaN(ms)) {
      if (firstTs === undefined || ms < firstTs) firstTs = ms;
      if (lastTs === undefined || ms > lastTs) lastTs = ms;
    }
  }

  const topTools = [...toolCounts.entries()]
    .map(([tool, count]) => ({ tool, count }))
    .sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool));

  const startedAt = header?.ts ?? (firstTs !== undefined ? new Date(firstTs).toISOString() : undefined);
  const endedAt = lastTs !== undefined ? new Date(lastTs).toISOString() : undefined;

  return {
    harness: header?.harness?.name ?? "unknown",
    ...(header?.title ? { title: header.title } : {}),
    ...(header?.env?.cwd ? { cwd: header.env.cwd } : {}),
    ...(header?.env?.git?.branch ? { gitBranch: header.env.git.branch } : {}),
    ...(header?.model?.model ? { model: header.model.model } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(endedAt ? { endedAt } : {}),
    ...(firstTs !== undefined && lastTs !== undefined ? { durationMs: Math.max(0, lastTs - firstTs) } : {}),
    messages,
    toolCalls,
    toolErrors,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    peakContextTokens,
    eventCount: events.length,
    topTools,
  };
}
