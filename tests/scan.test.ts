import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { formatScan, scan } from "../src/scan.js";
import { discoverSessions } from "../src/discover.js";
import { openStore } from "../src/store.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = join(root, "tests/fixtures/claude-code-mini.jsonl");

const dirs: string[] = [];
function fakeHome(): string {
  const home = mkdtempSync(join(tmpdir(), "hlog-home-"));
  dirs.push(home);
  return home;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("discover + scan", () => {
  it("discovers Claude Code jsonl files under a fake home and summarizes them", () => {
    const home = fakeHome();
    const projectDir = join(home, ".claude", "projects", "E--repo");
    mkdirSync(projectDir, { recursive: true });
    copyFileSync(fixture, join(projectDir, "11111111-1111-7111-8111-111111111111.jsonl"));
    writeFileSync(join(projectDir, "notes.txt"), "ignored");

    const discovered = discoverSessions(home);
    expect(discovered).toHaveLength(1);
    expect(discovered[0].harness).toBe("claude-code");

    const result = scan({ root: home, limit: 5 });
    expect(result.sessionsScanned).toBe(1);
    expect(result.harnesses["claude-code"]).toBe(1);
    const s = result.sessions[0];
    expect(s.title).toBe("Fix flaky login test");
    expect(s.messages).toBe(4);
    expect(s.toolCalls).toBe(2);
    expect(s.toolErrors).toBe(1);
    expect(s.inputTokens).toBe(4300);
    expect(s.outputTokens).toBe(250);
    expect(s.cacheReadTokens).toBe(24_500);
    expect(s.cacheWriteTokens).toBe(200);
    expect(s.peakContextTokens).toBe(9900);
    expect(s.durationMs).toBe(78_000);
    expect(s.topTools).toEqual([
      { tool: "Bash", count: 1 },
      { tool: "Edit", count: 1 },
    ]);
    expect(result.totals.toolCalls).toBe(2);
  });

  it("discovers Capy transcript exports under .harnesslog/imports/capy and summarizes them", () => {
    const home = fakeHome();
    const importDir = join(home, ".harnesslog", "imports", "capy");
    mkdirSync(importDir, { recursive: true });
    copyFileSync(join(root, "tests/fixtures/capy-transcript-mini.json"), join(importDir, "demo-1.json"));

    const result = scan({ root: home, limit: 5 });
    expect(result.harnesses["capy"]).toBe(1);
    expect(result.sessionsScanned).toBe(1);
    const s = result.sessions[0];
    expect(s.harness).toBe("capy");
    expect(s.title).toBe("Fix flaky login test with Capy");
    expect(s.messages).toBe(4);
    expect(s.toolCalls).toBe(2);
    expect(s.toolErrors).toBe(1);
    expect(s.inputTokens).toBe(1200);
    expect(s.outputTokens).toBe(250);
    expect(s.cacheReadTokens).toBe(8000);
    expect(s.cacheWriteTokens).toBe(200);
    expect(s.durationMs).toBe(78_000);
  });

  it("respects --limit and returns an empty result for an empty home", () => {
    const home = fakeHome();
    expect(scan({ root: home }).sessions).toEqual([]);

    const projectDir = join(home, ".claude", "projects", "p");
    mkdirSync(projectDir, { recursive: true });
    for (const name of ["a", "b", "c"]) copyFileSync(fixture, join(projectDir, `${name}.jsonl`));
    expect(scan({ root: home, limit: 2 }).sessionsScanned).toBe(2);
    expect(scan({ root: home, limit: 2 }).sessionsFound).toBe(3);
  });
});

describe("scan indexing", () => {
  function seededHome(): string {
    const home = fakeHome();
    const projectDir = join(home, ".claude", "projects", "E--repo");
    mkdirSync(projectDir, { recursive: true });
    copyFileSync(fixture, join(projectDir, "11111111-1111-7111-8111-111111111111.jsonl"));
    const importDir = join(home, ".harnesslog", "imports", "capy");
    mkdirSync(importDir, { recursive: true });
    copyFileSync(join(root, "tests/fixtures/capy-transcript-mini.json"), join(importDir, "demo-1.json"));
    return home;
  }

  it("indexes scanned sessions when dbPath is given", () => {
    const home = seededHome();
    const dbPath = join(home, "flight.db");

    const first = scan({ root: home, limit: 5, dbPath });
    expect(first.index).toEqual({ dbPath, indexed: 2, skipped: 0, failed: 0 });

    const store = openStore(dbPath);
    expect(store.listSessions()).toHaveLength(2);
    store.close();

    const second = scan({ root: home, limit: 5, dbPath });
    expect(second.index).toEqual({ dbPath, indexed: 0, skipped: 2, failed: 0 });

    const forced = scan({ root: home, limit: 5, dbPath, force: true });
    expect(forced.index).toEqual({ dbPath, indexed: 2, skipped: 0, failed: 0 });
  });

  it("prints the index line in the formatted summary", () => {
    const home = seededHome();
    const dbPath = join(home, "flight.db");
    const result = scan({ root: home, limit: 5, dbPath });
    expect(formatScan(result)).toContain("Index: 2 indexed, 0 unchanged, 0 failed");
  });

  it("does not index without dbPath", () => {
    const home = seededHome();
    expect(scan({ root: home, limit: 5 }).index).toBeUndefined();
  });
});
