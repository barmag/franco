import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { norm, scoreAnswer } from "./score";

test("reproduces every saved error count", () => {
  const evalDir = import.meta.dir;
  const refs: Record<string, string> = {};
  for (const name of ["set.json", "set2.json"]) {
    const pairs = JSON.parse(readFileSync(join(evalDir, name), "utf8")) as [string, string][];
    for (const [q, ref] of pairs) {
      refs[q] = ref;
    }
  }
  const resultsDir = join(evalDir, "results");
  let count = 0;
  for (const file of readdirSync(resultsDir).filter((f) => f.endsWith(".json")).sort()) {
    const rows = JSON.parse(readFileSync(join(resultsDir, file), "utf8")) as [string, string, number, number][];
    for (const [q, answer, errors] of rows) {
      const ref = refs[q];
      expect(ref).toBeDefined();
      expect(scoreAnswer(answer, ref!).errors).toBe(errors);
      count++;
    }
  }
  expect(count).toBe(216);
});

test("norm keeps Arabic words", () => {
  expect(norm("أنا كنت عايز")).toEqual(["انا", "كنت", "عايز"]);
});

test("norm joins a detached ال", () => {
  expect(norm("ال code")).toEqual(["الcode"]);
});

test("norm joins a detached ف", () => {
  expect(norm("ف لو")).toEqual(["فلو"]);
});
