# Keep edits when the Franco changes

Status: the first version is built, in PR #3. **Four fixes from its review are ready to build.** Date: 2026-12-21. Written for another model to build, so it includes the tests.

Read `AGENTS.md` and `2026-12-21-fix-a-word-design.md` first. This replaces one rule in that design: "Changing the Franco converts the whole message again and replaces your edits."

## The four fixes to build

The first version could put an edit in the wrong place. All four were seen with the real model:

| Problem | You did | You got | The fix |
|---|---|---|---|
| End punctuation gets stuck mid-sentence | Added `؟` to ازيك عامل ايه, then typed more | ازيك عامل ايه؟ انت والعيال؟ | An added end mark is dropped when the sentence goes on |
| An added word carries into a different message | Added مش to أنا رايح البيت, then changed the Franco to `ana ray7 el shoghl bokra…` | أنا مش رايح الشغل بكرة, the opposite meaning | An edit is merged only while its original Franco is still there in full |
| A repeated word gets the wrong fix | Changed هو to هي, then added `howa 2al` in front | هي قال هو: the wrong one changed | The place with the most matching text around it is used |
| Respelling a fixed word doesn't replace it | Fixed `el9eed` to الصيد, then changed it to `el2eed` | Still الصيد | Same as the second fix |

The rest of this file describes the finished behaviour with the fixes in. "Build it in this order" lists what to change.

## Why

You fix a word in the Arabic, then add to the Franco, and the fix is gone. You have to fix the same word again after every change.

## What you get

| You do | You get |
|---|---|
| Fix القيد to الصيد, then add `ya 3am` to the Franco | الصيد في الماية العكرة يا عم |
| Change the Franco of the word you fixed (`el9eed` to `elsamak`) | That word is converted fresh: السمك |
| Add or remove words in the Arabic, then add to the Franco | Your added words stay, and your removed words stay out |
| Add `؟`, `?`, `!`, `.` or `…` at the end, then type more Franco | The mark goes, because the sentence isn't over. It stays if you continue on a new line. Commas and emoji always stay |
| Change part of the Franco you had already converted | Fixed words usually stay, because the model still sees your corrected version. Words you added or removed don't |
| Change the Franco back to what it was | Your edited Arabic, exactly, with no wait |
| Clear the Franco, or delete all the Arabic and then change the Franco | A fresh start, with all edits forgotten |
| Close the box | Edits are forgotten. Nothing is saved (since then, `Enter` saves the message and its edits to a local log: see `2026-12-26-message-log-design.md`) |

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

### `src/merge.ts`

```ts
export function mergeEdit(before: string, after: string, next: string): string
export function containsWords(text: string, part: string): boolean
```

Both are pure functions with no imports. `mergeEdit` applies the change from `before` to `after` onto `next`:

1. **Split into tokens**, keeping their positions: a run of `[\p{L}\p{M}\p{N}_]`, a single line break, or any other single character that isn't a space. Punctuation must be separate, so القلعة still matches القلعة،.
2. **Find the changes:** a longest-common-subsequence diff of `before` and `after`, comparing tokens exactly. Each change replaces, adds or removes tokens.
3. **Find the place for each change in `next`:** look at every spot where the old tokens appear. Ignore combining marks (`\p{M}`), because the model sometimes adds a shadda the second time. Count how many tokens in a row match `before` to the left and to the right, and take the spot with the highest total.
4. **Apply the changes by position**, last to first. All other text and spacing in `next` stays as it is.

Skip the change when any of these is true:

| Case | Skip when |
|---|---|
| Any change | Two spots have the same highest total, so it isn't clear which one is meant |
| Replaced words | No word beside them matches. If `before` was only those words, this doesn't apply |
| Added or removed words | A word beside them doesn't match. At the start or end of `before`, only the one side that exists has to match |
| Anything that adds words | The new words are already in `next`, in a spot that matches at least as well as the old words' spot |

**End marks:** `.` `?` `؟` `!` `…`. If a change is at the very end of `before`, drop the end marks from the end of what it adds, unless `next` ends there too or has a line break right after.

Spacing around added or removed words comes from `after`. An added line break doesn't leave a space at the start of the next line.

`containsWords` splits both texts into the same tokens and checks that all of `part` appears in `text`, in a row. End marks at the end of `part` don't count, so `enta fein?` is still found in `enta fein delwa2ty?`.

### `src/session.ts`

```ts
convert: (text: string, signal: AbortSignal, example?: [string, string]) => Promise<string>
```

`Session` keeps a list of remembered edits, each `{ franco, before, after }`.

- **`before` is what the box showed** when that conversion became ready, with earlier edits already merged in. It is not the model's raw answer. This is what lets a later edit reverse an earlier one.
- **Remember an edit when the Franco changes**, not on each key press: in `setText`, if a result was ready and the Arabic differs from `before`. `edit()` stays as it is.
- **Forget them all** if the Arabic is blank at that moment, or the new Franco is blank.
- **Changing back:** if the new Franco equals the `franco` of the most recent edit, take that edit off the list and show its `after` as ready at once, with no conversion. Keep its `before`, so the edit is remembered again at the next change.
- **Converting:** pass `[franco, after]` of the most recent edit as `example`. Then run the answer through `mergeEdit`, oldest edit first, for each remembered edit where `containsWords(newFranco, edit.franco)` is true. The result is what the box shows and what Enter copies, including an Enter that was waiting.
- **Skipped edits stay on the list**, so they work again if their Franco comes back. The example is sent either way.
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

The first version is already on the branch, with 75 unit tests passing. For the four fixes:

1. **Tests first.** Replace `test/merge.test.ts` and add the three new session tests below. Expected: they fail, because `containsWords` doesn't exist yet.
2. **`src/merge.ts` and `src/session.ts`.** Rewrite how `mergeEdit` finds its place, add `containsWords`, and skip edits in `Session` as described above. `Session` needs nothing else. Expected: 101 unit tests pass, the type check is clean, and both window checks pass. Commit the tests and code together.
3. **Docs.** See the end of this file.

`src/convert.ts`, `src/main.ts` and `linux/window-check.sh` don't change this time.

Fast checks: `bun test & bun run check & wait`. Window checks: `bun run build`, then start `linux/window-check.sh e2e` and `linux/window-check.sh` together, once each.

- **Don't run anything else that uses the model during `e2e`.** The server answers one request at a time, and the runs have time limits.
- **Don't run more sessions than that at once.** The `focus franco: 5/5` check depends on timing. It fell to 3 of 5 with about ten sessions running, and was 11 of 11 when quiet, with and without this change. If it fails, run the standard check again by itself before looking for a bug.

## Tests

The code in the appendix passed all 101 unit tests, the type check and the full `e2e` set below. With the real model it fixed all four problems, still kept the edit in all 8 cases above, and didn't carry an added مش into any of 4 different messages. In 5 more cases where part of the original Franco changed, the fixed word stayed each time. If a test fails, suspect the code before the test.

### `test/merge.test.ts`

Replace the whole file. New: the 15 cases from "added question mark, message goes on" to "can't tell which one", and the 8 `containsWords` cases at the end.

```ts
import { expect, test } from "bun:test";
import { containsWords, mergeEdit } from "../src/merge";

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
  ["added question mark, message goes on", "انت فين", "انت فين؟", "انت فين دلوقتي؟", "انت فين دلوقتي؟"],
  ["added question mark, message still ends there", "انت فين", "انت فين؟", "يا عم انت فين", "يا عم انت فين؟"],
  ["added question mark, next line follows", "انت فين", "انت فين؟", "انت فين\nانا هنا", "انت فين؟\nانا هنا"],
  ["added full stop, message goes on", "تمام", "تمام.", "تمام، ماشي", "تمام، ماشي"],
  ["fixed word with a full stop, message goes on", "رحت القلعة", "رحت الصيدلية.", "رحت القلعة، وبعدين نمت", "رحت الصيدلية، وبعدين نمت"],
  ["added words with a full stop, message goes on", "خد بالك", "خد بالك يا حبيبي.", "خد بالك من نفسك", "خد بالك يا حبيبي من نفسك"],
  ["added comma stays", "تمام", "تمام،", "تمام ماشي", "تمام، ماشي"],
  ["added emoji stays", "تمام", "تمام 😂", "تمام ماشي", "تمام 😂 ماشي"],
  ["same word earlier in the new text", "هو جاي", "هي جاي", "هو قال هو جاي", "هو قال هي جاي"],
  ["removed word also appears earlier", "مش رايح", "رايح", "مش عارف بس مش رايح", "مش عارف بس رايح"],
  ["old word used on purpose later", "انا بحب القيد", "انا بحب الصيد", "انا بحب الصيد مش القيد", "انا بحب الصيد مش القيد"],
  ["old word used on purpose later, same neighbour", "انا بحب القيد", "انا بحب الصيد", "انا بحب الصيد و بحب القيد", "انا بحب الصيد و بحب القيد"],
  ["one-word message, both words wanted", "القيد", "الصيد", "الصيد مش القيد", "الصيد مش القيد"],
  ["old word somewhere unrelated", "رحت البيت", "رحت الشغل", "مش في البيت، رحت النادي", "مش في البيت، رحت النادي"],
  ["can't tell which one", "تمام", "تمام يا عم", "تمام تمام", "تمام تمام"],
  ["nothing in common", "القيد حلو", "الصيد حلو", "صباح الخير", "صباح الخير"],
];
for (const [name, before, after, next, want] of cases) {
  test(name, () => expect(mergeEdit(before, after, next)).toBe(want));
}

test("a 900-word message merges quickly", () => {
  const w = Array.from({ length: 900 }, (_, i) => `كلمة${i % 50}`);
  const after = w.with(450, "تصليح");
  const t0 = performance.now();
  expect(mergeEdit(w.join(" "), after.join(" "), [...w, "كمان"].join(" "))).toBe([...after, "كمان"].join(" "));
  expect(performance.now() - t0).toBeLessThan(200);
});

const contained: [name: string, text: string, part: string, want: boolean][] = [
  ["text added after", "el9eed fel maya ya 3am", "el9eed fel maya", true],
  ["text added before", "ya 3am el9eed", "el9eed", true],
  ["punctuation added right after", "5od balak, ana hena", "5od balak", true],
  ["end mark moved along", "enta fein delwa2ty?", "enta fein?", true],
  ["a word respelled", "el2eed", "el9eed", false],
  ["a word put in between", "el9eed fe el maya", "el9eed el maya", false],
  ["only part of a word", "el9eedeya", "el9eed", false],
  ["a different message", "ana ray7 el shoghl", "ana ray7 el beit", false],
];
for (const [name, text, part, want] of contained) test(`containsWords: ${name}`, () => expect(containsWords(text, part)).toBe(want));
```

### `test/session.test.ts`

The tests from the first version stay. Add these three at the end:

```ts
test("respelling a fixed word drops the fix", async () => {
  const h = makeHarness();
  h.session.setText("el9eed");
  h.session.convertNow();
  h.calls[0].resolve("القيد");
  await h.flush();
  h.session.edit("الصيد");
  h.session.setText("el2eed");
  h.session.convertNow();
  expect(h.calls[1].example).toEqual(["el9eed", "الصيد"]);
  h.calls[1].resolve("القيد");
  await h.flush();
  expect(await h.session.take()).toBe("القيد");
});

test("an added word does not carry into a different message", async () => {
  const h = makeHarness();
  h.session.setText("ana ray7 el beit");
  h.session.convertNow();
  h.calls[0].resolve("أنا رايح البيت");
  await h.flush();
  h.session.edit("أنا مش رايح البيت");
  h.session.setText("ana ray7 el shoghl bokra");
  h.session.convertNow();
  h.calls[1].resolve("أنا رايح الشغل بكرة");
  await h.flush();
  expect(await h.session.take()).toBe("أنا رايح الشغل بكرة");
});

test("an edit that was skipped is used again once its Franco is back", async () => {
  const h = await fixedHarness();
  h.session.setText("b");
  h.session.convertNow();
  h.calls[1].resolve("القيد حلو");
  await h.flush();
  expect(await h.session.take()).toBe("القيد حلو");
  h.session.setText("a c");
  h.session.convertNow();
  h.calls[2].resolve("القيد حلو ده");
  await h.flush();
  expect(await h.session.take()).toBe("الصيد حلو ده");
});
```

### Already on the branch

`test/convert.test.ts` and the `e2e-keep` run in `linux/window-check.sh` were added with the first version. They must still pass.

## Check by hand

Ask the user to try these in the real popup:

- Fix a word, then keep typing in the Franco with a few pauses. The fix stays.
- Fix a word, change the Franco, then undo with Ctrl+Z. The edited Arabic comes back at once.
- Fix two words at different times, then add more Franco. Both stay.
- Add `؟` at the end of the Arabic, then type more Franco. No mark is left in the middle.
- Add مش to a message, select all the Franco and type a different message. The مش is gone.

## Not included

- Remembering corrections after the box closes.
- The `9` problem, which is still a separate fix.
- Showing which words were kept, or warning when an edit was dropped.
- The smaller points from the PR #3 review: Ctrl+Z reaching the Arabic, clicking an already selected word, Tab into the read-only Arabic, late keyboard opening, very long pasted Arabic, edits typed during a failed copy, screen readers, spacing-only edits, and added words doubling when the model puts a comma before them.

## Docs to update

- `README.md`: in the "Click a word in the Arabic" line, replace the last sentence with "Adding to the Franco afterwards keeps your changes. If you change the part you already converted, fixed words usually stay, but words you added or removed don't".

`AGENTS.md` and `2026-12-21-fix-a-word-design.md` were updated with the first version and are still right.

## Who decided what

**The user decided:** edits should survive a change to the Franco. They saw the two ways of doing it and the main rules in "What you get", then asked for this spec. After the PR #3 review they asked for the four fixes.

**Decided while writing, open to change:**

- Deleting all the Arabic and then changing the Franco is a fresh start.
- Added and removed words need the words on both sides to still be there.
- An added end mark is dropped even if you meant to start a new sentence on the same line. A missing full stop is easier to live with than a question mark in the wrong place.
- Commas and emoji are kept, because they are normal in the middle of a message.
- If you change part of the original Franco, words you added or removed are lost. That is what keeps مش out of a different message.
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

const END_MARK = /^[.?!؟…]$/u;

function dropEndMarks(tokens: Token[]): Token[] {
  let end = tokens.length;
  while (end > 0 && END_MARK.test(tokens[end - 1].text)) end--;
  return tokens.slice(0, end);
}

// Is `part` still in `text`, word for word? End marks at the end of `part` don't count.
export function containsWords(text: string, part: string): boolean {
  const T = tokenize(text);
  const P = dropEndMarks(tokenize(part));
  if (P.length === 0) return false;
  return T.some((_, i) => P.every((p, k) => T[i + k]?.text === p.text));
}

type Change = { b0: number; b1: number; a0: number; a1: number }; // before[b0, b1) became after[a0, a1)

function changesBetween(B: Token[], A: Token[]): Change[] {
  const kept = align(B.map((t) => t.text), A.map((t) => t.text));
  const changes: Change[] = [];
  let b = 0;
  let a = 0;
  for (const [bi, ai] of [...kept, [B.length, A.length] as const]) {
    if (bi > b || ai > a) changes.push({ b0: b, b1: bi, a0: a, a1: ai });
    b = bi + 1;
    a = ai + 1;
  }
  return changes;
}

// Where `words` sit in N with the most matching text around them, compared with before[..b0) and before[b1..).
function findBest(N: Token[], words: Token[], B: Token[], b0: number, b1: number, needBoth: boolean) {
  let best = { at: -1, score: -1, tie: false };
  for (let at = 0; at + words.length <= N.length; at++) {
    if (!words.every((w, k) => N[at + k].key === w.key)) continue;
    const end = at + words.length;
    let left = 0;
    while (left < b0 && left < at && B[b0 - 1 - left].key === N[at - 1 - left].key) left++;
    let right = 0;
    while (b1 + right < B.length && end + right < N.length && B[b1 + right].key === N[end + right].key) right++;
    const leftOk = b0 === 0 || left > 0;
    const rightOk = b1 === B.length || right > 0;
    const alone = b0 === 0 && b1 === B.length;
    if (needBoth ? !(leftOk && rightOk) : !(alone || left > 0 || right > 0)) continue;
    const score = left + right;
    if (score > best.score) best = { at, score, tie: false };
    else if (score === best.score) best.tie = true;
  }
  return best;
}

export function mergeEdit(before: string, after: string, next: string): string {
  const B = tokenize(before);
  const A = tokenize(after);
  const N = tokenize(next);
  const splices: { start: number; end: number; text: string }[] = [];

  for (const { b0, b1, a0, a1 } of changesBetween(B, A)) {
    const hasLeft = b0 > 0;
    const hasRight = b1 < B.length;
    const old = B.slice(b0, b1);
    let added = A.slice(a0, a1);
    if (old.length === 0 && !hasLeft && !hasRight) continue;

    let place = findBest(N, old, B, b0, b1, old.length === 0 || added.length === 0);
    if (place.at < 0 || place.tie) continue;
    const end = place.at + old.length;

    if (!hasRight && end < N.length && N[end].text !== "\n") {
      const words = dropEndMarks(added);
      if (words.length < added.length && words.length === 0) {
        if (old.length === 0) continue;
        place = findBest(N, old, B, b0, b1, true);
        if (place.at < 0 || place.tie) continue;
      }
      added = words;
    }
    // Already there, at least as well placed as the old words.
    if (added.length > 0 && findBest(N, added, B, b0, b1, old.length === 0).score >= place.score) continue;

    const at = place.at;
    if (old.length > 0 && added.length > 0) {
      splices.push({ start: N[at].start, end: N[end - 1].end, text: after.slice(added[0].start, added.at(-1)!.end) });
    } else if (hasLeft && hasRight) {
      splices.push({ start: N[at - 1].end, end: N[end].start, text: after.slice(A[a0 - 1].end, A[a1].start) });
    } else if (added.length === 0) {
      splices.push(hasLeft ? { start: N[at - 1].end, end: N[end - 1].end, text: "" } : { start: N[at].start, end: N[end].start, text: "" });
    } else if (hasLeft) {
      const from = N[at - 1].end;
      const gap = added.at(-1)!.text === "\n" ? /^[^\S\n]*/.exec(next.slice(from))![0].length : 0;
      splices.push({ start: from, end: from + gap, text: after.slice(A[a0 - 1].end, added.at(-1)!.end) });
    } else {
      splices.push({ start: N[at].start, end: N[at].start, text: after.slice(added[0].start, A[a1].start) });
    }
  }

  let out = next;
  let limit = next.length + 1;
  for (const s of splices.sort((x, y) => y.start - x.start)) {
    if (s.end > limit) continue;
    out = out.slice(0, s.start) + s.text + out.slice(s.end);
    limit = s.start;
  }
  return out;
}
```
