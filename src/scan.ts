import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename } from "node:path";
import { discoverSessions, detectedUnsupportedStores } from "./discover.js";
import { parseClaudeCodeSession } from "./adapters/claude-code.js";
import { parseCapyTranscript } from "./adapters/capy.js";
import type {
  AtfEvent,
  HeaderEvent,
  MessageEvent,
  ToolCallEvent,
  ToolResultEvent,
  UsageEvent,
} from "./types.js";

export interface SessionSummary {
  path: string;
  harness: string;
  title: string;
  cwd?: string;
  gitBranch?: string;
  model?: string;
  startedAt?: string;
  durationMs?: number;
  messages: number;
  toolCalls: number;
  toolErrors: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  peakContextTokens: number;
  topTools: Array<{ tool: string; count: number }>;
}

export interface ScanResult {
  root: string;
  scannedAt: string;
  sessionsFound: number;
  sessionsScanned: number;
  harnesses: Record<string, number>;
  unsupportedStoresDetected: string[];
  totals: {
    messages: number;
    toolCalls: number;
    toolErrors: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  topTools: Array<{ tool: string; count: number }>;
  sessions: SessionSummary[];
}

export function summarize(path: string, events: AtfEvent[]): SessionSummary {
  const header = events[0] as HeaderEvent;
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
      const u = event as UsageEvent;
      inputTokens += u.input_tokens ?? 0;
      outputTokens += u.output_tokens ?? 0;
      cacheReadTokens += u.cache_read_tokens ?? 0;
      cacheWriteTokens += u.cache_write_tokens ?? 0;
      peakContextTokens = Math.max(peakContextTokens, u.context_tokens ?? 0);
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

  return {
    path,
    harness: header.harness?.name ?? "unknown",
    title: header.title ?? basename(path, ".jsonl"),
    ...(header.env?.cwd ? { cwd: header.env.cwd } : {}),
    ...(header.env?.git?.branch ? { gitBranch: header.env.git.branch } : {}),
    ...(header.model?.model ? { model: header.model.model } : {}),
    ...(header.ts ? { startedAt: header.ts } : {}),
    ...(firstTs !== undefined && lastTs !== undefined ? { durationMs: Math.max(0, lastTs - firstTs) } : {}),
    messages,
    toolCalls,
    toolErrors,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    peakContextTokens,
    topTools,
  };
}

export function scan(options: { root?: string; limit?: number } = {}): ScanResult {
  const root = options.root ?? homedir();
  const limit = options.limit ?? 20;
  const discovered = discoverSessions(root);
  const harnesses: Record<string, number> = {};
  for (const d of discovered) harnesses[d.harness] = (harnesses[d.harness] ?? 0) + 1;

  const sessions: SessionSummary[] = [];
  for (const d of discovered) {
    if (sessions.length >= limit) break;
    if (d.harness !== "claude-code" && d.harness !== "capy") continue;
    let raw: string;
    try {
      raw = readFileSync(d.path, "utf8");
    } catch {
      continue;
    }
    let events: AtfEvent[];
    try {
      events = d.harness === "capy" ? parseCapyTranscript(raw, d.path) : parseClaudeCodeSession(raw, d.path);
    } catch {
      continue;
    }
    if (events.length <= 1) continue;
    sessions.push(summarize(d.path, events));
  }

  const totals = {
    messages: 0,
    toolCalls: 0,
    toolErrors: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const toolTotals = new Map<string, number>();
  for (const s of sessions) {
    totals.messages += s.messages;
    totals.toolCalls += s.toolCalls;
    totals.toolErrors += s.toolErrors;
    totals.inputTokens += s.inputTokens;
    totals.outputTokens += s.outputTokens;
    totals.cacheReadTokens += s.cacheReadTokens;
    totals.cacheWriteTokens += s.cacheWriteTokens;
    for (const t of s.topTools) toolTotals.set(t.tool, (toolTotals.get(t.tool) ?? 0) + t.count);
  }
  const topTools = [...toolTotals.entries()]
    .map(([tool, count]) => ({ tool, count }))
    .sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool))
    .slice(0, 8);

  return {
    root,
    scannedAt: new Date().toISOString(),
    sessionsFound: discovered.length,
    sessionsScanned: sessions.length,
    harnesses,
    unsupportedStoresDetected: detectedUnsupportedStores(root),
    totals,
    topTools,
    sessions,
  };
}

function pad(text: string, width: number): string {
  if (text.length >= width) return text.slice(0, width);
  return text + " ".repeat(width - text.length);
}

function padLeft(text: string, width: number): string {
  if (text.length >= width) return text.slice(0, width);
  return " ".repeat(width - text.length) + text;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined) return "-";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m${String(seconds % 60).padStart(2, "0")}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h${String(minutes % 60).padStart(2, "0")}m`;
}

function formatDate(iso: string | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatScan(result: ScanResult): string {
  const lines: string[] = [];
  const harnessSummary = Object.entries(result.harnesses)
    .map(([name, count]) => `${name}: ${count}`)
    .join(", ");
  lines.push(`HarnessLog scan — ${result.sessionsScanned} of ${result.sessionsFound} sessions scanned`);
  if (harnessSummary) lines.push(`Session stores: ${harnessSummary}`);
  if (result.unsupportedStoresDetected.length > 0) {
    lines.push(`Detected (adapter pending): ${result.unsupportedStoresDetected.join(", ")}`);
  }
  lines.push("");

  if (result.sessions.length === 0) {
    lines.push("No supported sessions found under this root.");
    return lines.join("\n");
  }

  const columns = [
    { header: "#", width: 3 },
    { header: "started", width: 16 },
    { header: "harness", width: 11 },
    { header: "title", width: 34 },
    { header: "msgs", width: 5 },
    { header: "tools", width: 5 },
    { header: "err", width: 3 },
    { header: "in", width: 7 },
    { header: "out", width: 6 },
    { header: "cache", width: 7 },
    { header: "dur", width: 6 },
  ];
  lines.push(columns.map((c) => pad(c.header, c.width)).join(" ").trimEnd());
  lines.push(columns.map((c) => "-".repeat(c.width)).join(" "));

  result.sessions.forEach((s, i) => {
    const row = [
      padLeft(String(i + 1), 3),
      pad(formatDate(s.startedAt), 16),
      pad(s.harness, 11),
      pad(s.title.replace(/\s+/g, " "), 34),
      padLeft(String(s.messages), 5),
      padLeft(String(s.toolCalls), 5),
      padLeft(String(s.toolErrors), 3),
      padLeft(formatTokens(s.inputTokens), 7),
      padLeft(formatTokens(s.outputTokens), 6),
      padLeft(formatTokens(s.cacheReadTokens), 7),
      padLeft(formatDuration(s.durationMs), 6),
    ];
    lines.push(row.join(" ").trimEnd());
  });

  lines.push("");
  const t = result.totals;
  lines.push(
    `Totals: ${result.sessionsScanned} sessions, ${t.messages} messages, ${t.toolCalls} tool calls (${t.toolErrors} errors), ` +
      `tokens in ${formatTokens(t.inputTokens)} / out ${formatTokens(t.outputTokens)} / cache read ${formatTokens(t.cacheReadTokens)} / cache write ${formatTokens(t.cacheWriteTokens)}`,
  );
  if (result.topTools.length > 0) {
    lines.push(`Top tools: ${result.topTools.map((x) => `${x.tool} ×${x.count}`).join(", ")}`);
  }
  return lines.join("\n");
}
