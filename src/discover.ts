import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type HarnessName = "claude-code" | "codex" | "capy";

export interface DiscoveredSession {
  harness: HarnessName;
  path: string;
  size: number;
  mtimeMs: number;
}

function walkFiles(dir: string, extension: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extension, out);
    else if (entry.isFile() && entry.name.endsWith(extension)) out.push(full);
  }
}

export function discoverSessions(root: string = homedir()): DiscoveredSession[] {
  const found: DiscoveredSession[] = [];

  const stores: Array<{ harness: HarnessName; dir: string; extension: string }> = [
    { harness: "claude-code", dir: join(root, ".claude", "projects"), extension: ".jsonl" },
    { harness: "codex", dir: join(root, ".codex", "sessions"), extension: ".jsonl" },
    { harness: "capy", dir: join(root, ".capy", "exports"), extension: ".json" },
    { harness: "capy", dir: join(root, ".harnesslog", "imports", "capy"), extension: ".json" },
  ];

  for (const store of stores) {
    const files: string[] = [];
    walkFiles(store.dir, store.extension, files);
    for (const file of files) {
      try {
        const st = statSync(file);
        found.push({ harness: store.harness, path: file, size: st.size, mtimeMs: st.mtimeMs });
      } catch {
        // file disappeared or is unreadable
      }
    }
  }

  return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function detectedUnsupportedStores(root: string = homedir()): string[] {
  const stores = [
    { name: "opencode", path: join(root, ".local", "share", "opencode", "opencode.db") },
    { name: "gemini-cli", path: join(root, ".gemini") },
  ];
  return stores.filter((s) => existsSync(s.path)).map((s) => s.name);
}
