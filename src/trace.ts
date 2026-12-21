import { appendFileSync } from "node:fs";

const traceFile = process.env.FRANCO_TRACE;
const t0 = Number(process.env.FRANCO_T0 ?? Date.now());

export function trace(event: string, data: Record<string, unknown> = {}): void {
  if (!traceFile) return;
  try {
    appendFileSync(traceFile, JSON.stringify({ event, ms: Date.now() - t0, ...data }) + "\n");
  } catch {
    // Ignore trace write failures.
  }
}
