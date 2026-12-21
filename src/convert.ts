import { llmConvert, readKey } from "./llm";

export type Backend = (text: string, signal?: AbortSignal) => Promise<string>;

export const backends: Record<string, Backend> = {
  llm: (text, signal) =>
    llmConvert(text, {
      apiKey: readKey(),
      url: process.env.FRANCO_SERVER_URL,
      signal,
    }),
};

export async function convert(
  text: string,
  opts: { backend?: string; signal?: AbortSignal } = {},
): Promise<string> {
  const name = opts.backend ?? "llm";
  const backend = backends[name];
  if (!backend) {
    throw new Error(`Unknown backend: ${name}`);
  }
  return backend(text, opts.signal);
}
