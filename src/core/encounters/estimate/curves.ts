/** The challenge ratings of the SRD ladder, in order: 0, 1/8, 1/4, 1/2, then 1 to 30. */
export const CR_LADDER: readonly number[] = [
  0,
  0.125,
  0.25,
  0.5,
  ...Array.from({ length: 30 }, (_, i) => i + 1),
];

const LAST = CR_LADDER.length - 1;

/** The expectation at a CR, interpolated between ladder steps. `log` interpolates in log space. */
export function valueAt(table: readonly number[], cr: number, log = false): number {
  if (!(cr > 0)) return table[0] ?? 0;
  if (cr >= 30) return table[LAST] ?? 0;
  let i = 0;
  while (i < LAST - 1 && (CR_LADDER[i + 1] ?? 30) <= cr) i++;
  const [c0, c1] = [CR_LADDER[i] ?? 0, CR_LADDER[i + 1] ?? 30];
  const [v0, v1] = [table[i] ?? 0, table[i + 1] ?? 0];
  const t = (cr - c0) / (c1 - c0);
  if (log && v0 > 0 && v1 > 0) return Math.exp(Math.log(v0) + t * (Math.log(v1) - Math.log(v0)));
  return v0 + t * (v1 - v0);
}

/**
 * The CR whose expectation is `value`, interpolated between ladder steps and clamped to 0 and 30.
 * The table must not decrease. A value that is not a finite positive number gives 0.
 *
 * A fitted table can be flat for several CRs. The inverse treats the first CR of a flat stretch as
 * the knot, and interpolates from there to the first CR of the next higher value, so a flat stretch
 * never makes the answer jump. The value of a flat top is the first CR of that top stretch, and
 * anything above it is 30.
 */
export function invert(table: readonly number[], value: number, log = false): number {
  if (value === Number.POSITIVE_INFINITY) return 30;
  if (!Number.isFinite(value) || value <= 0) return 0;
  const first = table[0] ?? 0;
  if (value <= first) return 0;
  const topValue = table[LAST] ?? 0;
  const knots: number[] = [0];
  for (let i = 1; i <= LAST; i++) if ((table[i] ?? 0) > (table[i - 1] ?? 0)) knots.push(i);
  if (value > topValue) return 30;
  const topKnot = knots[knots.length - 1] ?? LAST;
  if (value === topValue) return CR_LADDER[topKnot] ?? 30;
  let k = 0;
  while (k < knots.length - 2 && (table[knots[k + 1] ?? 0] ?? 0) <= value) k++;
  const [a, n] = [knots[k] ?? 0, knots[k + 1] ?? LAST];
  const [v0, v1] = [table[a] ?? 0, table[n] ?? 0];
  const [c0, c1] = [CR_LADDER[a] ?? 0, CR_LADDER[n] ?? 30];
  const t =
    log && v0 > 0 && v1 > 0
      ? (Math.log(value) - Math.log(v0)) / (Math.log(v1) - Math.log(v0))
      : (value - v0) / (v1 - v0);
  return c0 + t * (c1 - c0);
}

/** The chance a d20 roll with `bonus` meets `ac`: 5% at the least, 95% at the most. */
export function hit(bonus: number, ac: number): number {
  return Math.min(0.95, Math.max(0.05, (21 + bonus - ac) / 20));
}

/** The nearest CR on the ladder; a tie goes up, since a missed threat costs more than a spare one. A value that is not a number gives 0. */
export function snapToLadder(cr: number): number {
  if (!Number.isFinite(cr)) return 0;
  let best = CR_LADDER[0] ?? 0;
  for (const step of CR_LADDER) if (Math.abs(step - cr) <= Math.abs(best - cr)) best = step;
  return best;
}
