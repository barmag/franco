import { readFileSync } from "node:fs";
import { logPath, type LogRecord } from "./log";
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
    const counts = new Map<string, number>();
    for (const r of edited) {
      const changes = turns(r).flatMap((t) => wordChanges(t.before, t.after));
      for (const c of new Set(changes.map((c) => `${side(c.before)} → ${side(c.after)}`))) {
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    }
    const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, TOP_CHANGES);
    if (top.length > 0) {
      sections.push(["Most changed words", ...top.map(([c, n]) => `  ${c}  ${n}`)].join("\n"));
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
