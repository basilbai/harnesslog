#!/usr/bin/env node
import { spawn } from "node:child_process";
import { formatScan, scan } from "./scan.js";
import { startServer } from "./server.js";
import { defaultDbPath } from "./store.js";

const VERSION = "0.0.1";

const HELP = `harnesslog ${VERSION} — the flight recorder and regression CI for AI coding agents

Usage:
  harnesslog <command> [options]

Commands:
  scan      Discover and summarize local agent sessions (Claude Code, Codex, ...)
  ui        Open the local timeline UI
  share     Export a redacted, replayable trace (self-contained HTML)
  test      Turn sessions into regression tests and run them in a sandbox
  export    Export traces as JSONL or OTLP
  version   Print the version
  help      Show this help

Run "harnesslog <command> --help" for command options.
`;

const COMMAND_HELP: Record<string, string> = {
  scan: `Usage: harnesslog scan [options]

Discover local agent sessions and print a summary.

Options:
  --root <dir>    Home directory to scan (default: your home directory)
  --limit <n>     Maximum number of sessions to scan (default: 20)
  --db <path>     SQLite index path (default: ~/.harnesslog/flight.db)
  --no-index      Do not write to the SQLite index
  --force         Reindex sessions even when their source file is unchanged
  --json          Print machine-readable JSON instead of a table
  --help, -h      Show this help
`,
  ui: `Usage: harnesslog ui [options]

Start the local timeline UI server (127.0.0.1 only).

Options:
  --port <n>      Port to listen on (default: 4318)
  --db <path>     SQLite index path (default: ~/.harnesslog/flight.db)
  --no-open       Do not open the browser automatically
  --help, -h      Show this help
`,
  share: `Usage: harnesslog share <session> [options]

Export a redacted, replayable trace as a self-contained HTML file. (not implemented yet)
`,
  test: `Usage: harnesslog test [options]

Turn sessions into regression tests and run them in a sandbox. (not implemented yet)
`,
  export: `Usage: harnesslog export <session> [options]

Export traces as JSONL or OTLP. (not implemented yet)
`,
};

const NOT_IMPLEMENTED = new Set(["share", "test", "export"]);

function runScan(args: string[]): number {
  let root: string | undefined;
  let limit = 20;
  let json = false;
  let dbPath: string | null = defaultDbPath();
  let force = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") json = true;
    else if (arg === "--no-index") dbPath = null;
    else if (arg === "--force") force = true;
    else if (arg === "--db") dbPath = args[++i] ?? null;
    else if (arg.startsWith("--db=")) dbPath = arg.slice("--db=".length);
    else if (arg === "--root") root = args[++i];
    else if (arg.startsWith("--root=")) root = arg.slice("--root=".length);
    else if (arg === "--limit") {
      const n = Number(args[++i]);
      if (!Number.isInteger(n) || n < 1) {
        process.stderr.write("harnesslog scan: --limit expects a positive integer\n");
        return 2;
      }
      limit = n;
    } else if (arg.startsWith("--limit=")) {
      const n = Number(arg.slice("--limit=".length));
      if (!Number.isInteger(n) || n < 1) {
        process.stderr.write("harnesslog scan: --limit expects a positive integer\n");
        return 2;
      }
      limit = n;
    } else {
      process.stderr.write(`harnesslog scan: unknown option "${arg}"\n\n${COMMAND_HELP.scan}`);
      return 2;
    }
  }

  const result = scan({ root, limit, dbPath, force });
  if (json) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  else process.stdout.write(formatScan(result) + "\n");
  return 0;
}

function openBrowser(url: string): void {
  try {
    const command = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
    const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // opening a browser is best-effort
  }
}

async function runUi(args: string[]): Promise<number> {
  let port = 4318;
  let dbPath = defaultDbPath();
  let shouldOpen = true;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--no-open") shouldOpen = false;
    else if (arg === "--port") port = Number(args[++i]);
    else if (arg.startsWith("--port=")) port = Number(arg.slice("--port=".length));
    else if (arg === "--db") dbPath = args[++i] ?? dbPath;
    else if (arg.startsWith("--db=")) dbPath = arg.slice("--db=".length);
    else {
      process.stderr.write(`harnesslog ui: unknown option "${arg}"\n\n${COMMAND_HELP.ui}`);
      return 2;
    }
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write("harnesslog ui: --port expects an integer between 0 and 65535\n");
    return 2;
  }

  const running = await startServer({ dbPath, port });
  process.stdout.write(`HarnessLog UI: ${running.url}/\nIndex: ${running.dbPath}\n`);
  if (shouldOpen && port !== 0) openBrowser(running.url);

  const shutdown = () => {
    running.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(HELP);
    return 0;
  }
  if (command === "version" || command === "--version" || command === "-v") {
    process.stdout.write(`harnesslog ${VERSION}\n`);
    return 0;
  }
  if (rest.includes("--help") || rest.includes("-h")) {
    if (command in COMMAND_HELP) {
      process.stdout.write(COMMAND_HELP[command]);
      return 0;
    }
  }
  if (command === "scan") return runScan(rest);
  if (command === "ui") return runUi(rest);
  if (NOT_IMPLEMENTED.has(command)) {
    process.stderr.write(`harnesslog ${command}: not implemented yet\n`);
    return 1;
  }

  process.stderr.write(`harnesslog: unknown command "${command}"\n\n${HELP}`);
  return 1;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(`harnesslog: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
