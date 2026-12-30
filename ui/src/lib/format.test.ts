import { describe, it, expect } from "vitest";
import { formatDuration, formatTokens, formatDate, toolInputSummary } from "./format";

describe("formatTokens", () => {
  it("formats raw, thousands and millions", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1200)).toBe("1.2k");
    expect(formatTokens(4300)).toBe("4.3k");
    expect(formatTokens(1_200_000)).toBe("1.2M");
  });
});

describe("formatDuration", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatDuration(undefined)).toBe("-");
    expect(formatDuration(4300)).toBe("4s");
    expect(formatDuration(78_000)).toBe("1m18s");
    expect(formatDuration(3_661_000)).toBe("1h01m");
  });
});

describe("formatDate", () => {
  it("formats ISO timestamps as local YYYY-MM-DD HH:mm", () => {
    expect(formatDate("2026-12-30T05:58:52.000Z")).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(formatDate(undefined)).toBe("-");
    expect(formatDate("not-a-date")).toBe("-");
  });
});

describe("toolInputSummary", () => {
  it("prefers the most meaningful field of a tool input", () => {
    expect(toolInputSummary("Bash", { command: "pnpm test", description: "Run tests" })).toBe("pnpm test");
    expect(toolInputSummary("Edit", { file_path: "src/a.ts", old_string: "x" })).toBe("src/a.ts");
    expect(toolInputSummary("Read", { file_path: "src/a.ts" })).toBe("src/a.ts");
    expect(toolInputSummary("Write", { path: "docs/x.md", content: "hi" })).toBe("docs/x.md");
    expect(toolInputSummary("Grep", { pattern: "foo", path: "src" })).toBe("foo");
    expect(toolInputSummary("WebFetch", { url: "https://example.com" })).toBe("https://example.com");
    expect(toolInputSummary("mcp__x__y", { a: 1 })).toBe('{"a":1}');
    expect(toolInputSummary("Bash", null)).toBe("");
  });
});
