import { randomUUID } from "node:crypto";

export const ATF_VERSION = "0.1" as const;

export function newId(): string {
  return randomUUID();
}

export function truncate(
  text: string,
  maxChars: number,
): { text: string; truncated?: boolean; original_bytes?: number } {
  const bytes = Buffer.byteLength(text, "utf8");
  if (text.length <= maxChars) return { text };
  return { text: text.slice(0, maxChars), truncated: true, original_bytes: bytes };
}

export function toIso(value: unknown, fallback: string): string {
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return fallback;
}
