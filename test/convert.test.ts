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

test("convert() adds the example last, and drops it when it would not fit", async () => {
  const bodies: any[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      bodies.push(await req.json());
      return Response.json({ choices: [{ message: { content: "اهلا" }, finish_reason: "stop" }] });
    },
  });
  const prev = process.env.FRANCO_SERVER_URL;
  process.env.FRANCO_SERVER_URL = `http://127.0.0.1:${server.port}`;
  try {
    await convert("ahlan", { example: ["el9eed", "الصيد"] });
    await convert("ahlan");
    await convert("a".repeat(3000), { example: ["b".repeat(2001), "ب"] });
  } finally {
    if (prev === undefined) delete process.env.FRANCO_SERVER_URL;
    else process.env.FRANCO_SERVER_URL = prev;
    server.stop(true);
  }
  expect(bodies.map((b) => b.messages.length)).toEqual([10, 8, 8]);
  expect(bodies[0].messages.slice(-3)).toEqual([
    { role: "user", content: "el9eed" },
    { role: "assistant", content: "الصيد" },
    { role: "user", content: "ahlan" },
  ]);
});
