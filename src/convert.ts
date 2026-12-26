import { EXAMPLES, llmConvert, MAX_INPUT_CHARS, readKey } from "./llm";

export type Backend = (
  text: string,
  signal?: AbortSignal,
  example?: [string, string],
  onModel?: (name: string) => void,
) => Promise<string>;

export const backends: Record<string, Backend> = {
  llm: (text, signal, example, onModel) => {
    const examples =
      example && example[0].length + text.length <= MAX_INPUT_CHARS
        ? [...EXAMPLES, example]
        : undefined;
    return llmConvert(text, {
      apiKey: readKey(),
      url: process.env.FRANCO_SERVER_URL,
      examples,
      signal,
      onModel,
    });
  },
};

export async function convert(
  text: string,
  opts: {
    backend?: string;
    signal?: AbortSignal;
    example?: [string, string];
    onModel?: (name: string) => void;
  } = {},
): Promise<string> {
  const name = opts.backend ?? "llm";
  const backend = backends[name];
  if (!backend) {
    throw new Error(`Unknown backend: ${name}`);
  }
  return backend(text, opts.signal, opts.example, opts.onModel);
}
