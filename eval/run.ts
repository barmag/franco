import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ConvertError } from "../src/errors";
import { buildMessages, EXAMPLES, llmConvert, maxTokensFor } from "../src/llm";
import { scoreAnswer } from "./score";

const [evalDir, port, tag, kwJson, setFile = "set.json"] = process.argv.slice(2);
if (!evalDir || !port || !tag || !kwJson) {
  console.error("usage: bun eval/run.ts <evalDir> <port> <tag> <kwJson> [setFile]");
  process.exit(1);
}

const kw = JSON.parse(kwJson) as Record<string, any>;
const isObj = kw !== null && typeof kw === "object" && !Array.isArray(kw);
const ns: number = isObj && "shots" in kw ? kw.shots : 3;
if (isObj) {
  delete kw.shots;
}

const extraShots = JSON.parse(readFileSync(join(evalDir, "shots.json"), "utf8")) as [string, string][];
const shotList: [string, string][] = ns ? [...extraShots, ...EXAMPLES].slice(-ns) : [];
const url = `http://127.0.0.1:${port}`;

async function postJson(path: string, body: unknown): Promise<any> {
  const res = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function ask(text: string): Promise<{ answer: string; dt: number; errorKind?: string }> {
  const t0 = performance.now();
  try {
    if (isObj && "prefill" in kw) {
      const messages = buildMessages(text, shotList);
      const tpl = await postJson("/apply-template", {
        messages,
        chat_template_kwargs: kw.kwargs ?? {},
      });
      let prompt: string = tpl.prompt;
      if (kw.strip && prompt.endsWith(kw.strip)) {
        prompt = prompt.slice(0, -kw.strip.length);
      }
      const res = await postJson("/completion", {
        prompt: prompt + kw.prefill,
        temperature: 0,
        n_predict: 200,
        stop: kw.stop,
      });
      return { answer: String(res.content ?? "").trim(), dt: (performance.now() - t0) / 1000 };
    }
    const answer = await llmConvert(text, {
      url,
      examples: shotList,
      maxTokens: Math.max(400, maxTokensFor(text)),
      templateKwargs: kw,
      timeoutMs: 180_000,
    });
    return { answer, dt: (performance.now() - t0) / 1000 };
  } catch (err) {
    const dt = (performance.now() - t0) / 1000;
    if (err instanceof ConvertError && err.kind !== "not-running" && err.kind !== "loading") {
      return { answer: "", dt, errorKind: err.kind };
    }
    throw err;
  }
}

await ask("ahlan");

const countNewlines = (s: string) => (s.match(/\n/g) ?? []).length;

const items = JSON.parse(readFileSync(join(evalDir, setFile), "utf8")) as [string, string][];
let totalErrors = 0;
let totalWords = 0;
let exact = 0;
let multiLineTotal = 0;
let multiLineKept = 0;
const times: number[] = [];
const out: [string, string, number, number][] = [];

for (const [q, ref] of items) {
  const { answer, dt, errorKind } = await ask(q);
  const { errors, words } = scoreAnswer(answer, ref);
  totalErrors += errors;
  totalWords += words;
  if (errors === 0) {
    exact++;
  }
  const qLines = countNewlines(q);
  if (qLines > 0) {
    multiLineTotal++;
    if (countNewlines(answer) === qLines) {
      multiLineKept++;
    }
  }
  times.push(dt);
  out.push([q, answer, errors, Math.round(dt * 100) / 100]);
  const status = errors === 0 ? "OK " : `x${errors} `;
  const shown = errorKind ? `ERROR ${errorKind}` : answer;
  console.log(`${status} ${dt.toFixed(1).padStart(4)}s | ${q}\n        ${shown}`);
}

times.sort((a, b) => a - b);
const pct = (100 * (1 - totalErrors / totalWords)).toFixed(1);
const median = times[Math.floor(times.length / 2)].toFixed(2);
const max = times[times.length - 1].toFixed(2);
console.log(
  `== ${tag}: sentences exact ${exact}/${out.length}, words right ${pct}% (${totalWords - totalErrors}/${totalWords}), median ${median}s max ${max}s`,
);
if (multiLineTotal > 0) {
  console.log(`line breaks kept ${multiLineKept}/${multiLineTotal}`);
}

writeFileSync(join(evalDir, `out-${tag}-${out.length}.json`), JSON.stringify(out));
