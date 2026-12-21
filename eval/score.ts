export function norm(t: string): string[] {
  const s = t
    .replaceAll("<|END_OF_TURN_TOKEN|>", "")
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0640\u200e\u200f]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replaceAll("ى", "ي")
    .replaceAll("ة", "ه")
    .replaceAll("’", "'")
    .replace(/[^\p{L}\p{N}_\s']/gu, " ")
    .replace(/(^|\s)(ال|لل|بت|و|ف)\s+(?=[a-z0-9]|\S)/g, "$1$2")
    .trim();
  return s ? s.split(/\s+/) : [];
}

export function editDistance(a: string[], b: string[]): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const prev = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] !== b[j - 1] ? 1 : 0));
      p = prev;
    }
  }
  return d[b.length];
}

export function scoreAnswer(answer: string, refs: string): { errors: number; words: number } {
  const h = norm(answer);
  let bestErrors = Infinity;
  let bestWords = Infinity;
  for (const r of refs.split("|")) {
    const rn = norm(r);
    const e = editDistance(rn, h);
    const w = rn.length;
    if (e < bestErrors || (e === bestErrors && w < bestWords)) {
      bestErrors = e;
      bestWords = w;
    }
  }
  return { errors: bestErrors, words: bestWords };
}
