import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultDbPath, openStore, type FlightStore } from "../src/store.js";
import { parseClaudeCodeSession } from "../src/adapters/claude-code.js";
import { parseCapyTranscript } from "../src/adapters/capy.js";
import type { AtfEvent } from "../src/types.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const claudeEvents = parseClaudeCodeSession(
  readFileSync(join(root, "tests/fixtures/claude-code-mini.jsonl"), "utf8"),
  "claude.jsonl",
);
const capyEvents = parseCapyTranscript(
  readFileSync(join(root, "tests/fixtures/capy-transcript-mini.json"), "utf8"),
  "capy.json",
);
const claudeTrace = claudeEvents[0].trace_id;
const capyTrace = capyEvents[0].trace_id;
const claudeSource = { path: "claude.jsonl", size: 100, mtimeMs: 1000 };
const capySource = { path: "capy.json", size: 200, mtimeMs: 2000 };

const cjkEvents: AtfEvent[] = [
  {
    atf_version: "0.1",
    type: "header",
    trace_id: "trace-cjk",
    id: "cjk-h",
    seq: 0,
    ts: "2026-12-29T10:00:00.000Z",
    harness: { name: "capy" },
    model: { model: "test-model" },
    env: {},
    title: "修复菜单显示与文案问题",
  },
  {
    atf_version: "0.1",
    type: "message",
    trace_id: "trace-cjk",
    id: "cjk-m",
    seq: 1,
    ts: "2026-12-29T10:00:01.000Z",
    role: "assistant",
    content: [{ kind: "text", text: "已修复菜单显示与文案问题" }],
  },
];

const pctEvents: AtfEvent[] = [
  {
    atf_version: "0.1",
    type: "header",
    trace_id: "trace-pct",
    id: "pct-h",
    seq: 0,
    ts: "2026-12-29T11:00:00.000Z",
    harness: { name: "claude-code" },
    model: { model: "test-model" },
    env: {},
    title: "Coverage check",
  },
  {
    atf_version: "0.1",
    type: "message",
    trace_id: "trace-pct",
    id: "pct-m",
    seq: 1,
    ts: "2026-12-29T11:00:01.000Z",
    role: "assistant",
    content: [{ kind: "text", text: "coverage reached 100% today" }],
  },
];

let store: FlightStore;
const tempDirs: string[] = [];

beforeEach(() => {
  store = openStore(":memory:");
});

afterEach(() => {
  store.close();
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("flight store", () => {
  it("indexes sessions and lists summaries", () => {
    expect(store.indexSession(claudeEvents, claudeSource)).toBe(true);
    expect(store.indexSession(capyEvents, capySource)).toBe(true);

    const sessions = store.listSessions();
    expect(sessions).toHaveLength(2);

    const claude = sessions.find((s) => s.traceId === claudeTrace)!;
    expect(claude).toMatchObject({
      harness: "claude-code",
      title: "Fix flaky login test",
      model: "claude-sonnet-4-6",
      gitBranch: "fix/login",
      cwd: "E:\\repo",
      messages: 4,
      toolCalls: 2,
      toolErrors: 1,
      inputTokens: 4300,
      outputTokens: 250,
      cacheReadTokens: 24_500,
      cacheWriteTokens: 200,
      peakContextTokens: 9900,
      durationMs: 78_000,
      eventCount: claudeEvents.length,
      sourcePath: "claude.jsonl",
    });
    expect(claude.startedAt).toBe("2026-12-30T05:58:52.000Z");

    const capy = sessions.find((s) => s.traceId === capyTrace)!;
    expect(capy).toMatchObject({
      harness: "capy",
      title: "Fix flaky login test with Capy",
      inputTokens: 1200,
      outputTokens: 250,
      toolCalls: 2,
    });
  });

  it("skips unchanged sources, reindexes on force or source change", () => {
    expect(store.indexSession(claudeEvents, claudeSource)).toBe(true);
    const total = store.getEvents(claudeTrace).total;
    expect(total).toBe(claudeEvents.length);

    expect(store.indexSession(claudeEvents, claudeSource)).toBe(false);
    expect(store.getEvents(claudeTrace).total).toBe(total);
    expect(store.listSessions()).toHaveLength(1);

    expect(store.indexSession(claudeEvents, claudeSource, { force: true })).toBe(true);
    expect(store.getEvents(claudeTrace).total).toBe(total);

    expect(store.indexSession(claudeEvents, { ...claudeSource, mtimeMs: 2000 })).toBe(true);
    expect(store.getEvents(claudeTrace).total).toBe(total);
    expect(store.listSessions()).toHaveLength(1);
  });

  it("paginates events in seq order", () => {
    store.indexSession(claudeEvents, claudeSource);
    const total = claudeEvents.length;

    const first = store.getEvents(claudeTrace, { limit: 3, offset: 0 });
    expect(first.total).toBe(total);
    expect(first.limit).toBe(3);
    expect(first.offset).toBe(0);
    expect(first.events.map((e) => e.seq)).toEqual([0, 1, 2]);

    const second = store.getEvents(claudeTrace, { limit: 3, offset: 3 });
    expect(second.events.map((e) => e.seq)).toEqual([3, 4, 5]);

    const past = store.getEvents(claudeTrace, { limit: 3, offset: total });
    expect(past.events).toEqual([]);

    const defaults = store.getEvents(claudeTrace);
    expect(defaults.limit).toBe(200);
    expect(defaults.events).toHaveLength(total);
  });

  it("searches English and CJK via FTS trigram, short CJK via LIKE", () => {
    store.indexSession(claudeEvents, claudeSource);
    store.indexSession(cjkEvents, { path: "cjk.json", size: 10, mtimeMs: 3000 });
    store.indexSession(pctEvents, { path: "pct.json", size: 10, mtimeMs: 4000 });

    const flaky = store.search("flaky");
    expect(flaky.length).toBeGreaterThan(0);
    const claudeHit = flaky.find((h) => h.traceId === claudeTrace)!;
    expect(claudeHit.snippet).toContain("flaky");
    expect(claudeHit.sessionTitle).toBe("Fix flaky login test");
    expect(claudeHit.type).toBeTruthy();
    expect(claudeHit.ts).toBeTruthy();

    const cjk3 = store.search("菜单显");
    expect(cjk3.some((h) => h.traceId === "trace-cjk")).toBe(true);
    expect(cjk3[0].snippet).toContain("菜单显");

    const cjk2 = store.search("菜单");
    expect(cjk2.some((h) => h.traceId === "trace-cjk")).toBe(true);
    expect(cjk2[0].snippet).toContain("菜单");

    const pct = store.search("0%");
    expect(pct.some((h) => h.traceId === "trace-pct")).toBe(true);

    expect(store.search("zzzznotfound")).toEqual([]);
    expect(store.search("   ")).toEqual([]);
    expect(() => store.search("100%_\\")).not.toThrow();
    expect(() => store.search('"quoted"')).not.toThrow();
  });

  it("aggregates stats across sessions", () => {
    store.indexSession(claudeEvents, claudeSource);
    store.indexSession(capyEvents, capySource);
    expect(store.stats()).toEqual({
      sessions: 2,
      events: claudeEvents.length + capyEvents.length,
      toolCalls: 4,
      toolErrors: 2,
      inputTokens: 5500,
      outputTokens: 500,
      cacheReadTokens: 32_500,
      cacheWriteTokens: 400,
    });
  });

  it("persists across reopen", () => {
    const dir = mkdtempSync(join(tmpdir(), "hlog-store-"));
    tempDirs.push(dir);
    const dbPath = join(dir, "nested", "flight.db");

    const first = openStore(dbPath);
    first.indexSession(claudeEvents, claudeSource);
    first.close();

    const second = openStore(dbPath);
    expect(second.listSessions()).toHaveLength(1);
    expect(second.getEvents(claudeTrace).events).toHaveLength(claudeEvents.length);
    expect(second.search("flaky").length).toBeGreaterThan(0);
    second.close();
  });

  it("rejects an empty event list", () => {
    expect(() => store.indexSession([], claudeSource)).toThrow();
  });

  it("defaults the db path to ~/.harnesslog/flight.db", () => {
    expect(defaultDbPath().replace(/\\/g, "/")).toMatch(/\/\.harnesslog\/flight\.db$/);
  });
});
