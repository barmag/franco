# Keep edits when the Franco changes

Status: ready to build. Date: 2026-12-21. Written for another model to build, so it includes the tests.

Read `AGENTS.md` and `2026-12-21-fix-a-word-design.md` first. This replaces one rule in that design: "Changing the Franco converts the whole message again and replaces your edits."

## Why

You fix a word in the Arabic, then add to the Franco, and the fix is gone. You have to fix the same word again after every change.

## What you get

| You do | You get |
|---|---|
| Fix القيد to الصيد, then add `ya 3am` to the Franco | الصيد في الماية العكرة يا عم |
| Change the Franco of the word you fixed (`el9eed` to `elsamak`) | That word is converted fresh: السمك |
| Add or remove words in the Arabic, then add to the Franco | Your added words stay, and your removed words stay out |
| Change the Franco back to what it was | Your edited Arabic, exactly, with no wait |
| Clear the Franco, or delete all the Arabic and then change the Franco | A fresh start, with all edits forgotten |
| Close the box | Edits are forgotten. Nothing is saved |

If it isn't clear where an edit belongs, the new conversion wins for that part. Dropping an edit is better than putting it in the wrong place: a misplaced مش reverses the meaning.

## Approaches considered

Tried on the local model, in 8 cases where today's popup loses the edit:

| Option | Edits kept | Weak spot |
|---|---|---|
| Merge the edits into the new conversion | 7 of 8 | Fails when the model spells the wrong word differently the second time |
| Send the corrected message to the model as an extra example | 6 of 8 | Loses words you added or removed |
| **Both (picked)** | 8 of 8 | A little more code |

The extra example has a small cost. Over 40 test messages (393 words), with the first half of each message as the example, wrong words went from 10 to 13. In the worst case, `ya gama3a` was left in Latin letters. The example is only sent after an edit, so normal conversions and the README scores don't change.

## How it works

### `src/merge.ts` (new)

```ts
export function mergeEdit(before: string, after: string, next: string): string
```

Applies the change from `before` to `after` onto `next`. It is a pure function with no imports.

1. **Split into tokens**, keeping their positions: a run of `[\p{L}\p{M}\p{N}_]`, a single line break, or any other single character that isn't a space. Punctuation must be separate, so القلعة still matches القلعة،.
2. **Find the changes:** a longest-common-subsequence diff of `before` and `after`, comparing tokens exactly. Each change replaces, adds or removes tokens.
3. **Find the same places in `next`:** a second diff, of `before` and `next`, ignoring combining marks (`\p{M}`). The model sometimes adds a shadda the second time.
4. **Apply the changes from last to first**, by position. All other text and spacing in `next` stays as it is.

| Change | Apply it only when |
|---|---|
| Replaced words | All the replaced tokens are in `next`, in a row. The words around them don't matter. |
| Added or removed words | The tokens on both sides are in `next`, with nothing between them except the removed tokens. At the start or end of `before`, the one side that exists is enough. |
| Added words that `next` already has in that place | Never, or they would appear twice. |

Spacing around added or removed words comes from `after`. An added line break doesn't leave a space at the start of the next line.

### `src/session.ts`

```ts
convert: (text: string, signal: AbortSignal, example?: [string, string]) => Promise<string>
```

`Session` keeps a list of remembered edits, each `{ franco, before, after }`.

- **`before` is what the box showed** when that conversion became ready, with earlier edits already merged in. It is not the model's raw answer. This is what lets a later edit reverse an earlier one.
- **Remember an edit when the Franco changes**, not on each key press: in `setText`, if a result was ready and the Arabic differs from `before`. `edit()` stays as it is.
- **Forget them all** if the Arabic is blank at that moment, or the new Franco is blank.
- **Changing back:** if the new Franco equals the `franco` of the most recent edit, take that edit off the list and show its `after` as ready at once, with no conversion. Keep its `before`, so the edit is remembered again at the next change.
- **Converting:** pass `[franco, after]` of the most recent edit as `example`. Run the answer through `mergeEdit` for every remembered edit, oldest first. The result is what the box shows and what Enter copies, including an Enter that was waiting.
- **Errors, retries and cancelled requests** don't touch the list.

### `src/convert.ts` and `src/main.ts`

- `convert()` accepts `example?: [string, string]` in its options, and `Backend` takes it as a third argument.
- The model backend sends `[...EXAMPLES, example]`, with the new one last.
- **Leave the example out** when its Franco and the new text together are over `MAX_INPUT_CHARS`, so long messages still fit the model's 8,192 tokens. The merge still applies. Two messages of about 2,370 characters each fitted, and took about 11 seconds.
- `main.ts` passes the example from `Session` to `convert()`.

`src/llm.ts`, `src/preload.ts` and `src/popup/` don't change. Neither do the prompt, the 3 built-in examples and `eval/`.

## Build it in this order

Work on the `fix-a-word` branch. Commit once per task with its tests passing. Ask before pushing. Leave alone any uncommitted files that aren't part of the task.

`Meta+F` runs `dist/` from this folder, so every `bun run build` changes the popup in daily use. Never stop with a broken build in place.

1. **`src/merge.ts` and `test/merge.test.ts`.** Expected: 66 unit tests pass (46 today).
2. **`Session`, `convert()`, `main.ts` and the popup check.** Expected: 75 unit tests pass, the type check is clean, and both window checks pass.
3. **Docs.** See the end of this file.

Fast checks: `bun test & bun run check & wait`. Window checks: `bun run build`, then start `linux/window-check.sh e2e` and `linux/window-check.sh` together, once each.

- **Don't run anything else that uses the model during `e2e`.** The server answers one request at a time, and the runs have time limits.
- **Don't run more sessions than that at once.** The `focus franco: 5/5` check depends on timing. It fell to 3 of 5 with about ten sessions running, and was 11 of 11 when quiet, with and without this change. If it fails, run the standard check again by itself before looking for a bug.

## Tests

A throwaway implementation of these rules passed all 75 unit tests, the type check, and the full `e2e` set below twice in a row. If a test fails, suspect the code before the test.

### `test/merge.test.ts`

```ts
import { expect, test } from "bun:test";
import { mergeEdit } from "../src/merge";

const cases: [name: string, before: string, after: string, next: string, want: string][] = [
  ["fixed word, text added after", "القيد في الماية", "الصيد في الماية", "القيد في الماية يا عم", "الصيد في الماية يا عم"],
  ["fixed word, text added before", "القيد في الماية", "الصيد في الماية", "يا عم القيد في الماية", "يا عم الصيد في الماية"],
  ["punctuation now touches the fixed word", "رحت القلعة", "رحت الصيدلية", "رحت القلعة، وبعدين نمت", "رحت الصيدلية، وبعدين نمت"],
  ["the model adds a shadda this time", "القيد في الماية", "الصيد في الماية", "القيّد في الماية ده", "الصيد في الماية ده"],
  ["the fixed word is gone", "القيد في الماية", "الصيد في الماية", "السمك في الماية", "السمك في الماية"],
  ["the model already used the fix", "القيد في الماية", "الصيد في الماية", "الصيد في الماية يا عم", "الصيد في الماية يا عم"],
  ["two fixes", "القيد في المية النهارده", "الصيد في الماية النهارده", "القيد في المية النهارده حلو", "الصيد في الماية النهارده حلو"],
  ["one word fixed into two", "شوف القيد ده", "شوف الصيد الحلو ده", "شوف القيد ده بقى", "شوف الصيد الحلو ده بقى"],
  ["words added at the end", "خد بالك من نفسك", "خد بالك من نفسك يا حبيبي", "خد بالك من نفسك وسلملي", "خد بالك من نفسك يا حبيبي وسلملي"],
  ["words added at the start", "خد بالك", "يا حبيبي خد بالك", "خد بالك من نفسك", "يا حبيبي خد بالك من نفسك"],
  ["added words are not doubled", "خد بالك", "خد بالك يا حبيبي", "خد بالك يا حبيبي من نفسك", "خد بالك يا حبيبي من نفسك"],
  ["word removed at the end", "رايح الشغل دلوقتي", "رايح الشغل", "رايح الشغل دلوقتي بالعربية", "رايح الشغل بالعربية"],
  ["word removed at the start", "طيب رايح الشغل", "رايح الشغل", "طيب رايح الشغل بكرة", "رايح الشغل بكرة"],
  ["added مش is dropped when the next word changed", "انا رايح", "انا مش رايح", "انا جاي", "انا جاي"],
  ["removed مش comes back when the next word changed", "انا مش رايح", "انا رايح", "انا مش جاي", "انا مش جاي"],
  ["added line break", "اهلا ازيك", "اهلا\nازيك", "اهلا ازيك النهارده", "اهلا\nازيك النهارده"],
  ["line breaks in the new text survive", "القيد حلو", "الصيد حلو", "القيد حلو\n\nسلام  يا عم", "الصيد حلو\n\nسلام  يا عم"],
  ["English words are left alone", "ابعت ال fil بكرة", "ابعت ال file بكرة", "ابعت ال fil بكرة على Slack", "ابعت ال file بكرة على Slack"],
  ["nothing in common", "القيد حلو", "الصيد حلو", "صباح الخير", "صباح الخير"],
];
for (const [name, before, after, next, want] of cases) test(name, () => expect(mergeEdit(before, after, next)).toBe(want));

test("a 900-word message merges quickly", () => {
  const w = Array.from({ length: 900 }, (_, i) => `كلمة${i % 50}`);
  const after = w.with(450, "تصليح");
  const t0 = performance.now();
  expect(mergeEdit(w.join(" "), after.join(" "), [...w, "كمان"].join(" "))).toBe([...after, "كمان"].join(" "));
  expect(performance.now() - t0).toBeLessThan(200);
});
```

### `test/session.test.ts`

- Delete "changing the Franco discards edits, even when it is changed back". It tests the old rule.
- Make the harness record the third argument of `convert` as `example` on each call.
- Add:

```ts
// Franco "a" gave القيد حلو and was fixed to الصيد حلو.
async function fixedHarness(opts?: { retryMs?: number }) {
  const h = makeHarness(opts);
  h.session.setText("a");
  h.session.convertNow();
  h.calls[0].resolve("القيد حلو");
  await h.flush();
  h.session.edit("الصيد حلو");
  return h;
}

test("a fix survives a change to the Franco, and Enter copies it", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  const p = h.session.take();
  expect(h.calls[1].example).toEqual(["a", "الصيد حلو"]);
  h.calls[1].resolve("القيد حلو اوي");
  expect(await p).toBe("الصيد حلو اوي");
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "الصيد حلو اوي" });
});

test("without edits no example is sent", async () => {
  const h = await readyHarness("أ");
  h.session.setText("b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
});

test("an edit that is undone by hand is not kept", async () => {
  const h = await fixedHarness();
  h.session.edit("القيد حلو");
  h.session.setText("a b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
});

test("changing the Franco back restores the edited text at once", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.session.setText("a");
  expect(h.last()?.view).toEqual({ state: "ready", arabic: "الصيد حلو" });
  h.session.convertNow();
  expect(h.calls.length).toBe(2);
  expect(await h.session.take()).toBe("الصيد حلو");

  h.session.setText("a c");
  h.session.convertNow();
  h.calls[2].resolve("القيد حلو ده");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو ده");
});

test("a second edit builds on the first", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.calls[1].resolve("القيد حلو قوي");
  await h.flush();
  h.session.edit("الصيد حلو اوي");
  h.session.setText("a b c");
  h.session.convertNow();
  expect(h.calls[2].example).toEqual(["a b", "الصيد حلو اوي"]);
  h.calls[2].resolve("القيد حلو قوي يا عم");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو اوي يا عم");
});

test("a later edit can reverse an earlier one", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.calls[1].resolve("القيد حلو اوي");
  await h.flush();
  h.session.edit("القيد حلو اوي");
  h.session.setText("a b c");
  h.session.convertNow();
  h.calls[2].resolve("القيد حلو اوي يا عم");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو اوي يا عم");
});

test("a fix survives several changes and an error in between", async () => {
  const h = await fixedHarness();
  h.session.setText("a b");
  h.session.convertNow();
  h.calls[1].reject(new ConvertError("not-running", "down"));
  await h.flush();
  h.session.setText("a b c");
  h.session.convertNow();
  h.session.setText("a b c d");
  h.session.convertNow();
  expect(h.calls[3].example).toEqual(["a", "الصيد حلو"]);
  h.calls[3].resolve("القيد حلو يا عم");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو يا عم");
});

test("clearing the Franco forgets the edits", async () => {
  const h = await fixedHarness();
  h.session.setText(" ");
  h.session.setText("a b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
  h.calls[1].resolve("القيد حلو اوي");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو اوي");
});

test("deleting all the Arabic and changing the Franco starts fresh", async () => {
  const h = await fixedHarness();
  h.session.edit(" ");
  h.session.setText("a b");
  h.session.convertNow();
  expect(h.calls[1].example).toBeUndefined();
  h.calls[1].resolve("القيد حلو اوي");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو اوي");
});
```

### `test/convert.test.ts`

```ts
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
```

### `linux/window-check.sh e2e`

Add a run named `e2e-keep`, alongside the others, with a 25 s limit and the same text as `e2e-edit`. Set `FRANCO_TRACE_EDIT=1 FRANCO_TRACE_KEEP=1`. In `runTraceActions`, after the `edited` step and before the final Return:

1. Add ` delwa2ty` to the end of `#franco` and send an `input` event.
2. Wait 100 ms, then wait for the result. Without the pause, `waitForResultView` returns at once with the old result.
3. Trace `arabic` with step `kept`. Also trace `kept` with `{ hasFix }`, which is true when `#arabic` starts with `ص` and a line break.

As before, traces never contain message text. Add this to the script's `e2e` checks:

```python
k_rows = load("e2e-keep")
k_step = [r for r in k_rows if r["event"] == "arabic" and r["step"] == "kept"]
k_fix = [r for r in k_rows if r["event"] == "kept"]
k_copied = [r for r in k_rows if r["event"] == "copied"]
print(f"e2e-keep: step={k_step} kept={k_fix} copied={k_copied}")
if not k_fix or not k_fix[0].get("hasFix"):
    print("FAIL: e2e-keep lost the edit after the Franco changed")
    ok = False
if not k_step or not k_copied or k_copied[0].get("chars") != k_step[0].get("chars"):
    print("FAIL: e2e-keep did not copy the merged text")
    ok = False
```

## Check by hand

Ask the user to try these in the real popup:

- Fix a word, then keep typing in the Franco with a few pauses. The fix stays.
- Fix a word, change the Franco, then undo with Ctrl+Z. The edited Arabic comes back at once.
- Fix two words at different times, then add more Franco. Both stay.

## Not included

- Remembering corrections after the box closes.
- The `9` problem, which is still a separate fix.
- Showing which words were kept, or warning when an edit was dropped.

## Docs to update

- `README.md`: in the "Click a word in the Arabic" line, replace the last sentence with "Changing the Franco afterwards keeps your fixes, unless you change the word you fixed". Add `merge.ts` to the `src/` row, and mention it in the `test/` row.
- `2026-12-21-fix-a-word-design.md`: under the old rule, add a line that points here.
- `AGENTS.md`: in the "Editable Arabic" entry, add that edits are kept through an extra example plus `src/merge.ts`.

## Who decided what

**The user decided:** edits should survive a change to the Franco. They saw the two ways of doing it and the main rules in "What you get", then asked for this spec.

**Decided while writing, open to change:**

- Deleting all the Arabic and then changing the Franco is a fresh start.
- Added and removed words need the words on both sides to still be there.
- The extra example is left out for very long messages.
- Enter still works before the new conversion is ready. It then copies the merged text and closes, so you don't see the result first, as happens today with any conversion.

**Left to the builder:** names inside each file, and how the list is stored.

## Appendix: a working `src/merge.ts`

This version passed the tests above. Use it, or write your own.

```ts
type Token = { text: string; key: string; start: number; end: number };

const TOKEN = /[\p{L}\p{M}\p{N}_]+|\n|[^\s\p{L}\p{M}\p{N}_]/gu;

function tokenize(s: string): Token[] {
  return [...s.matchAll(TOKEN)].map((m) => ({
    text: m[0],
    key: m[0].replace(/\p{M}/gu, "") || m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

// Longest common subsequence: index in a -> index in b.
function align(a: string[], b: string[]): Map<number, number> {
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    }
  }
  const map = new Map<number, number>();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) map.set(i++, j++);
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return map;
}

export function mergeEdit(before: string, after: string, next: string): string {
  const B = tokenize(before);
  const A = tokenize(after);
  const N = tokenize(next);
  const kept = align(B.map((t) => t.text), A.map((t) => t.text));
  const found = align(B.map((t) => t.key), N.map((t) => t.key));

  // Each change: before[b0, b1) became after[a0, a1).
  const changes: [b0: number, b1: number, a0: number, a1: number][] = [];
  let b = 0;
  let a = 0;
  for (const [bi, ai] of [...kept, [B.length, A.length] as const]) {
    if (bi > b || ai > a) changes.push([b, bi, a, ai]);
    b = bi + 1;
    a = ai + 1;
  }

  let out = next;
  const splice = (start: number, end: number, text: string) => {
    out = out.slice(0, start) + text + out.slice(end);
  };
  const inARow = (b0: number, b1: number, at: number) => {
    for (let k = b0; k < b1; k++) if (found.get(k) !== at + k - b0) return false;
    return true;
  };

  for (const [b0, b1, a0, a1] of changes.reverse()) {
    const removed = b1 - b0;
    const added = A.slice(a0, a1);

    if (removed > 0 && added.length > 0) {
      const at = found.get(b0);
      if (at === undefined || !inARow(b0, b1, at)) continue;
      splice(N[at].start, N[at + removed - 1].end, after.slice(A[a0].start, A[a1 - 1].end));
      continue;
    }

    const hasLeft = b0 > 0;
    const hasRight = b1 < B.length;
    const left = found.get(b0 - 1);
    const right = found.get(b1);
    if (!hasLeft && !hasRight) continue;
    if ((hasLeft && left === undefined) || (hasRight && right === undefined)) continue;
    const at = hasLeft ? left! + 1 : right! - removed;
    if (at < 0 || !inARow(b0, b1, at)) continue;
    if (hasLeft && hasRight && right !== at + removed) continue;

    if (hasLeft && hasRight) {
      splice(N[left!].end, N[right!].start, after.slice(A[a0 - 1].end, A[a1].start));
    } else if (removed > 0) {
      if (hasLeft) splice(N[left!].end, N[at + removed - 1].end, "");
      else splice(N[at].start, N[right!].start, "");
    } else {
      const from = hasLeft ? at : right! - added.length;
      if (added.every((t, k) => N[from + k]?.key === t.key)) continue;
      if (hasLeft) {
        const gap = added.at(-1)!.text === "\n" ? /^[^\S\n]*/.exec(next.slice(N[left!].end))![0].length : 0;
        splice(N[left!].end, N[left!].end + gap, after.slice(A[a0 - 1].end, A[a1 - 1].end));
      } else {
        splice(N[right!].start, N[right!].start, after.slice(A[a0].start, A[a1].start));
      }
    }
  }
  return out;
}
```
