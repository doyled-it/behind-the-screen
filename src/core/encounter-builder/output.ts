import type { ChangeSet } from "../edit/changes";
import { patchFrontmatter } from "../edit/frontmatter-edit";
import { linkFor } from "../edit/links";
import { Sheet } from "../edit/sheet";
import { formatCr } from "../encounters/cr";
import type { NoteDifficulty } from "../encounters/types";
import type { CampaignContext } from "../post-session/context";
import { uniquePath } from "../post-session/skeletons";
import { encounterNote, type BlockCreature } from "../pre-session/encounter-block";
import { encounterFolder } from "../pre-session/plan";
import type { VaultAdapter } from "../vault-adapter";
import type { CatalogCreature } from "./catalog";
import { readBuild, type BuildRead } from "./read";
import { isBlankCondition, type BuilderState, type Favours } from "./state";

const WHO: Record<Favours, string> = {
  monsters: "the monsters",
  party: "the characters",
  both: "both sides",
};

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** The note text after the title: the DM's notes, then only the sections that apply. */
export function noteBody(state: BuilderState, read: BuildRead): string {
  const name = oneLine(state.name) || "Encounter";
  const parts = [state.notes.trim() || `${name}.`];

  const estimated = read.lines
    .filter((l) => l.from === "estimate" && l.cr !== undefined)
    .map((l) => `- ${l.name}: estimated CR ${formatCr(l.cr ?? 0)}, not published.`);
  if (estimated.length > 0) parts.push(["## Estimated challenge", ...estimated].join("\n"));

  const conditions = state.conditions
    .filter((c) => !isBlankCondition(c))
    .map((c) => {
      const label = oneLine(c.name) || "Terrain or hazard";
      const text = oneLine(c.text ?? "");
      const xp = c.xp !== undefined && Number.isFinite(c.xp) && c.xp >= 0 ? c.xp : undefined;
      const tail = [
        text === "" ? "" : sentence(text),
        xp === undefined ? "" : `Your number: ${xp} XP.`,
      ]
        .filter((s) => s !== "")
        .join(" ");
      return `- ${label} (favours ${WHO[c.favours]})${tail === "" ? "" : `: ${tail}`}`;
    });
  if (conditions.length > 0) parts.push(["## Terrain and hazards", ...conditions].join("\n"));

  const lair = state.monsters.flatMap((m, i) => {
    const line = read.lines[i];
    if (!m.inLair || !line) return [];
    const counted =
      line.lair === true && line.xpEach !== undefined ? `${line.xpEach} XP each` : "its normal XP";
    return [`- ${line.name} fights in its lair, counted at ${counted}.`];
  });
  if (lair.length > 0) parts.push(["## Lair", ...lair].join("\n"));

  return parts.join("\n\n");
}

/** The creatures for the `encounter` block: per-creature xp when known, hp only when changed. */
export function blockCreatures(read: BuildRead): BlockCreature[] {
  return read.lines.map((l) => {
    const c: BlockCreature = { name: l.name, count: l.count };
    if (l.xpEach !== undefined && l.from !== "unknown") c.xp = l.xpEach;
    if (l.hpEach !== undefined && l.hpEach !== l.statHp) c.hp = l.hpEach;
    return c;
  });
}

/** The frontmatter keys the rating supports. Difficulty and xp only when every XP is known. */
export function noteKeys(read: BuildRead): {
  difficulty?: NoteDifficulty;
  xp?: number;
  partyLevel?: number;
} {
  const { rating } = read;
  const keys: { difficulty?: NoteDifficulty; xp?: number; partyLevel?: number } = {};
  if (rating.complete && rating.party.size > 0 && read.lines.length > 0) {
    if (rating.noteDifficulty) keys.difficulty = rating.noteDifficulty;
    keys.xp = rating.creatureXp;
  }
  if (rating.party.partyLevel !== undefined) keys.partyLevel = rating.party.partyLevel;
  return keys;
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/**
 * The new encounter note, and the link in its session's `bts-encounters`. A name already taken
 * gets a number. Reads through `vault`; writes nothing.
 */
export async function buildEncounterChangeSet(
  vault: VaultAdapter,
  ctx: CampaignContext,
  state: BuilderState,
  catalog: readonly CatalogCreature[],
  extraNotes: string[] = [],
): Promise<ChangeSet> {
  const read = readBuild(state, catalog);
  const name = oneLine(state.name) || "Encounter";
  const files = await vault.listFiles();
  const paths = files.filter((p) => p.toLowerCase().endsWith(".md"));
  const sheet = new Sheet(vault);
  const path = uniquePath(encounterFolder(ctx), name, new Set(files));
  paths.push(path);

  let sessionLink: string | undefined;
  if (state.sessionPath !== null) {
    if (files.includes(state.sessionPath)) {
      sessionLink = linkFor(state.sessionPath, paths);
      const link = linkFor(path, paths);
      await sheet.edit(state.sessionPath, (t) =>
        patchFrontmatter(t, { addToList: { "bts-encounters": [link] } }),
      );
    } else {
      sheet.notes.push("The session note was not found, so the encounter is not linked to it.");
    }
  }

  const keys = noteKeys(read);
  const noteOptions = {
    campaignLink: linkFor(ctx.campaign.path, paths),
    name: fileName(path),
    notes: noteBody(state, read),
    creatures: blockCreatures(read),
    ...(sessionLink !== undefined && { sessionLink }),
    ...(keys.difficulty !== undefined && { difficulty: keys.difficulty }),
    ...(keys.xp !== undefined && { xp: keys.xp }),
    ...(keys.partyLevel !== undefined && { partyLevel: keys.partyLevel }),
  };
  sheet.create(path, encounterNote(noteOptions));
  sheet.notes.push(...read.rating.warnings.map((w) => w.message), ...extraNotes);
  return { label: `Encounter: ${name}`, changes: sheet.changes(), notes: sheet.notes };
}
