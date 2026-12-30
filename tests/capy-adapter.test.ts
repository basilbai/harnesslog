import { describe, it, expect } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseCapyTranscript, extractCapyTranscript } from "../src/adapters/capy.js";
import type { HeaderEvent, MessageEvent, ToolCallEvent, ToolResultEvent, UsageEvent } from "../src/types.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = readFileSync(join(root, "tests/fixtures/capy-transcript-mini.json"), "utf8");
const schema = JSON.parse(readFileSync(join(root, "schema/atf-0.1.schema.json"), "utf8"));
const validate = new Ajv2020({ strict: false, allErrors: true, validateFormats: false }).compile(schema);

describe("Capy adapter", () => {
  const events = parseCapyTranscript(fixture, "tests/fixtures/capy-transcript-mini.json");

  it("emits events that all validate against the ATF v0.1 schema", () => {
    expect(events.length).toBeGreaterThan(8);
    for (const event of events) {
      expect(validate(event), JSON.stringify(validate.errors)).toBe(true);
    }
  });

  it("starts with a header carrying thread metadata", () => {
    const header = events[0] as HeaderEvent;
    expect(header.type).toBe("header");
    expect(header.harness.name).toBe("capy");
    expect(header.trace_id).toBe("jam_01TESTTHREAD0000000000000");
    expect(header.title).toBe("Fix flaky login test with Capy");
    expect(header.model).toMatchObject({
      provider: "deepseek",
      model: "deepseek/deepseek-v4.1-flash-1214-ads",
      reasoning: "max",
    });
    expect(header.source?.format).toBe("capy-transcript");
    expect((header as any).x_capy_thread_code).toBe("DEMO-1");
  });

  it("assigns sequential seq numbers and monotonic timestamps", () => {
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
    const times = events.map((e) => Date.parse(e.ts));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThanOrEqual(times[i - 1]);
  });

  it("maps user and assistant items to messages with turns", () => {
    const messages = events.filter((e): e is MessageEvent => e.type === "message");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "assistant", "assistant"]);
    expect(messages[0].content).toEqual([{ kind: "text", text: "Fix the flaky login test." }]);
    expect(messages[0].turn).toBe(1);
    expect(messages[1].turn).toBe(1);
  });

  it("maps tool items with calls to paired tool_call / tool_result events", () => {
    const calls = events.filter((e): e is ToolCallEvent => e.type === "tool_call");
    const results = events.filter((e): e is ToolResultEvent => e.type === "tool_result");
    expect(calls.map((c) => [c.call_id, c.tool, c.tool_kind])).toEqual([
      ["call_aaaaaaaaaaaaaaaaaaaaaa01", "bash", "shell"],
      ["call_aaaaaaaaaaaaaaaaaaaaaa02", "edit", "file_edit"],
    ]);
    expect(calls[0].input).toEqual({ command: "pnpm test login", description: "Run login test" });
    expect(results.map((r) => [r.call_id, r.status, r.duration_ms])).toEqual([
      ["call_aaaaaaaaaaaaaaaaaaaaaa01", "error", 18_000],
      ["call_aaaaaaaaaaaaaaaaaaaaaa02", "ok", 250],
    ]);
    expect(results[0].output?.text).toContain("expected 'Welcome'");

    const errors = events.filter((e) => e.type === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ kind: "tool_error", recoverable: true });
  });

  it("emits a trace-scope usage event from thread cost totals", () => {
    const usage = events.filter((e): e is UsageEvent => e.type === "usage");
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      scope: "trace",
      input_tokens: 1200,
      output_tokens: 250,
      cache_read_tokens: 8000,
      cache_write_tokens: 200,
      cost_usd: 0.12,
    });
  });

  it("splits multi-call tool items into one call per sub-call", () => {
    const events = parseCapyTranscript({
      items: [
        {
          id: "call_multi",
          source: "tool",
          tool: "execute",
          calls: [
            { tool: "bash", durationMs: 10, input: { text: '{"command":"echo a"}' }, result: { text: "a", is_error: false } },
            { tool: "web_search", durationMs: 20, input: { text: '{"query":"x"}' }, result: { text: "{}", is_error: false } },
          ],
          createdAt: "2026-12-30T05:00:00.000Z",
        },
      ],
    });
    const calls = events.filter((e): e is ToolCallEvent => e.type === "tool_call");
    expect(calls.map((c) => [c.call_id, c.tool, c.tool_kind])).toEqual([
      ["call_multi#0", "bash", "shell"],
      ["call_multi#1", "web_search", "web"],
    ]);
  });

  it("handles REST-style items without expanded input or result", () => {
    const events = parseCapyTranscript([
      { id: "u1", source: "user", text: "Run the tests", createdAt: "2026-12-30T05:00:00.000Z" },
      { id: "call_rest_1", source: "tool", tool: "bash", text: "Run tests", createdAt: "2026-12-30T05:00:01.000Z" },
    ]);
    const calls = events.filter((e): e is ToolCallEvent => e.type === "tool_call");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      call_id: "call_rest_1",
      tool: "bash",
      tool_kind: "shell",
      input: { description: "Run tests" },
    });
    expect(events.filter((e) => e.type === "tool_result")).toHaveLength(0);
    expect((events[0] as HeaderEvent).model.model).toBe("unknown");
    for (const event of events) expect(validate(event), JSON.stringify(validate.errors)).toBe(true);
  });

  it("accepts arrays and transcript pages, and rejects unrelated JSON", () => {
    expect(extractCapyTranscript([{ source: "user", text: "hi" }]).items).toHaveLength(1);
    expect(extractCapyTranscript({ items: [], cursor: null }).items).toEqual([]);
    expect(() => extractCapyTranscript({ hello: "world" })).toThrow();
    expect(() => extractCapyTranscript("{not json")).toThrow();
  });
});
