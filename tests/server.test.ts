import { describe, it, expect, afterEach } from "vitest";
import { request } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, type RunningServer } from "../src/server.js";
import { openStore } from "../src/store.js";
import { parseClaudeCodeSession } from "../src/adapters/claude-code.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const claudeEvents = parseClaudeCodeSession(
  readFileSync(join(root, "tests/fixtures/claude-code-mini.jsonl"), "utf8"),
  "claude.jsonl",
);
const claudeTrace = claudeEvents[0].trace_id;
const SECRET = "TOP_SECRET_VALUE_DO_NOT_SERVE";

const tempDirs: string[] = [];
let running: RunningServer | undefined;

function makeWorkspace(): { tmp: string; dbPath: string; uiDir: string } {
  const tmp = mkdtempSync(join(tmpdir(), "hlog-server-"));
  tempDirs.push(tmp);
  const uiDir = join(tmp, "ui");
  mkdirSync(join(uiDir, "assets"), { recursive: true });
  writeFileSync(join(uiDir, "index.html"), '<!doctype html><html><head><title>HarnessLog Test</title></head><body><div id="root"></div></body></html>');
  writeFileSync(join(uiDir, "assets", "app.js"), "console.log(1);\n");
  writeFileSync(join(tmp, "secret.txt"), SECRET);

  const dbPath = join(tmp, "flight.db");
  const store = openStore(dbPath);
  store.indexSession(claudeEvents, { path: "claude.jsonl", size: 100, mtimeMs: 1000 });
  store.close();
  return { tmp, dbPath, uiDir };
}

async function start(tmp: string, dbPath: string, uiDir?: string): Promise<RunningServer> {
  running = await startServer({ dbPath, port: 0, uiDir: uiDir ?? join(tmp, "ui") });
  return running;
}

afterEach(async () => {
  if (running) {
    await running.close();
    running = undefined;
  }
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("hlog ui server", () => {
  it("serves sessions, events, search and stats", async () => {
    const { tmp, dbPath } = makeWorkspace();
    const server = await start(tmp, dbPath);
    expect(server.port).toBeGreaterThan(0);
    expect(server.url).toBe(`http://127.0.0.1:${server.port}`);

    const health = await fetch(`${server.url}/api/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    const sessionsRes = await fetch(`${server.url}/api/sessions`);
    expect(sessionsRes.status).toBe(200);
    const sessionsBody = (await sessionsRes.json()) as any;
    expect(sessionsBody.sessions).toHaveLength(1);
    expect(sessionsBody.sessions[0].title).toBe("Fix flaky login test");
    expect(sessionsBody.sessions[0].traceId).toBe(claudeTrace);

    const page1 = await fetch(`${server.url}/api/sessions/${claudeTrace}/events?limit=2`);
    expect(page1.status).toBe(200);
    const page1Body = (await page1.json()) as any;
    expect(page1Body.total).toBe(claudeEvents.length);
    expect(page1Body.limit).toBe(2);
    expect(page1Body.offset).toBe(0);
    expect(page1Body.events.map((e: any) => e.seq)).toEqual([0, 1]);

    const page2 = await fetch(`${server.url}/api/sessions/${claudeTrace}/events?limit=2&offset=2`);
    const page2Body = (await page2.json()) as any;
    expect(page2Body.events.map((e: any) => e.seq)).toEqual([2, 3]);

    const search = await fetch(`${server.url}/api/search?q=flaky`);
    expect(search.status).toBe(200);
    const searchBody = (await search.json()) as any;
    expect(searchBody.query).toBe("flaky");
    expect(searchBody.hits.length).toBeGreaterThan(0);
    expect(searchBody.hits[0].traceId).toBe(claudeTrace);
    expect(searchBody.hits[0].sessionTitle).toBe("Fix flaky login test");

    const emptySearch = await fetch(`${server.url}/api/search?q=`);
    expect(emptySearch.status).toBe(200);
    expect(((await emptySearch.json()) as any).hits).toEqual([]);

    const stats = await fetch(`${server.url}/api/stats`);
    const statsBody = (await stats.json()) as any;
    expect(statsBody.stats.sessions).toBe(1);
    expect(statsBody.stats.events).toBe(claudeEvents.length);
  });

  it("validates requests", async () => {
    const { tmp, dbPath } = makeWorkspace();
    const server = await start(tmp, dbPath);

    expect((await fetch(`${server.url}/api/sessions/does-not-exist/events`)).status).toBe(404);
    expect((await fetch(`${server.url}/api/sessions/${claudeTrace}/events?limit=abc`)).status).toBe(400);
    expect((await fetch(`${server.url}/api/sessions/${claudeTrace}/events?offset=-1`)).status).toBe(400);
    expect((await fetch(`${server.url}/api/sessions/${claudeTrace}/events?limit=99999`)).status).toBe(200);
    expect((await fetch(`${server.url}/api/search?q=flaky&limit=nope`)).status).toBe(400);

    const post = await fetch(`${server.url}/api/sessions`, { method: "POST" });
    expect(post.status).toBe(405);

    const unknown = await fetch(`${server.url}/api/nope`);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get("content-type")).toContain("application/json");
  });

  it("serves the SPA and static assets", async () => {
    const { tmp, dbPath } = makeWorkspace();
    const server = await start(tmp, dbPath);

    const index = await fetch(`${server.url}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get("content-type")).toContain("text/html");
    expect(await index.text()).toContain("HarnessLog Test");

    const asset = await fetch(`${server.url}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toContain("javascript");
    expect(await asset.text()).toContain("console.log(1)");

    const fallback = await fetch(`${server.url}/sessions/abc`);
    expect(fallback.status).toBe(200);
    expect(await fallback.text()).toContain("HarnessLog Test");

    const missing = await fetch(`${server.url}/assets/missing.js`);
    expect(missing.status).toBe(404);
  });

  it("blocks path traversal", async () => {
    const { tmp, dbPath } = makeWorkspace();
    const server = await start(tmp, dbPath);

    for (const path of ["/..%2Fsecret.txt", "/assets/..%2F..%2Fsecret.txt", "/..%5Csecret.txt", "/%2e%2e%2fsecret.txt"]) {
      const res = await fetch(`${server.url}${path}`);
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).not.toContain(SECRET);
    }
    expect((await fetch(`${server.url}/api/health`)).status).toBe(200);
  });

  it("rejects requests with a foreign Host header", async () => {
    const { tmp, dbPath } = makeWorkspace();
    const server = await start(tmp, dbPath);

    const rawGet = (hostHeader: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(
          { hostname: "127.0.0.1", port: server.port, path: "/api/sessions", method: "GET", headers: { Host: hostHeader } },
          (res) => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
          },
        );
        req.on("error", reject);
        req.end();
      });

    const evil = await rawGet("evil.example:4318");
    expect(evil.status).toBe(403);
    expect(evil.body).not.toContain("Fix flaky login test");

    expect((await rawGet(`127.0.0.1:${server.port}`)).status).toBe(200);
    expect((await rawGet(`localhost:${server.port}`)).status).toBe(200);
  });

  it("returns 503 when the UI bundle is missing", async () => {
    const { tmp, dbPath } = makeWorkspace();
    const server = await start(tmp, dbPath, join(tmp, "missing-ui"));

    const res = await fetch(`${server.url}/`);
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("npm run build");
    expect((await fetch(`${server.url}/api/sessions`)).status).toBe(200);
  });
});
