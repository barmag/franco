import { readFileSync } from "node:fs";
import { logPath, type LogRecord } from "./log";
import { francoFor, matchWords } from "./match";
import { wordChanges } from "./merge";
import type { Edit } from "./session";

const TOP_CHANGES = 20;

const allStrings = (o: any, keys: string[]) => keys.every((k) => typeof o?.[k] === "string");

function parseLine(line: string): LogRecord | undefined {
  try {
    const r = JSON.parse(line);
    const valid =
      allStrings(r, ["time", "model", "prompt", "franco", "raw", "shown", "copied"]) &&
      Array.isArray(r.edits) &&
      r.edits.every((e: unknown) => allStrings(e, ["franco", "before", "after"]));
    return valid ? r : undefined;
  } catch {
    return undefined;
  }
}

// Every turn you corrected, including the last one.
function turns(r: LogRecord): Edit[] {
  return r.shown === r.copied ? r.edits : [...r.edits, { franco: r.franco, before: r.shown, after: r.copied }];
}

// Each change in a turn, with the Franco it came from. The corrected Arabic is closest to what was typed,
// so the first answer is only used for words you removed.
function changesIn(t: Edit): { change: string; franco: string }[] {
  const inAfter = matchWords(t.franco, t.after);
  const inBefore = matchWords(t.franco, t.before);
  return wordChanges(t.before, t.after).map((c) => ({
    change: `${side(c.before)} → ${side(c.after)}`,
    franco: c.after
      ? francoFor(inAfter, c.afterAt, c.afterAt + c.after.length)
      : francoFor(inBefore, c.beforeAt, c.beforeAt + c.before.length),
  }));
}

const oneLine = (s: string) => s.replaceAll("\n", " ⏎ ").trim();
const side = (s: string) => oneLine(s) || "(nothing)";

export function report(log: string): string {
  const lines = log.split("\n").filter((l) => l.trim());
  const records = lines.map(parseLine).filter((r) => r !== undefined);
  const skipped = lines.length - records.length;
  const edited = records.filter((r) => turns(r).length > 0);
  const sections: string[] = [];

  if (records.length === 0) {
    sections.push("Nothing to review yet.");
  } else {
    const versions = new Map<string, { total: number; unedited: number }>();
    for (const r of records) {
      const key = `${r.model}, prompt ${r.prompt}`;
      const v = versions.get(key) ?? { total: 0, unedited: 0 };
      v.total++;
      if (turns(r).length === 0) v.unedited++;
      versions.set(key, v);
    }
    const shares = [...versions].map(
      ([key, v]) => `  ${key}: ${v.unedited} of ${v.total} (${Math.round((100 * v.unedited) / v.total)}%)`,
    );
    sections.push(["Copied unedited", ...shares].join("\n"));
  }

  if (edited.length > 0) {
    const counts = new Map<string, { messages: Set<LogRecord>; franco: Set<string> }>();
    for (const r of edited) {
      for (const { change, franco } of turns(r).flatMap(changesIn)) {
        const seen = counts.get(change) ?? { messages: new Set(), franco: new Set() };
        seen.messages.add(r);
        if (franco) seen.franco.add(oneLine(franco));
        counts.set(change, seen);
      }
    }
    const top = [...counts]
      .map(([change, seen]) => ({ change, count: seen.messages.size, franco: [...seen.franco].join(", ") || "-" }))
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_CHANGES);
    if (top.length > 0) {
      const width = Math.max(...top.map((c) => c.franco.length));
      const rows = top.map((c) => `  ${c.franco.padEnd(width)}   ${c.change}  ${c.count}`);
      sections.push(["Most changed words", ...rows].join("\n"));
    }

    const messages = edited.toReversed().map((r) =>
      [
        `  ${r.time.slice(0, 10)}  ${oneLine(r.franco)}`,
        ...turns(r).flatMap((t) => [`    before: ${oneLine(t.before)}`, `    after:  ${oneLine(t.after)}`]),
      ].join("\n"),
    );
    sections.push(["Edited messages", ...messages].join("\n"));
  }

  if (skipped > 0) {
    sections.push(`Skipped ${skipped} unreadable ${skipped === 1 ? "line" : "lines"}.`);
  }
  return sections.join("\n\n");
}

// Without these marks, a terminal that lays out Arabic right to left swaps the two sides of an arrow.
const forTerminal = (text: string) =>
  text.replaceAll(" → ", "\u200e → \u200e").replace(/ {2}(\d+)$/gm, "\u200e  $1");

if (import.meta.main) {
  let log = "";
  try {
    log = readFileSync(logPath(), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  console.log(forTerminal(report(log)));
}
