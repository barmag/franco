// Finds which Franco word each Arabic word came from, by sound and order. For the review command.

export type Match = { franco: string; start: number; end: number; sure: boolean }; // start and end are in the Arabic

type Word = { start: number; end: number; sounds: string[] };

const WORD = /[\p{L}\p{M}\p{N}_'’]+/gu;
const MAX_JOINED = 3;
const JOIN_COST = 0.3;
const SURE = 0.5; // At most this share of the sounds may differ.

// A, W and Y are vowel sounds, which Franco and Arabic often write differently or leave out.
const SOUNDS: Record<string, string> = {
  "3'": "gh", "7'": "kh", "5'": "kh", "6'": "z", "9'": "d", sh: "sh", ch: "sh", kh: "kh", gh: "gh", th: "t", dh: "d",
  "2": "2", "3": "3", "4": "sh", "5": "kh", "6": "t", "7": "7", "8": "gh", "9": "s",
  a: "A", e: "Y", i: "Y", y: "Y", o: "W", u: "W", w: "W",
  b: "b", c: "k", d: "d", f: "f", g: "g", h: "h", j: "g", k: "k", l: "l", m: "m", n: "n", p: "b", q: "2", r: "r",
  s: "s", t: "t", v: "f", x: "k", z: "z",
  ا: "A", أ: "A", إ: "A", آ: "A", ى: "A", ة: "A", و: "W", ي: "Y", ء: "2", ؤ: "2", ئ: "2",
  ب: "b", ت: "t", ث: "t", ج: "g", ح: "7", خ: "kh", د: "d", ذ: "z", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s",
  ض: "d", ط: "t", ظ: "z", ع: "3", غ: "gh", ف: "f", ق: "2", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", پ: "b", ڤ: "f", چ: "g",
};
const LETTER = /[35679]'|sh|ch|kh|gh|th|dh|./gu;

function soundsOf(word: string): string[] {
  if (/^\p{N}+$/u.test(word)) return [...word].map((d) => `#${d}`);
  const out: string[] = [];
  for (const [letter] of word.toLowerCase().replaceAll("’", "'").matchAll(LETTER)) {
    const sound = SOUNDS[letter];
    if (sound && sound !== out.at(-1)) out.push(sound);
  }
  return out;
}

const wordsOf = (text: string): Word[] =>
  [...text.matchAll(WORD)].map((m) => ({ start: m.index, end: m.index + m[0].length, sounds: soundsOf(m[0]) }));

const isVowel = (s: string) => s === "A" || s === "W" || s === "Y";
const weight = (s: string) => (isVowel(s) ? 0.25 : s === "h" ? 0.5 : 1);
const total = (sounds: string[]) => sounds.reduce((sum, s) => sum + weight(s), 0);

function difference(a: string[], b: string[]): number {
  let row = [0];
  for (const s of b) row.push(row.at(-1)! + weight(s));
  for (const s of a) {
    const next = [row[0] + weight(s)];
    b.forEach((t, j) => {
      const swap = s === t ? 0 : Math.max(weight(s), weight(t));
      next.push(Math.min(row[j] + swap, row[j + 1] + weight(s), next[j] + weight(t)));
    });
    row = next;
  }
  return row.at(-1)!;
}

export function matchWords(franco: string, arabic: string): Match[] {
  const F = wordsOf(franco);
  const A = wordsOf(arabic);
  const join = (words: Word[]) => words.flatMap((w) => w.sounds);
  const shapes: [number, number][] = [[1, 1], [1, 0], [0, 1]];
  for (let n = 2; n <= MAX_JOINED; n++) shapes.push([n, 1], [1, n]);

  type Step = { cost: number; f: number; a: number };
  const best: Step[][] = Array.from({ length: F.length + 1 }, () => []);
  for (let i = F.length; i >= 0; i--) {
    for (let j = A.length; j >= 0; j--) {
      let step: Step = { cost: i === F.length && j === A.length ? 0 : Infinity, f: 0, a: 0 };
      for (const [f, a] of shapes) {
        if (i + f > F.length || j + a > A.length) continue;
        const cost =
          difference(join(F.slice(i, i + f)), join(A.slice(j, j + a))) +
          JOIN_COST * Math.max(0, f - 1, a - 1) +
          best[i + f][j + a].cost;
        if (cost < step.cost) step = { cost, f, a };
      }
      best[i][j] = step;
    }
  }

  const matches: Match[] = [];
  for (let i = 0, j = 0; i < F.length || j < A.length; ) {
    const { f, a } = best[i][j];
    if (f > 0 && a > 0) {
      const from = F.slice(i, i + f);
      const to = A.slice(j, j + a);
      const differs = difference(join(from), join(to)) / Math.max(total(join(from)), total(join(to)), 0.25);
      matches.push({
        franco: franco.slice(from[0].start, from.at(-1)!.end),
        start: to[0].start,
        end: to.at(-1)!.end,
        sure: differs <= SURE,
      });
    }
    i += f;
    j += a;
  }
  return matches;
}

// The Franco for the Arabic between start and end. A "?" marks a match that doesn't sound alike.
export function francoFor(matches: Match[], start: number, end: number): string {
  return matches
    .filter((m) => m.start < end && m.end > start)
    .map((m) => (m.sure ? m.franco : `${m.franco}?`))
    .join(" ");
}
