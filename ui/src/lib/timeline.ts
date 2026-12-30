import type {
  AtfEvent,
  ErrorEvent,
  MessageEvent,
  ToolCallEvent,
  ToolResultEvent,
  UsageEvent,
} from "./types";

export interface TimelineMessage {
  kind: "message";
  event: MessageEvent;
}

export interface TimelineTool {
  kind: "tool";
  callId: string;
  call?: ToolCallEvent;
  result?: ToolResultEvent;
  error?: ErrorEvent;
}

export interface TimelineUsage {
  kind: "usage";
  event: UsageEvent;
}

export interface TimelineError {
  kind: "error";
  event: ErrorEvent;
}

export interface TimelineOther {
  kind: "other";
  event: AtfEvent;
}

export type TimelineItem = TimelineMessage | TimelineTool | TimelineUsage | TimelineError | TimelineOther;

export interface UsagePoint {
  seq: number;
  ts: string;
  contextTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export function buildTimeline(events: AtfEvent[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  const toolByCallId = new Map<string, TimelineTool>();
  const toolByResultId = new Map<string, TimelineTool>();

  for (const event of events) {
    if (event.type === "header") continue;

    if (event.type === "message") {
      items.push({ kind: "message", event: event as MessageEvent });
      continue;
    }

    if (event.type === "tool_call") {
      const call = event as ToolCallEvent;
      const item: TimelineTool = { kind: "tool", callId: call.call_id, call };
      items.push(item);
      toolByCallId.set(call.call_id, item);
      continue;
    }

    if (event.type === "tool_result") {
      const result = event as ToolResultEvent;
      const existing = toolByCallId.get(result.call_id);
      if (existing) {
        existing.result = result;
        toolByResultId.set(result.id, existing);
      } else {
        const item: TimelineTool = { kind: "tool", callId: result.call_id, result };
        items.push(item);
        toolByResultId.set(result.id, item);
      }
      continue;
    }

    if (event.type === "error") {
      const error = event as ErrorEvent;
      const owner = error.parent_id ? toolByResultId.get(error.parent_id) : undefined;
      if (owner) owner.error = error;
      else items.push({ kind: "error", event: error });
      continue;
    }

    if (event.type === "usage") {
      items.push({ kind: "usage", event: event as UsageEvent });
      continue;
    }

    items.push({ kind: "other", event });
  }

  return items;
}

export function usageSeries(events: AtfEvent[]): UsagePoint[] {
  const points: UsagePoint[] = [];
  for (const event of events) {
    if (event.type !== "usage") continue;
    const usage = event as UsageEvent;
    points.push({
      seq: usage.seq,
      ts: usage.ts,
      contextTokens: usage.context_tokens ?? 0,
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheReadTokens: usage.cache_read_tokens ?? 0,
      cacheWriteTokens: usage.cache_write_tokens ?? 0,
    });
  }
  return points;
}
