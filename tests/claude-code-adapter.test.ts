import { describe, it, expect } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseClaudeCodeSession } from "../src/adapters/claude-code.js";
import type { HeaderEvent, MessageEvent, ToolCallEvent, ToolResultEvent, UsageEvent } from "../src/types.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = readFileSync(join(root, "tests/fixtures/claude-code-mini.jsonl"), "utf8");
const schema = JSON.parse(readFileSync(join(root, "schema/atf-0.1.schema.json"), "utf8"));
const validate = new Ajv2020({ strict: false, allErrors: true, validateFormats: false }).compile(schema);

describe("Claude Code adapter", () => {
  const events = parseClaudeCodeSession(fixture, "tests/fixtures/claude-code-mini.jsonl");

  it("emits events that all validate against the ATF v0.1 schema", () => {
    expect(events.length).toBeGreaterThan(8);
    for (const event of events) {
      expect(validate(event), JSON.stringify(validate.errors)).toBe(true);
    }
  });

  it("starts with a header carrying session metadata", () => {
    const header = events[0] as HeaderEvent;
    expect(header.type).toBe("header");
    expect(header.harness.name).toBe("claude-code");
    expect(header.harness.version).toBe("2.1.358");
    expect(header.trace_id).toBe("11111111-1111-7111-8111-111111111111");
    expect(header.model.model).toBe("claude-sonnet-4-6");
    expect(header.env.cwd).toBe("E:\\repo");
    expect(header.env.git?.branch).toBe("fix/login");
    expect(header.title).toBe("Fix flaky login test");
    expect(header.source?.format).toBe("claude-code-jsonl");
  });

  it("assigns sequential seq numbers and monotonic timestamps", () => {
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
    const times = events.map((e) => Date.parse(e.ts));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThanOrEqual(times[i - 1]);
  });

  it("maps messages with text, thinking and tool_ref blocks", () => {
    const messages = events.filter((e): e is MessageEvent => e.type === "message");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "assistant", "assistant"]);
    expect(messages[0].content).toEqual([{ kind: "text", text: "Fix the flaky login test." }]);
    expect(messages[1].content.map((b) => b.kind)).toEqual(["text", "tool_ref"]);
    expect(messages[1].content[1].call_id).toBe("call_01");
    expect(messages[1].turn).toBe(1);
  });

  it("emits tool_call and tool_result events with kind, status and duration", () => {
    const calls = events.filter((e): e is ToolCallEvent => e.type === "tool_call");
    const results = events.filter((e): e is ToolResultEvent => e.type === "tool_result");
    expect(calls.map((c) => [c.call_id, c.tool, c.tool_kind])).toEqual([
      ["call_01", "Bash", "shell"],
      ["call_02", "Edit", "file_edit"],
    ]);
    expect(calls[0].parent_id).toBeTypeOf("string");
    expect(results.map((r) => [r.call_id, r.status])).toEqual([
      ["call_01", "error"],
      ["call_02", "ok"],
    ]);
    expect(results[0].duration_ms).toBe(18_000);
    expect(results[0].output?.text).toContain("expected 'Welcome'");
    expect(results[1].duration_ms).toBe(1_000);
  });

  it("emits step usage events with context_tokens = input + cache read + cache write", () => {
    const usage = events.filter((e): e is UsageEvent => e.type === "usage");
    expect(usage).toHaveLength(3);
    expect(usage[0]).toMatchObject({
      scope: "step",
      input_tokens: 1200,
      output_tokens: 120,
      cache_read_tokens: 8000,
      cache_write_tokens: 200,
      context_tokens: 9400,
    });
    expect(usage[2].context_tokens).toBe(1600 + 8300);
  });

  it("skips malformed lines instead of throwing", () => {
    const withGarbage = fixture + "\n{not json\n\n";
    expect(parseClaudeCodeSession(withGarbage).length).toBe(events.length);
  });
});
