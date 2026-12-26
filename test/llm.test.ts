import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConvertError, type ErrorKind } from "../src/errors";
import { buildMessages, EXAMPLES, llmConvert, maxTokensFor, PROMPT_HASH, readKey, SYSTEM_PROMPT } from "../src/llm";

function withServer(
  handler: (req: Request, server: ReturnType<typeof Bun.serve>) => Response | Promise<Response>,
  fn: (url: string, server: ReturnType<typeof Bun.serve>) => Promise<void>,
) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req, srv) {
      return handler(req, srv);
    },
  });
  return fn(`http://127.0.0.1:${server.port}`, server).finally(() => server.stop(true));
}

function chatResponse(content: string, finishReason = "stop") {
  return Response.json({
    choices: [{ message: { content }, finish_reason: finishReason }],
  });
}

async function expectConvertError(promise: Promise<unknown>, kind: ErrorKind) {
  try {
    await promise;
    throw new Error(`Expected ConvertError(${kind}), but promise resolved`);
  } catch (err) {
    expect(err).toBeInstanceOf(ConvertError);
    expect((err as ConvertError).kind).toBe(kind);
    return err as ConvertError;
  }
}

test("sends the request the test relies on", async () => {
  const seen: { auth: string | null; path: string; body: any } = {
    auth: null,
    path: "",
    body: null,
  };
  const text = "ezayak";

  await withServer(
    async (req) => {
      seen.path = new URL(req.url).pathname;
      seen.auth = req.headers.get("authorization");
      seen.body = await req.json();
      return chatResponse("ازيك");
    },
    async (url) => {
      const out = await llmConvert(text, { url, apiKey: "k" });
      expect(out).toBe("ازيك");
    },
  );

  expect(seen.path).toBe("/v1/chat/completions");
  expect(seen.auth).toBe("Bearer k");
  expect(seen.body.temperature).toBe(0);
  expect(seen.body.chat_template_kwargs.enable_thinking).toBe(false);
  expect(seen.body.max_tokens).toBe(maxTokensFor(text));
  expect(seen.body.messages).toEqual(buildMessages(text));
});

test("maxTokensFor", () => {
  expect(maxTokensFor("ab")).toBe(64);
  expect(maxTokensFor("x".repeat(300))).toBe(300);
});

test("buildMessages puts the system prompt first, then the examples, then the text", () => {
  const msgs = buildMessages("ahlan");
  expect(msgs.length).toBe(1 + 2 * EXAMPLES.length + 1);
  expect(msgs[0]).toEqual({ role: "system", content: SYSTEM_PROMPT });
  for (let i = 0; i < EXAMPLES.length; i++) {
    expect(msgs[1 + 2 * i]).toEqual({ role: "user", content: EXAMPLES[i][0] });
    expect(msgs[2 + 2 * i]).toEqual({ role: "assistant", content: EXAMPLES[i][1] });
  }
  expect(msgs[msgs.length - 1]).toEqual({ role: "user", content: "ahlan" });
});

test("trims ends, keeps inner line breaks", async () => {
  await withServer(
    () => chatResponse("\n  سطر\nسطر  \n"),
    async (url) => {
      expect(await llmConvert("satr\nsatr", { url })).toBe("سطر\nسطر");
    },
  );
});

test("finish_reason length is cut-off", async () => {
  await withServer(
    () => chatResponse("ناقص", "length"),
    async (url) => {
      await expectConvertError(llmConvert("test", { url }), "cut-off");
    },
  );
});

test("503 is loading", async () => {
  await withServer(
    () => new Response("Loading model", { status: 503 }),
    async (url) => {
      await expectConvertError(llmConvert("test", { url }), "loading");
    },
  );
});

test("refused connection is not-running", async () => {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
  const closedPort = probe.port;
  probe.stop(true);
  await expectConvertError(llmConvert("test", { url: `http://127.0.0.1:${closedPort}` }), "not-running");
});

test("socket closed mid-request is not-running", async () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(_req, srv) {
      setTimeout(() => srv.stop(true), 10);
      return new Promise<Response>(() => {});
    },
  });
  await expectConvertError(llmConvert("test", { url: `http://127.0.0.1:${server.port}` }), "not-running");
});

test("too long is rejected before any request", async () => {
  let requests = 0;
  await withServer(
    () => {
      requests++;
      return chatResponse("ok");
    },
    async (url) => {
      await expectConvertError(llmConvert("a".repeat(5001), { url }), "too-long");
    },
  );
  expect(requests).toBe(0);
});

test("timeout", async () => {
  await withServer(
    async () => {
      await Bun.sleep(200);
      return chatResponse("late");
    },
    async (url) => {
      await expectConvertError(llmConvert("test", { url, timeoutMs: 50 }), "timeout");
    },
  );
});

test("abort rejects with AbortError", async () => {
  const controller = new AbortController();
  await withServer(
    async () => {
      setTimeout(() => controller.abort(), 20);
      await Bun.sleep(200);
      return chatResponse("late");
    },
    async (url) => {
      try {
        await llmConvert("test", { url, signal: controller.signal });
        throw new Error("Expected AbortError");
      } catch (err: any) {
        expect(err).not.toBeInstanceOf(ConvertError);
        expect(err?.name).toBe("AbortError");
      }
    },
  );
});

test("maxTokens overrides maxTokensFor", async () => {
  const seen: { maxTokens: number | null } = { maxTokens: null };
  await withServer(
    async (req) => {
      seen.maxTokens = ((await req.json()) as any).max_tokens;
      return chatResponse("تمام");
    },
    async (url) => {
      await llmConvert("tmam", { url, maxTokens: 400 });
    },
  );
  expect(seen.maxTokens).toBe(400);
});

test("empty or whitespace reply is failed", async () => {
  for (const content of ["", "   \n  ", null]) {
    await withServer(
      () => Response.json({ choices: [{ message: { content }, finish_reason: "stop" }] }),
      async (url) => {
        await expectConvertError(llmConvert("test", { url }), "failed");
      },
    );
  }
});

test("unreadable non-JSON reply is failed", async () => {
  await withServer(
    () => new Response("<html>bad gateway</html>", { status: 200 }),
    async (url) => {
      await expectConvertError(llmConvert("test", { url }), "failed");
    },
  );
});

test("readKey trims the trailing newline", () => {
  const dir = mkdtempSync(join(tmpdir(), "franco-key-"));
  try {
    const keyFile = join(dir, "server.key");
    writeFileSync(keyFile, "abc\n");
    expect(readKey(keyFile)).toBe("abc");
    expect(readKey(join(dir, "missing.key"))).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports the model's file name without its folder", async () => {
  const names: string[] = [];
  await withServer(
    () => Response.json({ model: "/home/someone/models/m.gguf", choices: [{ message: { content: "ازيك" }, finish_reason: "stop" }] }),
    async (url) => {
      expect(await llmConvert("ezayak", { url, onModel: (n) => names.push(n) })).toBe("ازيك");
    },
  );
  expect(names).toEqual(["m.gguf"]);
});

test("a reply without a model name still converts", async () => {
  const names: string[] = [];
  await withServer(
    () => chatResponse("ازيك"),
    async (url) => {
      expect(await llmConvert("ezayak", { url, onModel: (n) => names.push(n) })).toBe("ازيك");
    },
  );
  expect(names).toEqual([]);
});

test("PROMPT_HASH is 8 hex digits", () => {
  expect(PROMPT_HASH).toMatch(/^[0-9a-f]{8}$/);
});
