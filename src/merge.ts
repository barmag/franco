import { editDistance } from "../eval/score";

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
  const kept = align(
    B.map((t) => t.text),
    A.map((t) => t.text),
  );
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

const MAX_JOINED = 3;
const JOIN_COST = 1.5; // Joining words has to save more letters than this.

// Splits a change into the word pairs that need the fewest letter changes. Either side of a pair can be
// empty, and one word can pair with a few when it was split or joined.
function pairWords(old: Token[], added: Token[]): [Token[], Token[]][] {
  const letters = (tokens: Token[]) => tokens.flatMap((t) => [...t.key]);
  const shapes: [number, number][] = [[1, 1], [1, 0], [0, 1]];
  for (let n = 2; n <= MAX_JOINED; n++) shapes.push([n, 1], [1, n]);

  type Step = { cost: number; o: number; a: number };
  const best: Step[][] = Array.from({ length: old.length + 1 }, () => []);
  for (let i = old.length; i >= 0; i--) {
    for (let j = added.length; j >= 0; j--) {
      let step: Step = { cost: i === old.length && j === added.length ? 0 : Infinity, o: 0, a: 0 };
      for (const [o, a] of shapes) {
        if (i + o > old.length || j + a > added.length) continue;
        const cost =
          editDistance(letters(old.slice(i, i + o)), letters(added.slice(j, j + a))) +
          JOIN_COST * Math.max(0, o - 1, a - 1) +
          best[i + o][j + a].cost;
        if (cost < step.cost) step = { cost, o, a };
      }
      best[i][j] = step;
    }
  }

  const pairs: [Token[], Token[]][] = [];
  for (let i = 0, j = 0; i < old.length || j < added.length; ) {
    const { o, a } = best[i][j];
    pairs.push([old.slice(i, i + o), added.slice(j, j + a)]);
    i += o;
    j += a;
  }
  return pairs;
}

// beforeAt and afterAt are where each side starts in its text, or -1 when it is empty.
export type WordChange = { before: string; after: string; beforeAt: number; afterAt: number };

// The words that differ, for the review command. An empty side means a word was only added or removed.
export function wordChanges(before: string, after: string): WordChange[] {
  const B = tokenize(before);
  const A = tokenize(after);
  const slice = (text: string, tokens: Token[]) =>
    tokens.length > 0 ? text.slice(tokens[0].start, tokens.at(-1)!.end) : "";
  return changesBetween(B, A)
    .flatMap(({ b0, b1, a0, a1 }) => pairWords(B.slice(b0, b1), A.slice(a0, a1)))
    .map(([old, added]) => ({
      before: slice(before, old),
      after: slice(after, added),
      beforeAt: old[0]?.start ?? -1,
      afterAt: added[0]?.start ?? -1,
    }))
    .filter((c) => c.before !== c.after);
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
    let end = place.at + old.length;

    if (!hasRight && end < N.length && N[end].text !== "\n") {
      const words = dropEndMarks(added);
      if (words.length < added.length && words.length === 0) {
        if (old.length === 0) continue;
        place = findBest(N, old, B, b0, b1, true);
        if (place.at < 0 || place.tie) continue;
        end = place.at + old.length;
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
      splices.push(
        hasLeft
          ? { start: N[at - 1].end, end: N[end - 1].end, text: "" }
          : { start: N[at].start, end: N[end].start, text: "" },
      );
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
