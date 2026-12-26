import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { ConvertError } from "./errors";

export const SYSTEM_PROMPT = `You convert Egyptian Arabizi (Franco) into Arabic script, as an Egyptian would type it in a chat.
Rules:
- Write Egyptian dialect exactly as said. Never change it to formal Arabic, never translate, never answer the message.
- Keep real English words, names of products and full English phrases in Latin letters. Text already in Arabic script stays as is.
- Keep the punctuation, numbers and word order.
- Output only the converted text.`;

export const EXAMPLES: [string, string][] = [
  ["2a3deen fel balcona, te7eb teegy?", "قاعدين في البلكونة، تحب تيجي؟"],
  ["ab3atlak el file 3ala Slack kaman shwaya", "ابعتلك ال file على Slack كمان شوية"],
  ["See you there, matet2a5arsh", "See you there, ماتتأخرش"],
];

// Marks which prompt a logged answer came from.
export const PROMPT_HASH = createHash("sha256")
  .update(JSON.stringify([SYSTEM_PROMPT, EXAMPLES]))
  .digest("hex")
  .slice(0, 8);

export const MAX_INPUT_CHARS = 5000;

const DEFAULT_URL = "http://127.0.0.1:18095";
const DEFAULT_KEY_PATH = join(homedir(), ".config", "franco", "server.key");

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export interface LlmOptions {
  url?: string;
  apiKey?: string;
  examples?: [string, string][];
  maxTokens?: number;
  templateKwargs?: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
  onModel?: (name: string) => void;
}

export function maxTokensFor(text: string): number {
  return Math.max(64, text.length);
}

export function buildMessages(text: string, examples: [string, string][] = EXAMPLES): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: "system", content: SYSTEM_PROMPT }];
  for (const [user, assistant] of examples) {
    messages.push({ role: "user", content: user }, { role: "assistant", content: assistant });
  }
  messages.push({ role: "user", content: text });
  return messages;
}

export function readKey(path: string = DEFAULT_KEY_PATH): string | undefined {
  try {
    const trimmed = readFileSync(path, "utf8").trim();
    return trimmed || undefined;
  } catch {
    return undefined;
  }
}

export async function llmConvert(text: string, opts: LlmOptions = {}): Promise<string> {
  if (text.length > MAX_INPUT_CHARS) {
    throw new ConvertError("too-long", "Too long to convert");
  }

  const baseUrl = (opts.url ?? DEFAULT_URL).replace(/\/+$/, "");
  const timeoutMs = opts.timeoutMs ?? 10_000 + 20 * text.length;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const abortFromCaller = () => controller.abort(opts.signal?.reason);
  if (opts.signal) {
    if (opts.signal.aborted) {
      clearTimeout(timer);
      throw opts.signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    }
    opts.signal.addEventListener("abort", abortFromCaller, { once: true });
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.apiKey) {
    headers.Authorization = `Bearer ${opts.apiKey}`;
  }

  let raw: string;
  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: buildMessages(text, opts.examples),
        temperature: 0,
        max_tokens: opts.maxTokens ?? maxTokensFor(text),
        chat_template_kwargs: opts.templateKwargs ?? { enable_thinking: false },
      }),
      signal: controller.signal,
    });
    if (res.status === 503) {
      throw new ConvertError("loading", "Loading the model…");
    }
    if (res.status > 299) {
      const body = await res.text();
      throw new ConvertError("failed", body || `HTTP ${res.status}`);
    }
    raw = await res.text();
  } catch (err) {
    if (err instanceof ConvertError) {
      throw err;
    }
    if (opts.signal?.aborted) {
      throw opts.signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    }
    if (timedOut) {
      throw new ConvertError("timeout", "The model didn't answer in time");
    }
    throw new ConvertError("not-running", err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", abortFromCaller);
  }

  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConvertError("failed", "Unreadable reply from model");
  }

  const choice = data?.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new ConvertError("cut-off", "Too long to convert");
  }
  const content = String(choice?.message?.content ?? "").trim();
  if (!content) {
    throw new ConvertError("failed", "Empty reply from model");
  }
  if (typeof data.model === "string" && data.model) {
    opts.onModel?.(basename(data.model));
  }
  return content;
}
