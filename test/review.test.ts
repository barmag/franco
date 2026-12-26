import { expect, test } from "bun:test";
import { report } from "../src/review";

const base = { time: "2026-12-26T14:03:11.000Z", model: "m.gguf", prompt: "a1b2c3d4", edits: [] };
const same = (franco: string, ar: string) => ({ ...base, franco, raw: ar, shown: ar, copied: ar });
const FIX = { franco: "bayez", before: "بايز", after: "بايظ" };
const lines = (...records: object[]) => records.map((r) => JSON.stringify(r) + "\n").join("");

test("an empty log has nothing to review", () => {
  expect(report("")).toBe("Nothing to review yet.");
});

test("a carried-over fix counts as edited", () => {
  const out = report(lines(same("ezayak", "ازيك"), { ...same("bayez awy", "بايظ اوي"), edits: [FIX] }));
  expect(out).toContain("m.gguf, prompt a1b2c3d4: 1 of 2 (50%)");
  expect(out).toContain("بايز → بايظ  1");
});

test("each model and prompt pair gets its own share", () => {
  const out = report(lines(same("a", "ا"), { ...same("b", "ب"), copied: "پ", prompt: "ffffffff" }));
  expect(out).toContain("m.gguf, prompt a1b2c3d4: 1 of 1 (100%)");
  expect(out).toContain("m.gguf, prompt ffffffff: 0 of 1 (0%)");
});

test("the same change counts once per message and adds up across messages", () => {
  const twice = { ...same("bayez awy", "بايز اوي"), edits: [FIX], copied: "بايظ اوي" };
  const once = { ...same("bayez", "بايز"), copied: "بايظ" };
  expect(report(lines(twice))).toContain("بايز → بايظ  1");
  expect(report(lines(twice, once))).toContain("بايز → بايظ  2");
});

test("edited messages are newest first", () => {
  const older = { ...same("older", "بايز"), copied: "بايظ" };
  const newer = { ...same("newer", "بايز"), copied: "بايظ", time: "2026-12-27T09:00:00.000Z" };
  const out = report(lines(older, newer));
  expect(out.indexOf("newer")).toBeGreaterThan(-1);
  expect(out.indexOf("newer")).toBeLessThan(out.indexOf("older"));
});

test("unreadable lines are skipped and counted", () => {
  const out = report(lines(same("ezayak", "ازيك")) + '{"time":\n{}\n');
  expect(out).toContain("1 of 1 (100%)");
  expect(out).toContain("Skipped 2 unreadable lines.");
});
