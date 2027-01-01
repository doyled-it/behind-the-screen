/** Reads stat block actions (2014 and 2024 wording) into numbers. Never throws. */

export interface ActionEntry {
  name: string;
  desc: string;
}

export type Usage =
  { kind: "at-will" } | { kind: "recharge"; min: number } | { kind: "limited"; perDay: number };

export interface ParsedAction {
  name: string;
  kind: "attack" | "save" | "other";
  toHit?: number;
  dc?: number;
  damage: number;
  types: string[];
  usage: Usage;
  area: boolean;
  cost?: number;
}

const MINUS = /[\u2212\u2013]/g;

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function parseUsage(name: string): Usage {
  const rech = /Recharge\s*(\d)/i.exec(name);
  if (rech) return { kind: "recharge", min: Number(rech[1]) };
  const lim = /(\d+)\s*\/\s*(?:Day|Short Rest|Long Rest|Short or Long Rest)/i.exec(name);
  if (lim) return { kind: "limited", perDay: Number(lim[1]) };
  if (/Recharge after a (?:Short|Long)/i.test(name)) return { kind: "limited", perDay: 1 };
  return { kind: "at-will" };
}

/** The first sentence after the effect marker ("Hit:", "Failure:"), or of the whole text. */
function effectSentence(desc: string): string {
  const marker = /(?:\bHit:|\bFailure(?: or Success)?:)\s*/i.exec(desc);
  const body = marker ? desc.slice(marker.index + marker[0].length) : desc;
  const end = /\.\s+(?=[A-Z])/.exec(body);
  return end ? body.slice(0, end.index) : body;
}

const DAMAGE = /(\d+)(?:\s*\([^)]*\))?\s+([A-Za-z]+)\s+damage/g;

function readDamage(sentence: string): { damage: number; types: string[] } {
  let damage = 0;
  const types: string[] = [];
  const matches = [...sentence.matchAll(DAMAGE)];
  let prevEnd = 0;
  matches.forEach((m, i) => {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const lead = sentence.slice(prevEnd, start);
    const nextStart =
      i + 1 < matches.length ? (matches[i + 1]?.index ?? sentence.length) : sentence.length;
    const tail = sentence.slice(end, nextStart);
    prevEnd = end;
    if (/\b(?:if|while|when|unless)\b/i.test(lead) || /\b(?:if|while|when|unless)\b/i.test(tail))
      return;
    damage += Number(m[1]);
    types.push((m[2] ?? "").toLowerCase());
  });
  return { damage, types };
}

export function parseAction(entry: ActionEntry): ParsedAction {
  const name = text(entry?.name);
  const desc = text(entry?.desc).replace(MINUS, "-");
  const usage = parseUsage(name);
  const costMatch = /Costs?\s+(\d+)\s+(?:Legendary\s+)?Actions?/i.exec(name);
  const base: ParsedAction = { name, kind: "other", damage: 0, types: [], usage, area: false };
  if (costMatch) base.cost = Math.max(1, Number(costMatch[1]));

  const attack =
    /Attack(?: Roll)?:\s*([+-]\d+)/i.exec(desc) ??
    /([+-]\d+)\s+to hit,\s*(?:reach|range)/i.exec(desc);
  const dc = /\bDC\s*(\d+)/i.exec(desc);
  const isSave = dc !== null && /saving throw/i.test(desc);
  if (!attack && !isSave) return base;

  const { damage, types } = readDamage(effectSentence(desc));
  if (attack) return { ...base, kind: "attack", toHit: Number(attack[1]), damage, types };
  const area =
    /\b(?:Cone|Line|Sphere|Cube|Cylinder|Emanation)\b/i.test(desc) ||
    /\beach creature\b/i.test(desc);
  return { ...base, kind: "save", dc: Number(dc?.[1]), damage, types, area };
}

export interface RoundPlan {
  rounds: [number, number, number];
  dpr: number;
  attackDpr: number;
  saveDpr: number;
  toHit?: number;
  dc?: number;
  assumptions: string[];
}

const WORD_COUNTS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
};
const COUNT = "(one|two|three|four|five|six|seven|eight|\\d+)";

function countOf(token: string): number {
  const t = token.toLowerCase();
  return WORD_COUNTS[t] ?? Number(t);
}

function baseName(name: string): string {
  return name.replace(/\s*\(.*$/, "").trim();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extraction can split "Hit: 5 (1d6 + 2)\nPiercing damage" into two entries, the second named
 * "Piercing damage". Join such an entry back onto the one before it.
 */
export function rejoinSplitEntries(entries: ActionEntry[]): ActionEntry[] {
  const out: ActionEntry[] = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    const name = text(e?.name);
    const prev = out[out.length - 1];
    if (
      prev &&
      /^[A-Za-z]+ damage$/i.test(name.trim()) &&
      /\d\s*(?:\([^)]*\))?\s*$/.test(text(prev.desc))
    ) {
      out[out.length - 1] = {
        name: prev.name,
        desc: `${text(prev.desc)} ${name}. ${text(e?.desc)}`.trim(),
      };
    } else {
      out.push({ name, desc: text(e?.desc) });
    }
  }
  return out;
}

interface Contribution {
  action: ParsedAction;
  damage: number;
}

interface Multi {
  parts: Contribution[];
  assumptions: string[];
}

function readMultiattack(desc: string, candidates: ParsedAction[]): Multi {
  const parts: Contribution[] = [];
  const assumptions: string[] = [];
  const pool = candidates.some((a) => a.kind === "attack")
    ? candidates.filter((a) => a.kind === "attack")
    : candidates;
  const strongest = pool.reduce<ParsedAction | undefined>(
    (best, a) => (!best || a.damage > best.damage ? a : best),
    undefined,
  );
  const known = new Set<string>();
  for (const a of candidates) {
    const n = baseName(a.name);
    const re = new RegExp(
      `\\b${COUNT}\\s+(?:with\\s+(?:its|his|her|their|the)\\s+)?${escapeRe(n)}(?:e?s)?\\b`,
      "gi",
    );
    for (const m of desc.matchAll(re)) {
      known.add(n.toLowerCase());
      const times = countOf(m[1] ?? "0");
      for (let i = 0; i < times; i++) parts.push({ action: a, damage: a.damage });
    }
  }
  for (const a of candidates) {
    const n = baseName(a.name);
    if (new RegExp(`\\buses ${escapeRe(n)}\\b`, "i").test(desc)) {
      known.add(n.toLowerCase());
      parts.push({ action: a, damage: a.damage });
    }
  }
  const generic = new Set(["melee", "ranged", "weapon", "spell", "additional", "other", "of"]);
  for (const m of desc.matchAll(new RegExp(`\\b${COUNT}\\s+([A-Za-z]+)\\s+attacks?\\b`, "gi"))) {
    const word = (m[2] ?? "").toLowerCase();
    if (generic.has(word) || known.has(word)) continue;
    if (candidates.some((a) => baseName(a.name).toLowerCase() === word)) continue;
    assumptions.push(`Multiattack names ${m[2]}, which has no damaging attack entry; skipped.`);
  }
  if (strongest) {
    const g = new RegExp(
      `\\b${COUNT}\\s+(?:(?:melee|ranged|weapon)\\s+)*(other\\s+|additional\\s+)?attacks?\\b`,
      "i",
    ).exec(desc);
    if (g && (parts.length === 0 || g[2])) {
      const times = countOf(g[1] ?? "0");
      for (let i = 0; i < times; i++) parts.push({ action: strongest, damage: strongest.damage });
      assumptions.push(
        `Multiattack gives a count only; used the strongest attack (${strongest.name}) each time.`,
      );
    }
  }
  const stated = new RegExp(
    `\\bmakes?\\s+${COUNT}\\s+(?:(?:melee|ranged|weapon)\\s+)*attacks?\\b`,
    "i",
  ).exec(desc);
  if (stated && parts.length > 0) {
    const total = countOf(stated[1] ?? "0");
    if (parts.length < total) {
      assumptions.push(
        `Multiattack says ${stated[1]} attacks but only ${parts.length} with damage could be found; the rest are not counted.`,
      );
    }
  }
  return { parts, assumptions };
}

const sum = (cs: Contribution[]): number => cs.reduce((t, c) => t + c.damage, 0);

export function planRounds(actions: ActionEntry[]): RoundPlan {
  const assumptions: string[] = [];
  const list = rejoinSplitEntries(actions);
  const parsed = list.map((e) => ({ entry: e, action: parseAction(e) }));
  const multiEntry = parsed.find((p) => /^multiattack/i.test(baseName(p.action.name)));
  const damaging = parsed
    .filter((p) => p !== multiEntry && p.action.kind !== "other" && p.action.damage > 0)
    .map((p) => p.action);
  const atWill = damaging.filter((a) => a.usage.kind === "at-will");
  const best = atWill.reduce<ParsedAction | undefined>(
    (b, a) => (!b || a.damage > b.damage ? a : b),
    undefined,
  );

  let base: Contribution[] = best ? [{ action: best, damage: best.damage }] : [];
  if (multiEntry) {
    const multi = readMultiattack(text(multiEntry.entry.desc), atWill);
    assumptions.push(...multi.assumptions);
    if (multi.parts.length > 0) base = multi.parts;
    else if (best) assumptions.push("Multiattack not readable; used the best single action.");
  }
  if (base.length === 0) {
    assumptions.push("No readable attack or save action.");
    return { rounds: [0, 0, 0], dpr: 0, attackDpr: 0, saveDpr: 0, assumptions };
  }
  const baseDmg = sum(base);

  const recharge = damaging
    .filter((a) => a.usage.kind === "recharge" && a.damage > baseDmg)
    .sort((a, b) => b.damage - a.damage);
  const limited = damaging.filter((a) => a.usage.kind === "limited" && a.damage > baseDmg);

  const scale = (cs: Contribution[], p: number): Contribution[] =>
    cs.map((c) => ({ ...c, damage: c.damage * p }));
  const single = (a: ParsedAction): Contribution[] => [{ action: a, damage: a.damage }];

  // Round 1: the single best opener.
  const openers = [...recharge, ...limited].sort((a, b) => b.damage - a.damage);
  const round1 = openers[0] ? single(openers[0]) : base;

  // Later rounds: recharge actions come back with probability (7 - min) / 6.
  const later: Contribution[] = [];
  let remaining = 1;
  for (const a of recharge) {
    const min = a.usage.kind === "recharge" ? a.usage.min : 6;
    const p = Math.min(1, Math.max(0, (7 - min) / 6));
    later.push(...scale(single(a), remaining * p));
    remaining *= 1 - p;
  }
  later.push(...scale(base, remaining));

  const roundSets = [round1, later, later];
  const rounds = roundSets.map(sum) as [number, number, number];
  const all = roundSets.flat();
  const total = sum(all);
  const mean = (kind: "attack" | "save") => sum(all.filter((c) => c.action.kind === kind)) / 3;
  const weighted = (
    kind: "attack" | "save",
    pick: (a: ParsedAction) => number | undefined,
  ): number | undefined => {
    const cs = all.filter(
      (c) => c.action.kind === kind && pick(c.action) !== undefined && c.damage > 0,
    );
    const w = sum(cs);
    return w > 0 ? cs.reduce((t, c) => t + (pick(c.action) ?? 0) * c.damage, 0) / w : undefined;
  };
  return {
    rounds,
    dpr: total / 3,
    attackDpr: mean("attack"),
    saveDpr: mean("save"),
    toHit: weighted("attack", (a) => a.toHit),
    dc: weighted("save", (a) => a.dc),
    assumptions,
  };
}

export interface LegendaryDamage {
  uses: number;
  /** Uses when fought in the lair, from text such as "3 (4 in Lair)". */
  lairUses?: number;
  perRound: number;
  chosen: string[];
  assumptions: string[];
}

function lairUsesOf(entries: ActionEntry[]): number | undefined {
  for (const e of entries) {
    const m = new RegExp(`Legendary Action Uses:[^.]*?\\(${COUNT} in Lair\\)`, "i").exec(
      text(e?.desc),
    );
    if (m) return countOf(m[1] ?? "0");
  }
  return undefined;
}

function usesOf(entries: ActionEntry[]): number | undefined {
  for (const e of entries) {
    const d = text(e?.desc);
    const m =
      new RegExp(`Legendary Action Uses:\\s*${COUNT}`, "i").exec(d) ??
      new RegExp(`can take ${COUNT} legendary actions`, "i").exec(d);
    if (m) return countOf(m[1] ?? "0");
  }
  return undefined;
}

function resolveLegendary(entry: ActionEntry, actions: ActionEntry[]): ParsedAction {
  const own = parseAction(entry);
  if (own.damage > 0) return own;
  const d = text(entry.desc);
  const ref =
    /\bmakes? (?:one|a|an) ([A-Za-z' -]+?) attack\b/i.exec(d) ??
    /\buses ([A-Za-z' -]+?)(?:[.,]|$)/i.exec(d);
  if (!ref) return own;
  const want = (ref[1] ?? "").trim().toLowerCase();
  const target = (Array.isArray(actions) ? actions : []).find(
    (a) => baseName(text(a?.name)).toLowerCase() === want,
  );
  if (!target) return own;
  return { ...parseAction(target), name: own.name, cost: own.cost, usage: own.usage };
}

/** No real stat block has more; it keeps hostile input from a long search. */
const MAX_LEGENDARY_USES = 20;

const ONCE = /can(?:'|’)?t (?:take|use) this (?:action|option) again|can(?:no|')?t be used again/i;

/** `usesOverride` replaces the uses read from the text, to value the lair's extra use. */
export function legendaryDamage(
  legendary: ActionEntry[],
  actions: ActionEntry[],
  usesOverride?: number,
): LegendaryDamage {
  const entries = rejoinSplitEntries(legendary);
  actions = rejoinSplitEntries(actions);
  const assumptions: string[] = [];
  let uses = usesOf(entries.filter((e) => !text(e?.name)));
  if (uses === undefined) {
    uses = 3;
    if (entries.length > 0) assumptions.push("Legendary action uses not stated; assumed 3.");
  }
  const options = entries
    .filter((e) => text(e?.name))
    .map((e) => ({ a: resolveLegendary(e, actions), once: ONCE.test(text(e?.desc)) }))
    .filter((o) => o.a.damage > 0)
    .map((o) => ({
      name: baseName(o.a.name),
      cost: o.a.cost ?? 1,
      damage: o.a.damage,
      once: o.once,
    }));

  if (usesOverride !== undefined) uses = usesOverride;
  if (!Number.isFinite(uses) || uses < 0) uses = 0;
  if (uses > MAX_LEGENDARY_USES) {
    assumptions.push(
      `${uses} legendary action uses is more than any real stat block; counted ${MAX_LEGENDARY_USES}.`,
    );
    uses = MAX_LEGENDARY_USES;
  }
  // Best damage for each budget of uses. An option that can't be taken again is used at most once
  // (budget walked downward); any other option may repeat (budget walked upward).
  interface Cell {
    dmg: number;
    picks: number[];
  }
  const best: Cell[] = Array.from({ length: uses + 1 }, () => ({ dmg: 0, picks: [] }));
  options.forEach((o, j) => {
    const step = (b: number): void => {
      const from = best[b - o.cost];
      const here = best[b];
      if (from && here && from.dmg + o.damage > here.dmg) {
        best[b] = { dmg: from.dmg + o.damage, picks: [...from.picks, j] };
      }
    };
    if (o.once) for (let b = uses; b >= o.cost; b--) step(b);
    else for (let b = o.cost; b <= uses; b++) step(b);
  });
  const top = best[uses] ?? { dmg: 0, picks: [] };
  const bestDamage = top.dmg;
  const chosen = [...top.picks].sort((x, y) => x - y).map((j) => options[j]?.name ?? "");
  const lairUses = lairUsesOf(entries.filter((e) => !text(e?.name)));
  return {
    uses,
    ...(lairUses !== undefined ? { lairUses } : {}),
    perRound: bestDamage,
    chosen,
    assumptions,
  };
}
