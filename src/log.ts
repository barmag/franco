import { appendFileSync, chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { MessageRecord } from "./session";

export type LogRecord = { time: string; model: string; prompt: string } & MessageRecord;

export function logPath(env: Record<string, string | undefined> = process.env): string {
  const data = env.XDG_DATA_HOME;
  const base = data && isAbsolute(data) ? data : join(homedir(), ".local", "share");
  return join(base, "franco", "log.jsonl");
}

// Synchronous, because the app closes right after a copy. A failure must never get in the way of one.
export function appendRecord(record: LogRecord, path: string = logPath()): boolean {
  try {
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    appendFileSync(path, "", { mode: 0o600 });
    chmodSync(path, 0o600);
    appendFileSync(path, JSON.stringify(record) + "\n");
    return true;
  } catch {
    return false;
  }
}
