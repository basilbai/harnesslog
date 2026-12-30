import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.js";

export interface ServerOptions {
  dbPath: string;
  port?: number;
  host?: string;
  uiDir?: string;
}

export interface RunningServer {
  url: string;
  port: number;
  dbPath: string;
  uiDir: string;
  close(): Promise<void>;
}

const DEFAULT_PORT = 4318;
const MAX_EVENT_LIMIT = 2000;
const MAX_SEARCH_LIMIT = 200;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export function resolveUiDir(): string {
  return fileURLToPath(new URL("../ui/dist/", import.meta.url));
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  res.end(payload);
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

function streamFile(req: IncomingMessage, res: ServerResponse, filePath: string, cacheControl: string): void {
  const stats = statSync(filePath);
  res.writeHead(200, {
    "content-type": MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream",
    "content-length": stats.size,
    "cache-control": cacheControl,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

function isAllowedHost(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.trim().toLowerCase();
  return (
    host === `127.0.0.1:${port}` ||
    host === `localhost:${port}` ||
    host === `[::1]:${port}` ||
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "[::1]"
  );
}

function parseIntegerParam(raw: string | null, min: number, max: number): number | "invalid" | null {
  if (raw === null || raw === "") return null;
  if (!/^-?\d+$/.test(raw)) return "invalid";
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) return "invalid";
  return Math.min(max, value);
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const host = options.host ?? "127.0.0.1";
  const uiDir = resolve(options.uiDir ?? resolveUiDir());
  const store = openStore(options.dbPath);

  const handleApi = (req: IncomingMessage, res: ServerResponse, url: URL, segments: string[]): void => {
    if (segments.length === 2 && segments[1] === "health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (segments.length === 2 && segments[1] === "sessions") {
      sendJson(res, 200, { sessions: store.listSessions() });
      return;
    }
    if (segments.length === 4 && segments[1] === "sessions" && segments[3] === "events") {
      const traceId = segments[2];
      if (!store.getSession(traceId)) {
        sendJson(res, 404, { error: "session not found" });
        return;
      }
      const limitParam = parseIntegerParam(url.searchParams.get("limit"), 1, MAX_EVENT_LIMIT);
      const offsetParam = parseIntegerParam(url.searchParams.get("offset"), 0, Number.MAX_SAFE_INTEGER);
      if (limitParam === "invalid" || offsetParam === "invalid") {
        sendJson(res, 400, { error: "limit must be an integer 1..2000 and offset an integer >= 0" });
        return;
      }
      const page = store.getEvents(traceId, {
        limit: limitParam ?? undefined,
        offset: offsetParam ?? undefined,
      });
      sendJson(res, 200, { traceId, ...page });
      return;
    }
    if (segments.length === 2 && segments[1] === "search") {
      const query = url.searchParams.get("q") ?? "";
      const limitParam = parseIntegerParam(url.searchParams.get("limit"), 1, MAX_SEARCH_LIMIT);
      if (limitParam === "invalid") {
        sendJson(res, 400, { error: "limit must be an integer 1..200" });
        return;
      }
      sendJson(res, 200, { query, hits: store.search(query, { limit: limitParam ?? undefined }) });
      return;
    }
    if (segments.length === 2 && segments[1] === "stats") {
      sendJson(res, 200, { stats: store.stats() });
      return;
    }
    sendJson(res, 404, { error: "not found" });
  };

  const handleStatic = (req: IncomingMessage, res: ServerResponse, pathname: string): void => {
    const indexFile = join(uiDir, "index.html");
    if (!existsSync(indexFile)) {
      sendText(res, 503, "HarnessLog UI bundle not found. Run `npm run build` first.\n");
      return;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      sendText(res, 400, "bad request\n");
      return;
    }
    const relative = decoded.replace(/^\/+/, "");
    const candidate = resolve(uiDir, relative);
    const inside = candidate === uiDir || candidate.startsWith(uiDir + sep);
    if (!inside) {
      sendText(res, 404, "not found\n");
      return;
    }
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      const isHtml = candidate.endsWith(".html");
      streamFile(req, res, candidate, isHtml ? "no-cache" : "public, max-age=3600");
      return;
    }
    if (!extname(relative)) {
      streamFile(req, res, indexFile, "no-cache");
      return;
    }
    sendText(res, 404, "not found\n");
  };

  let boundPort: number | undefined;

  const server = createServer((req, res) => {
    try {
      res.setHeader("x-content-type-options", "nosniff");
      if (boundPort !== undefined && !isAllowedHost(req.headers.host, boundPort)) {
        sendJson(res, 403, { error: "forbidden host" });
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.setHeader("allow", "GET, HEAD");
        sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? host}`);
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        let segments: string[];
        try {
          segments = url.pathname
            .split("/")
            .filter(Boolean)
            .map((segment) => decodeURIComponent(segment));
        } catch {
          sendJson(res, 400, { error: "bad request" });
          return;
        }
        handleApi(req, res, url, segments);
        return;
      }
      handleStatic(req, res, url.pathname);
    } catch (error) {
      if (!res.headersSent) sendJson(res, 500, { error: error instanceof Error ? error.message : "internal error" });
      else res.end();
    }
  });

  await new Promise<void>((resolveListen, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(options.port ?? DEFAULT_PORT, host, () => {
      server.off("error", onError);
      resolveListen();
    });
  });

  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : (options.port ?? DEFAULT_PORT);
  boundPort = port;
  let closed = false;

  return {
    url: `http://${host}:${port}`,
    port,
    dbPath: options.dbPath,
    uiDir,
    close() {
      if (closed) return Promise.resolve();
      closed = true;
      return new Promise<void>((resolveClose) => {
        server.close(() => {
          store.close();
          resolveClose();
        });
        server.closeAllConnections();
      });
    },
  };
}
