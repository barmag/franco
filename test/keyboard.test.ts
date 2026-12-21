import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setKeyboardVisible } from "../src/keyboard";

let dir = "";
let count = 0;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "franco-kb-"));
  count = 0;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function script(body: string): string {
  const path = join(dir, `cmd-${count++}.sh`);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

test("show and hide send the exact KWin commands", async () => {
  const out = join(dir, "args");
  const cmd = script(`echo "$@" >> ${JSON.stringify(out)}`);
  expect(await setKeyboardVisible(true, cmd)).toBe(true);
  expect(await setKeyboardVisible(false, cmd)).toBe(true);
  expect(readFileSync(out, "utf8").trim().split("\n")).toEqual([
    "--user call org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard forceActivate",
    "--user set-property org.kde.KWin /VirtualKeyboard org.kde.kwin.VirtualKeyboard active b false",
  ]);
});

test("a missing or failing command gives false and never throws", async () => {
  expect(await setKeyboardVisible(true, "/nonexistent/busctl")).toBe(false);
  expect(await setKeyboardVisible(true, script("exit 1"))).toBe(false);
});

test("a hanging command is given up on", async () => {
  const t0 = Date.now();
  expect(await setKeyboardVisible(true, script("exec sleep 10"))).toBe(false);
  expect(Date.now() - t0).toBeLessThan(2000);
});
