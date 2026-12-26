import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { appendRecord, logPath, type LogRecord } from "../src/log";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "franco-log-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const record: LogRecord = {
  time: "2026-12-26T14:03:11.000Z", model: "m.gguf", prompt: "a1b2c3d4",
  franco: "satr\nsatr", edits: [], raw: "سطر\nسطر", shown: "سطر\nسطر", copied: "سطر\nسطر",
};

test("logPath follows an absolute XDG_DATA_HOME, otherwise ~/.local/share", () => {
  const fallback = join(homedir(), ".local", "share", "franco", "log.jsonl");
  expect(logPath({ XDG_DATA_HOME: "/data" })).toBe("/data/franco/log.jsonl");
  expect(logPath({})).toBe(fallback);
  expect(logPath({ XDG_DATA_HOME: "relative" })).toBe(fallback);
});

test("appends one line per record", () => {
  const path = join(dir, "franco", "log.jsonl");
  expect(appendRecord(record, path)).toBe(true);
  expect(appendRecord({ ...record, franco: "b" }, path)).toBe(true);
  const text = readFileSync(path, "utf8");
  expect(text.endsWith("\n")).toBe(true);
  expect(text.trimEnd().split("\n").map((l) => JSON.parse(l))).toEqual([record, { ...record, franco: "b" }]);
});

test("sets private modes, even on an existing folder and file", () => {
  const path = join(dir, "franco", "log.jsonl");
  appendRecord(record, path);
  chmodSync(join(dir, "franco"), 0o755);
  chmodSync(path, 0o644);
  appendRecord(record, path);
  expect(statSync(join(dir, "franco")).mode & 0o777).toBe(0o700);
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

test("a folder that can't be made returns false", () => {
  writeFileSync(join(dir, "file"), "");
  expect(appendRecord(record, join(dir, "file", "log.jsonl"))).toBe(false);
});
