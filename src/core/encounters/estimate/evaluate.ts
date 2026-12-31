import { CR_LADDER } from "./curves";
import { fitTables, type CrTables, type FitRow } from "./fit";
import { estimateFromFeatures, type Features, type Model } from "./model";

/** One SRD creature: its published CR and the numbers read from its stat block. */
export interface SrdRecord {
  name: string;
  cr: number;
  /** The CR the published "XP in lair" corresponds to, for creatures that have one. */
  lairCr?: number;
  features: Features;
}

/** The damage type shares: how often each type appears among the damaging actions in the records. */
export function damageTypeWeights(types: readonly (readonly string[])[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const action of types) for (const t of new Set(action)) counts[t] = (counts[t] ?? 0) + 1;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const weights: Record<string, number> = {};
  if (total === 0) return weights;
  for (const [t, n] of Object.entries(counts)) weights[t] = n / total;
  return weights;
}

/** The rows to fit tables from. Offensive damage includes legendary actions, as the estimate does. */
export function fitRows(records: readonly SrdRecord[]): FitRow[] {
  return records.map((r) => {
    const f = r.features;
    const row: FitRow = { cr: r.cr };
    if (f.hp !== undefined) row.hp = f.hp;
    if (f.ac !== undefined) row.ac = f.ac;
    if (f.toHit !== undefined) row.toHit = f.toHit;
    if (f.dc !== undefined) row.dc = f.dc;
    if (f.dpr !== undefined) row.dpr = f.dpr + f.legendaryDpr;
    return row;
  });
}

/** How many ladder steps apart two CRs are. */
export function ladderSteps(a: number, b: number): number {
  return Math.abs(CR_LADDER.indexOf(a) - CR_LADDER.indexOf(b));
}

export interface Comparison {
  name: string;
  published: number;
  estimated: number;
  defensive?: number;
  offensive?: number;
  steps: number;
}

export interface Accuracy {
  count: number;
  withinSteps: { 0: number; 1: number; 2: number; 3: number };
  meanSteps: number;
  /** Mean of (estimated - published) in ladder steps; below 0 means the estimates run low. */
  bias: number;
}

export function summarize(rows: readonly Comparison[]): Accuracy {
  const within = { 0: 0, 1: 0, 2: 0, 3: 0 };
  let sum = 0;
  let bias = 0;
  for (const r of rows) {
    sum += r.steps;
    bias += CR_LADDER.indexOf(r.estimated) - CR_LADDER.indexOf(r.published);
    for (const k of [0, 1, 2, 3] as const) if (r.steps <= k) within[k]++;
  }
  const n = rows.length || 1;
  return { count: rows.length, withinSteps: within, meanSteps: sum / n, bias: bias / n };
}

/** Model fitted from `records`. */
export function fitModel(
  records: readonly SrdRecord[],
  actionTypes: readonly (readonly string[])[],
): Model {
  const tables: CrTables = fitTables(fitRows(records));
  return { tables, weights: damageTypeWeights(actionTypes) };
}

export function compare(record: SrdRecord, model: Model): Comparison | undefined {
  const e = estimateFromFeatures(record.features, model);
  if (e.cr === undefined) return undefined;
  const c: Comparison = {
    name: record.name,
    published: record.cr,
    estimated: e.cr,
    steps: ladderSteps(e.cr, record.cr),
  };
  if (e.defensiveCr !== undefined) c.defensive = e.defensiveCr;
  if (e.offensiveCr !== undefined) c.offensive = e.offensiveCr;
  return c;
}

/**
 * Each creature estimated with tables fitted without it, so the accuracy is out of sample.
 * `actionTypes` maps a record name to the damage types of its actions, for the type weights.
 */
export function leaveOneOut(
  records: readonly SrdRecord[],
  actionTypes: ReadonlyMap<string, readonly (readonly string[])[]>,
): Comparison[] {
  const out: Comparison[] = [];
  for (const r of records) {
    const rest = records.filter((x) => x !== r);
    const types = rest.flatMap((x) => actionTypes.get(x.name) ?? []);
    const c = compare(r, fitModel(rest, types));
    if (c) out.push(c);
  }
  return out;
}
