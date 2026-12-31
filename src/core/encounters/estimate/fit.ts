import { CR_LADDER, valueAt } from "./curves";

/** Per-CR expectations, one value per `CR_LADDER` step. */
export interface CrTables {
  hp: number[];
  ac: number[];
  toHit: number[];
  dc: number[];
  /** Damage per round over three rounds, with legendary actions, every attack assumed to hit. */
  dpr: number[];
}

/** One creature's measured numbers. A missing or non-positive value is left out of that table. */
export interface FitRow {
  cr: number;
  hp?: number;
  ac?: number;
  toHit?: number;
  dc?: number;
  dpr?: number;
}

type Key = keyof CrTables;
/** `log` tables grow by a ratio, so they are interpolated in log space. */
const KEYS: { key: Key; log: boolean; min: number }[] = [
  { key: "hp", log: true, min: 0 },
  { key: "ac", log: false, min: 0 },
  { key: "toHit", log: false, min: Number.NEGATIVE_INFINITY },
  { key: "dc", log: false, min: 0 },
  { key: "dpr", log: true, min: 0 },
];

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

interface Point {
  index: number;
  value: number;
  weight: number;
}

/** Pool adjacent violators: the closest non-decreasing sequence, weighted by creature count. */
function monotone(points: Point[]): Point[] {
  const blocks: { value: number; weight: number; members: Point[] }[] = [];
  for (const p of points) {
    blocks.push({ value: p.value, weight: p.weight, members: [p] });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (!a || !b || a.value <= b.value) break;
      const weight = a.weight + b.weight;
      blocks.splice(-2, 2, {
        value: (a.value * a.weight + b.value * b.weight) / weight,
        weight,
        members: [...a.members, ...b.members],
      });
    }
  }
  return blocks.flatMap((b) => b.members.map((m) => ({ ...m, value: b.value })));
}

function fitOne(rows: readonly FitRow[], key: Key, log: boolean, min: number): number[] {
  const byIndex = new Map<number, number[]>();
  for (const r of rows) {
    const v = r[key];
    const i = CR_LADDER.indexOf(r.cr);
    if (i < 0 || typeof v !== "number" || !Number.isFinite(v) || v <= min) continue;
    byIndex.set(i, [...(byIndex.get(i) ?? []), v]);
  }
  const points = monotone(
    [...byIndex.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, values]) => ({ index, value: median(values), weight: values.length })),
  );
  const out: number[] = [];
  if (points.length === 0) {
    for (let i = 0; i < CR_LADDER.length; i++) out.push(log ? 1.05 ** i : 0);
    return out;
  }
  // Interpolate between known points on a fine table, so `valueAt` can do the work.
  const known = CR_LADDER.map(() => Number.NaN);
  for (const p of points) known[p.index] = p.value;
  for (let i = 0; i < CR_LADDER.length; i++) {
    const v = known[i];
    if (v !== undefined && !Number.isNaN(v)) {
      out.push(v);
      continue;
    }
    const lo = [...points].reverse().find((p) => p.index < i);
    const hi = points.find((p) => p.index > i);
    if (!lo || !hi) {
      out.push((lo ?? hi)?.value ?? 0);
      continue;
    }
    if (lo.value === hi.value) {
      out.push(lo.value);
      continue;
    }
    const pair = [lo.value, hi.value];
    const crLo = CR_LADDER[lo.index] ?? 0;
    const crHi = CR_LADDER[hi.index] ?? 30;
    const t = ((CR_LADDER[i] ?? 0) - crLo) / (crHi - crLo);
    out.push(
      log && lo.value > 0 && hi.value > 0
        ? Math.exp(Math.log(lo.value) + t * (Math.log(hi.value) - Math.log(lo.value)))
        : (pair[0] ?? 0) + t * ((pair[1] ?? 0) - (pair[0] ?? 0)),
    );
  }
  return out;
}

/** Fit the five per-CR tables from measured creatures. Never throws. */
export function fitTables(rows: readonly FitRow[]): CrTables {
  const tables = {} as CrTables;
  for (const { key, log, min } of KEYS) tables[key] = fitOne(rows, key, log, min);
  return tables;
}

export { valueAt };
