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
  const kept = align(
    B.map((t) => t.text),
    A.map((t) => t.text),
  );
  const found = align(
    B.map((t) => t.key),
    N.map((t) => t.key),
  );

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
