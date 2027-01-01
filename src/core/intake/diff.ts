export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
}

/** Above this many table cells the diff falls back to delete-all then add-all. */
const MAX_CELLS = 4_000_000;

function split(text: string): string[] {
  return text === "" ? [] : text.split("\n");
}

/**
 * A line diff by longest common subsequence. Notes are short, so the table is small; a pair of
 * very large unlike texts degrades to a full replacement instead of using the memory.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head: DiffLine[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const tail: DiffLine[] = a.slice(endA).map((text) => ({ kind: "same", text }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    return [
      ...head,
      ...midA.map((text): DiffLine => ({ kind: "del", text })),
      ...midB.map((text): DiffLine => ({ kind: "add", text })),
      ...tail,
    ];
  }
  // lcs[i][j]: length of the longest common subsequence of midA[i..] and midB[j..].
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  const at = (i: number, j: number): number => lcs[i]?.[j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = lcs[i];
      if (!row) continue;
      row[j] = midA[i] === midB[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const mid: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      mid.push({ kind: "same", text: midA[i] ?? "" });
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      mid.push({ kind: "del", text: midA[i] ?? "" });
      i++;
    } else {
      mid.push({ kind: "add", text: midB[j] ?? "" });
      j++;
    }
  }
  for (; i < n; i++) mid.push({ kind: "del", text: midA[i] ?? "" });
  for (; j < m; j++) mid.push({ kind: "add", text: midB[j] ?? "" });
  return [...head, ...mid, ...tail];
}
