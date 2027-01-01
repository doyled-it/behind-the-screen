import type { NoteEntry } from "../note-index";
import { noteName } from "./party";
import type { CreatureInput, RatingWarning } from "./types";

export interface CreatureLine {
  reference: string;
  count?: number;
}

/** A creature from a note with a stat block (`statblock` true, "true" or "inline") or `bts-type: creature`. */
export function creatureFromEntry(entry: NoteEntry): CreatureInput | undefined {
  const fm = entry.frontmatter;
  const sb = fm["statblock"];
  const isCreature =
    sb === true || sb === "true" || sb === "inline" || fm["bts-type"] === "creature";
  if (!isCreature) return undefined;
  const creature: CreatureInput = { name: noteName(entry) };
  if (fm["cr"] !== undefined) creature.cr = fm["cr"];
  if (fm["xp"] !== undefined) creature.xp = fm["xp"];
  creature.path = entry.path;
  return creature;
}

function stripMd(text: string): string {
  return text.toLowerCase().endsWith(".md") ? text.slice(0, -3) : text;
}

/** Link syntax removed: `[[a/B#h|alias]]` becomes `a/B`. Plain text is trimmed. */
function referenceText(reference: string): string {
  const inner = /^\s*\[\[([\s\S]*?)\]\]\s*$/.exec(reference)?.[1] ?? reference;
  const target = inner.split("|")[0]?.split("#")[0] ?? "";
  return target.trim().replace(/^\/+/, "");
}

function fileStem(path: string): string {
  return stripMd(path.slice(path.lastIndexOf("/") + 1));
}

/** The one creature note a reference points at, or undefined for none or several. */
export function findCreature(
  index: readonly NoteEntry[],
  reference: string,
): NoteEntry | undefined {
  const text = referenceText(reference).toLowerCase();
  const target = stripMd(text);
  if (target === "") return undefined;
  const pool = index.filter((e) => creatureFromEntry(e) !== undefined);
  const rules: ((e: NoteEntry) => boolean)[] = [
    (e) => stripMd(e.path.toLowerCase()) === target,
    (e) => fileStem(e.path).toLowerCase() === target || noteName(e).toLowerCase() === target,
    (e) => stripMd(e.path.toLowerCase()).endsWith(`/${target}`),
  ];
  for (const rule of rules) {
    const hits = pool.filter(rule);
    if (hits.length > 0) return hits.length === 1 ? hits[0] : undefined;
  }
  return undefined;
}

/** Creatures for a list of references and counts. Unresolved ones keep their name and warn. */
export function resolveCreatures(
  index: readonly NoteEntry[],
  lines: readonly CreatureLine[],
): { creatures: CreatureInput[]; warnings: RatingWarning[] } {
  const creatures: CreatureInput[] = [];
  const warnings: RatingWarning[] = [];
  for (const line of lines) {
    const entry = findCreature(index, line.reference);
    const found = entry ? creatureFromEntry(entry) : undefined;
    let creature: CreatureInput;
    if (found) {
      creature = found;
    } else {
      const name = referenceText(line.reference);
      creature = { name };
      warnings.push({
        code: "unresolved-creature",
        message: `Creature "${name}" was not found or matched more than one note.`,
        subject: name,
      });
    }
    if (line.count !== undefined) creature.count = line.count;
    creatures.push(creature);
  }
  return { creatures, warnings };
}
