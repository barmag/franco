import { expect, test } from "bun:test";
import { convert } from "../src/convert";

test("convert() uses the llm backend and respects FRANCO_SERVER_URL", async () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () =>
      Response.json({
        choices: [{ message: { content: "اهلا" }, finish_reason: "stop" }],
      }),
  });
  const prev = process.env.FRANCO_SERVER_URL;
  process.env.FRANCO_SERVER_URL = `http://127.0.0.1:${server.port}`;
  try {
    expect(await convert("ahlan")).toBe("اهلا");
  } finally {
    if (prev === undefined) {
      delete process.env.FRANCO_SERVER_URL;
    } else {
      process.env.FRANCO_SERVER_URL = prev;
    }
    server.stop(true);
  }
});

test("convert() passes signal through and rejects with AbortError", async () => {
  const controller = new AbortController();
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch() {
      setTimeout(() => controller.abort(), 20);
      await Bun.sleep(200);
      return Response.json({
        choices: [{ message: { content: "late" }, finish_reason: "stop" }],
      });
    },
  });
  const prev = process.env.FRANCO_SERVER_URL;
  process.env.FRANCO_SERVER_URL = `http://127.0.0.1:${server.port}`;
  try {
    await convert("ahlan", { signal: controller.signal });
    throw new Error("Expected AbortError");
  } catch (err: any) {
    expect(err?.name).toBe("AbortError");
  } finally {
    if (prev === undefined) {
      delete process.env.FRANCO_SERVER_URL;
    } else {
      process.env.FRANCO_SERVER_URL = prev;
    }
    server.stop(true);
  }
});

test("convert() rejects an unknown backend", async () => {
  await expect(convert("ahlan", { backend: "nope" })).rejects.toThrow("Unknown backend: nope");
});
