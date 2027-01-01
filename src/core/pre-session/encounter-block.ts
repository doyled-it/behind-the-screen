export interface BlockCreature {
  name: string;
  count: number;
  /** XP for each creature, written so Initiative Tracker agrees with the rating. */
  xp?: number;
  /** HP override for each creature. */
  hp?: number;
}

/** A creature name Initiative Tracker reads as one name: commas and line breaks become spaces. */
export function cleanCreatureName(name: string): string {
  return name
    .replace(/[,\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Plain when YAML reads the text back as the same string, else double-quoted. */
function scalar(value: string): string {
  const plain =
    /^[A-Za-z][A-Za-z0-9 '_.()-]*$/.test(value) &&
    !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(value);
  return plain ? value : JSON.stringify(value);
}

/** The fenced `encounter` block Initiative Tracker reads. */
export function encounterBlock(name: string, creatures: readonly BlockCreature[]): string {
  const lines = ["```encounter", `name: ${scalar(cleanCreatureName(name) || "Encounter")}`];
  lines.push("creatures:");
  for (const c of creatures) {
    const n = cleanCreatureName(c.name);
    if (n === "") continue;
    const count = Math.max(1, Math.floor(c.count));
    const extra: string[] = [];
    if (c.xp !== undefined && Number.isFinite(c.xp)) extra.push(`xp: ${c.xp}`);
    if (c.hp !== undefined && Number.isFinite(c.hp)) extra.push(`hp: ${c.hp}`);
    lines.push(
      extra.length > 0
        ? `  - ${count}: {${["creature: " + scalar(n), ...extra].join(", ")}}`
        : `  - ${count}: ${scalar(n)}`,
    );
  }
  lines.push("```");
  return lines.join("\n");
}

export interface EncounterNoteOptions {
  campaignLink: string;
  /** Without it the note has no `bts-session` line. */
  sessionLink?: string;
  name: string;
  notes?: string;
  creatures: readonly BlockCreature[];
  difficulty?: string;
  xp?: number;
  partyLevel?: number;
}

/** A new encounter note matching `template-vault/_templates/encounter.md`. */
export function encounterNote(o: EncounterNoteOptions): string {
  const lines = ["---", "bts-type: encounter", `bts-campaign: ${JSON.stringify(o.campaignLink)}`];
  if (o.sessionLink) lines.push(`bts-session: ${JSON.stringify(o.sessionLink)}`);
  if (o.difficulty) lines.push(`bts-difficulty: ${o.difficulty}`);
  if (o.xp !== undefined) lines.push(`bts-xp: ${o.xp}`);
  if (o.partyLevel !== undefined) lines.push(`bts-party-level: ${o.partyLevel}`);
  lines.push("---", "", `# ${o.name}`, "", o.notes?.trim() || `${o.name}.`, "");
  lines.push(encounterBlock(o.name, o.creatures));
  return lines.join("\n") + "\n";
}
