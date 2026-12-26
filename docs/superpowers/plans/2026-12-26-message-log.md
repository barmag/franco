# Message Log Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save one local record per copied message, and summarise the records with `bun run review`.

**Architecture:** `Session` already tracks edits, so it supplies the message part of each record. The main process adds the time, model and prompt hash, then appends the record through `src/log.ts` after a successful copy. `src/review.ts` reads the file and works out word changes with the comparison already in `src/merge.ts`.

**Tech Stack:** TypeScript, Bun, Electron 45.8.2, `node:fs`, `node:crypto`.

**Spec:** `docs/superpowers/specs/2026-12-26-message-log-design.md` (approved). Read it and `AGENTS.md` before starting.

## Global Constraints

- **Branch:** `message-log`, already made from `main`. Ask before pushing, opening a pull request, merging or tagging.
- **Commits:** one per task, with its tests passing. Check the staged files for real messages, keys and personal details first.
- **Log path:** `$XDG_DATA_HOME/franco/log.jsonl`. Use `~/.local/share` when `XDG_DATA_HOME` is unset or not absolute. Folder mode 700, file mode 600.
- **Tests never touch the real log.** Unit tests use temporary folders.
- **A logging failure never affects copying** and shows nothing in the popup.
- **Don't change** the prompt, examples, model settings or `eval/`. `convert()` still returns `Promise<string>`.
- **Trace files never contain message text.**
- No new dependencies.
- **`Meta+F` runs `dist/` from this folder.** The first build in Task 3 starts logging the user's real messages, so tell them before running it.
- **Fast checks:** `bun test & bun run check & wait`

## Review Focus

1. **You undo the Franco back to text you already corrected.** The record has that text's own raw answer. Test: Task 1, "going back restores the raw answer".
2. **The message has several lines.** It is still one line in the log. Test: Task 2, "appends one line per record".
3. **The first copy fails and the second works.** There is one record, not two. Test: Task 3, `e2e-copyfail`.
4. **The log folder or file already exists with looser permissions.** They are tightened to 700 and 600. Test: Task 2, "sets private modes".
5. **You edit the Arabic, then put it back as it was.** It counts as unedited. Test: Task 1, "an edit put back leaves no trace".

---

### Task 1: Session supplies the message record

**Files:**
- Modify: `src/session.ts`
- Test: `test/session.test.ts`

**Interfaces:**
- Produces, exported from `src/session.ts`:

```ts
export type Edit = { franco: string; before: string; after: string };
export type MessageRecord = { franco: string; edits: Edit[]; raw: string; shown: string; copied: string };
// on Session; null unless the current text has a non-blank result
message(): MessageRecord | null
```

- [ ] **Step 1: Write the failing tests**, using the existing `makeHarness()`:

```ts
async function convertTo(h: ReturnType<typeof makeHarness>, franco: string, raw: string) {
  h.session.setText(franco);
  h.session.convertNow();
  h.calls.at(-1)!.resolve(raw);
  await h.flush();
}

test("record: nothing before a result, then an unedited message", async () => {
  const h = makeHarness();
  h.session.setText("ezayak");
  expect(h.session.message()).toBeNull();
  await convertTo(h, "ezayak ya 3am", "ازيك يا عم");
  expect(h.session.message()).toEqual({
    franco: "ezayak ya 3am", edits: [], raw: "ازيك يا عم", shown: "ازيك يا عم", copied: "ازيك يا عم",
  });
});

test("record: a last-turn edit shows only in copied", async () => {
  const h = makeHarness();
  await convertTo(h, "el mobile bayez", "ال mobile بايز");
  h.session.edit("ال mobile بايظ");
  expect(h.session.message()).toEqual({
    franco: "el mobile bayez", edits: [], raw: "ال mobile بايز", shown: "ال mobile بايز", copied: "ال mobile بايظ",
  });
});

const FIX = { franco: "el mobile bayez", before: "ال mobile بايز", after: "ال mobile بايظ" };

test("record: a carried-over fix keeps the earlier edit and the raw answer", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  expect(h.session.message()).toEqual({
    franco: "el mobile bayez delwa2ty",
    edits: [FIX],
    raw: "ال mobile بايز دلوقتي",
    shown: "ال mobile بايظ دلوقتي",
    copied: "ال mobile بايظ دلوقتي",
  });
});

test("record: going back restores the raw answer", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  h.session.setText(FIX.franco);
  expect(h.session.message()).toEqual({
    franco: FIX.franco, edits: [], raw: FIX.before, shown: FIX.before, copied: FIX.after,
  });
});

test("record: an edit put back leaves no trace", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  h.session.edit(FIX.before);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  expect(h.session.message()?.edits).toEqual([]);
});

test("record: clearing the box or emptying the Arabic drops earlier edits", async () => {
  const h = makeHarness();
  await convertTo(h, FIX.franco, FIX.before);
  h.session.edit(FIX.after);
  h.session.setText("");
  expect(h.session.message()).toBeNull();
  await convertTo(h, FIX.franco, FIX.before);
  expect(h.session.message()?.edits).toEqual([]);

  h.session.edit(FIX.after);
  await convertTo(h, "el mobile bayez delwa2ty", "ال mobile بايز دلوقتي");
  h.session.edit("");
  expect(h.session.message()).toBeNull();
  await convertTo(h, "ezayak", "ازيك");
  expect(h.session.message()?.edits).toEqual([]);
});
```

- [ ] **Step 2:** Run `bun test test/session.test.ts`. Expected: the new tests fail because `message` doesn't exist.
- [ ] **Step 3: Implement.** Add a private `readyRaw`, set and cleared wherever `readyBefore` is. Store it with each entry in the internal edit list, and restore it in the branch of `setText` that pops an edit. `message()` returns copies of the edits with only `franco`, `before` and `after`.
- [ ] **Step 4:** Run the fast checks. Expected: all pass, with no type errors.
- [ ] **Step 5:** Commit `src/session.ts` and `test/session.test.ts`: "Keep raw answers and earlier edits for the message log".

---

### Task 2: Log file, prompt hash and model name

**Files:**
- Create: `src/log.ts`, `test/log.test.ts`
- Modify: `src/llm.ts`, `src/convert.ts`
- Test: `test/llm.test.ts`

**Interfaces:**
- Consumes: `MessageRecord` from Task 1.
- Produces:

```ts
// src/log.ts
export type LogRecord = { time: string; model: string; prompt: string } & MessageRecord;
export function logPath(env?: Record<string, string | undefined>): string; // defaults to process.env
export function appendRecord(record: LogRecord, path?: string): boolean;   // false on failure, never throws

// src/llm.ts
export const PROMPT_HASH: string; // first 8 hex digits of SHA-256 of JSON.stringify([SYSTEM_PROMPT, EXAMPLES])
// LlmOptions gains: onModel?: (name: string) => void

// src/convert.ts: opts of convert() gains onModel, passed to the backend as a fourth argument
```

- [ ] **Step 1: Write the failing tests.** In `test/log.test.ts`, where `dir` is a fresh temporary folder removed after each test:

```ts
const record: LogRecord = {
  time: "2026-12-26T14:03:11.000Z", model: "m.gguf", prompt: "a1b2c3d4",
  franco: "satr\nsatr", edits: [], raw: "سطر\nسطر", shown: "سطر\nسطر", copied: "سطر\nسطر",
};

test("logPath follows an absolute XDG_DATA_HOME, otherwise ~/.local/share", () => {
  const fallback = join(homedir(), ".local", "share", "franco", "log.jsonl");
  expect(logPath({ XDG_DATA_HOME: "/data" })).toBe("/data/franco/log.jsonl");
  expect(logPath({})).toBe(fallback);
  expect(logPath({ XDG_DATA_HOME: "relative" })).toBe(fallback);
});

test("appends one line per record", () => {
  const path = join(dir, "franco", "log.jsonl");
  expect(appendRecord(record, path)).toBe(true);
  expect(appendRecord({ ...record, franco: "b" }, path)).toBe(true);
  const text = readFileSync(path, "utf8");
  expect(text.endsWith("\n")).toBe(true);
  expect(text.trimEnd().split("\n").map((l) => JSON.parse(l))).toEqual([record, { ...record, franco: "b" }]);
});

test("sets private modes, even on an existing folder and file", () => {
  const path = join(dir, "franco", "log.jsonl");
  appendRecord(record, path);
  chmodSync(join(dir, "franco"), 0o755);
  chmodSync(path, 0o644);
  appendRecord(record, path);
  expect(statSync(join(dir, "franco")).mode & 0o777).toBe(0o700);
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

test("a folder that can't be made returns false", () => {
  writeFileSync(join(dir, "file"), "");
  expect(appendRecord(record, join(dir, "file", "log.jsonl"))).toBe(false);
});
```

In `test/llm.test.ts`:

```ts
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
```

- [ ] **Step 2:** Run `bun test test/log.test.ts test/llm.test.ts`. Expected: the new tests fail on missing exports.
- [ ] **Step 3: Implement** the interfaces above. `llmConvert` calls `onModel` just before returning the content. `appendRecord` writes synchronously, because the app closes about 100 ms after a copy.
- [ ] **Step 4:** Run the fast checks. Expected: all pass, with no type errors.
- [ ] **Step 5:** Commit the five files: "Add the message log file, prompt hash and model name".

---

### Task 3: Save a record on copy

**Files:**
- Modify: `src/main.ts` (the `Session` setup and the `enter` handler), `linux/window-check.sh`, `linux/setup.sh`

**Interfaces:**
- Consumes: `Session.message()`, `appendRecord()`, `PROMPT_HASH`, and `onModel` on `convert()`.

- [ ] **Step 1: Make the window check fail first.** In the `e2e` checks of `linux/window-check.sh`, read `$TMP/scan-<name>/data/franco/log.jsonl` for each run and require:

| Run | Records | Also |
|---|---|---|
| `e2e-1line` | 1 | `shown == copied`, `edits == []` |
| `e2e-3line` | 1 | `franco` has 3 lines |
| `e2e-select` | 0 (no file) | |
| `e2e-edit` | 1 | `shown != copied` |
| `e2e-copyfail` | 1 | `shown != copied` |
| `e2e-keep` | 1 | `edits` has 1 entry |

  Every record must also have a `model` ending in `.gguf` with no `/`, and a `prompt` of 8 hex digits. On failure, print the run's name and the failed condition. In the marker search, leave out only paths ending in `/data/franco/log.jsonl`.

- [ ] **Step 2:** Tell the user that builds from now on log their real messages. Then run `systemctl --user is-active franco-model`, `bun run build` and `linux/window-check.sh e2e`. Expected: the service is active, and the five copying runs fail with 0 records. If the service isn't active, ask the user to start it.
- [ ] **Step 3: Implement in `src/main.ts`.** Keep the latest name from `onModel` in a variable that starts as `"unknown"`. Straight after `copyText` succeeds and outside its `try`, call `convSession.message()`. If it isn't null, append it with `time: new Date().toISOString()`, the model name and `PROMPT_HASH`. Ignore the returned boolean.
- [ ] **Step 4:** In `linux/setup.sh remove`, if the log exists, print `Kept your message log at <path>.` Use the path rule from Global Constraints.
- [ ] **Step 5:** Run `bash -n linux/setup.sh`, the fast checks and `bun run build`. Then run `linux/window-check.sh e2e` and `linux/window-check.sh` side by side. Expected: everything passes, with `files containing marker: 0`. Don't run `setup.sh remove`, because it would remove the user's service.
- [ ] **Step 6:** Commit the three files: "Save a local record of each copied message".

---

### Task 4: The review command and docs

**Files:**
- Create: `src/review.ts`, `test/review.test.ts`
- Modify: `src/merge.ts`, `package.json`, `README.md`, `AGENTS.md`, `docs/superpowers/specs/2026-12-20-sprint-1-mvp-design.md`
- Test: `test/merge.test.ts`

**Interfaces:**
- Consumes: `LogRecord` and `logPath()` from Task 2.
- Produces:

```ts
// src/merge.ts: wraps changesBetween; each side is the slice of source text, "" for a pure addition or removal
export function wordChanges(before: string, after: string): { before: string; after: string }[];

// src/review.ts: takes the log's contents, returns the text to print
export function report(log: string): string;
```

- [ ] **Step 1: Write the failing tests.** In `test/merge.test.ts`:

```ts
test("wordChanges lists replaced, added and removed words", () => {
  expect(wordChanges("ال mobile بايز", "ال mobile بايظ")).toEqual([{ before: "بايز", after: "بايظ" }]);
  expect(wordChanges("أنا رايح", "أنا مش رايح")).toEqual([{ before: "", after: "مش" }]);
  expect(wordChanges("أنا مش رايح", "أنا رايح")).toEqual([{ before: "مش", after: "" }]);
  expect(wordChanges("ازيك", "ازيك")).toEqual([]);
});
```

In `test/review.test.ts`:

```ts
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
```

- [ ] **Step 2:** Run `bun test test/merge.test.ts test/review.test.ts`. Expected: the new tests fail on missing exports.
- [ ] **Step 3: Implement.** The report has three headed sections, `Copied unedited`, `Most changed words` and `Edited messages`, and leaves out the last two when nothing was edited. Show the 20 most frequent changes, with an empty side written as `(nothing)`. Each edited message shows its date, final Franco, and every before and after. A line that parses but lacks a record's fields counts as unreadable. Under `import.meta.main`, read `logPath()`, treat a missing file as empty, and print the report. Add `"review": "bun src/review.ts"` to the scripts.
- [ ] **Step 4:** Run the fast checks. Then run `XDG_DATA_HOME="$(mktemp -d)" bun run review`. Expected: all pass, and the command prints `Nothing to review yet.`
- [ ] **Step 5: Update the docs.**
  - `README.md`: what is saved and where, that it stays on this machine, `bun run review`, how to delete the log, and the new files in Layout.
  - `AGENTS.md`: under Decided, the local log and why. Under Testing, that logged messages are real messages, so nothing from them is committed or moved into the prompt or tests without asking.
  - Sprint 1 design: beside both "not saved" rules (under "What would make it a failure" and "Privacy"), a note that the message log design replaces them.
- [ ] **Step 6:** Commit the files: "Add the review command and document the message log".
