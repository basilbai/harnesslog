import { describe, it, expect } from "vitest";
import { buildTimeline, usageSeries } from "./timeline";
import type { AtfEvent } from "./types";

const base = { atf_version: "0.1" as const, trace_id: "t1" };
const events: AtfEvent[] = [
  {
    ...base,
    type: "header",
    id: "h",
    seq: 0,
    ts: "2026-12-30T05:00:00.000Z",
    harness: { name: "claude-code" },
    model: { model: "m" },
    env: {},
  },
  {
    ...base,
    type: "message",
    id: "m1",
    seq: 1,
    ts: "2026-12-30T05:00:01.000Z",
    role: "user",
    content: [{ kind: "text", text: "run the tests" }],
  },
  {
    ...base,
    type: "message",
    id: "m2",
    seq: 2,
    ts: "2026-12-30T05:00:02.000Z",
    role: "assistant",
    content: [
      { kind: "text", text: "running" },
      { kind: "tool_ref", call_id: "call_1" },
    ],
  },
  {
    ...base,
    type: "tool_call",
    id: "tc1",
    seq: 3,
    ts: "2026-12-30T05:00:03.000Z",
    call_id: "call_1",
    tool: "Bash",
    tool_kind: "shell",
    input: { command: "pnpm test" },
  },
  {
    ...base,
    type: "tool_result",
    id: "res-1",
    seq: 4,
    ts: "2026-12-30T05:00:04.000Z",
    call_id: "call_1",
    status: "error",
    output: { text: "boom" },
  },
  {
    ...base,
    type: "error",
    id: "err-1",
    seq: 5,
    ts: "2026-12-30T05:00:04.000Z",
    kind: "tool_error",
    message: "boom",
    parent_id: "res-1",
  },
  {
    ...base,
    type: "usage",
    id: "u1",
    seq: 6,
    ts: "2026-12-30T05:00:05.000Z",
    scope: "step",
    input_tokens: 100,
    output_tokens: 10,
    cache_read_tokens: 20,
    cache_write_tokens: 0,
    context_tokens: 120,
  },
  {
    ...base,
    type: "tool_call",
    id: "tc2",
    seq: 7,
    ts: "2026-12-30T05:00:06.000Z",
    call_id: "call_2",
    tool: "Read",
    tool_kind: "file_read",
    input: { file_path: "a.ts" },
  },
  {
    ...base,
    type: "tool_result",
    id: "res-2",
    seq: 8,
    ts: "2026-12-30T05:00:07.000Z",
    call_id: "call_2",
    status: "ok",
    output: { text: "ok" },
  },
  {
    ...base,
    type: "usage",
    id: "u2",
    seq: 9,
    ts: "2026-12-30T05:00:08.000Z",
    scope: "step",
    context_tokens: 240,
  },
  {
    ...base,
    type: "tool_result",
    id: "res-3",
    seq: 10,
    ts: "2026-12-30T05:00:09.000Z",
    call_id: "call_3",
    status: "ok",
    output: { text: "orphan result" },
  },
  {
    ...base,
    type: "error",
    id: "err-2",
    seq: 11,
    ts: "2026-12-30T05:00:10.000Z",
    kind: "unknown",
    message: "standalone",
    parent_id: "missing",
  },
];

describe("buildTimeline", () => {
  const items = buildTimeline(events);

  it("skips the header and preserves event order", () => {
    expect(items.map((item) => item.kind)).toEqual([
      "message",
      "message",
      "tool",
      "usage",
      "tool",
      "usage",
      "tool",
      "error",
    ]);
  });

  it("pairs tool calls with results and attaches errors by parent_id", () => {
    const first = items[2];
    if (first.kind !== "tool") throw new Error("expected tool item");
    expect(first.callId).toBe("call_1");
    expect(first.call?.tool).toBe("Bash");
    expect(first.result?.status).toBe("error");
    expect(first.error?.message).toBe("boom");

    const second = items[4];
    if (second.kind !== "tool") throw new Error("expected tool item");
    expect(second.callId).toBe("call_2");
    expect(second.result?.status).toBe("ok");
    expect(second.error).toBeUndefined();
  });

  it("keeps orphan tool results and standalone errors", () => {
    const orphan = items[6];
    if (orphan.kind !== "tool") throw new Error("expected tool item");
    expect(orphan.callId).toBe("call_3");
    expect(orphan.call).toBeUndefined();
    expect(orphan.result?.output?.text).toBe("orphan result");

    const standalone = items[7];
    if (standalone.kind !== "error") throw new Error("expected error item");
    expect(standalone.event.message).toBe("standalone");
  });

  it("builds a usage series for charts", () => {
    expect(usageSeries(events)).toEqual([
      {
        seq: 6,
        ts: "2026-12-30T05:00:05.000Z",
        contextTokens: 120,
        inputTokens: 100,
        outputTokens: 10,
        cacheReadTokens: 20,
        cacheWriteTokens: 0,
      },
      {
        seq: 9,
        ts: "2026-12-30T05:00:08.000Z",
        contextTokens: 240,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ]);
  });
});
