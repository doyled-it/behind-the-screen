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
      i + 1 < matches.length ? (matches[i + 1].index ?? sentence.length) : sentence.length;
    const tail = sentence.slice(end, nextStart);
    prevEnd = end;
    if (/\b(?:if|while|when|unless)\b/i.test(lead) || /\b(?:if|while|when|unless)\b/i.test(tail))
      return;
    damage += Number(m[1]);
    types.push(m[2].toLowerCase());
  });
  return { damage, types };
}

export function parseAction(entry: ActionEntry): ParsedAction {
  const name = text(entry?.name);
  const desc = text(entry?.desc).replace(MINUS, "-");
  const usage = parseUsage(name);
  const costMatch = /Costs?\s+(\d+)\s+(?:Legendary\s+)?Actions?/i.exec(name);
  const base: ParsedAction = { name, kind: "other", damage: 0, types: [], usage, area: false };
  if (costMatch) base.cost = Number(costMatch[1]);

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
