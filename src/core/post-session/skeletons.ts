export type NoteKind = "npc" | "thread" | "loot" | "location" | "event" | "session";

function yamlValue(value: string): string {
  return /^[A-Za-z][A-Za-z0-9 _-]*$/.test(value) || /^\d+$/.test(value)
    ? value
    : JSON.stringify(value);
}

function sessionBody(heading: string): string[] {
  return [
    `# ${heading}`,
    "",
    "> [!bts-gm]- GM notes",
    "> ## Scenes",
    ">",
    "> <Scenes to come.>",
    ">",
    "> ## Secrets and clues",
    ">",
    "> <Secrets to come.>",
    ">",
    "> ## Log",
    ">",
    "> Not yet played.",
    "",
    "## Recap",
    "",
    "Not yet played.",
  ];
}

/**
 * A new note matching `template-vault/_templates/`. `fields` holds frontmatter keys, plus `name`
 * (the heading) and an optional `body`. Empty fields are left out.
 */
export function newNote(
  type: NoteKind,
  fields: Record<string, string>,
  campaignLink: string,
): string {
  const name = fields.name ?? "";
  const lines = ["---", `bts-type: ${type}`, `bts-campaign: ${JSON.stringify(campaignLink)}`];
  for (const [key, value] of Object.entries(fields)) {
    if (key === "name" || key === "body" || value === "") continue;
    lines.push(`${key}: ${yamlValue(value)}`);
  }
  lines.push("---", "");
  if (type === "session") {
    lines.push(...sessionBody(name));
  } else {
    lines.push(`# ${name}`, "", fields.body?.trim() || `${name}.`);
  }
  return lines.join("\n") + "\n";
}

function clean(name: string): string {
  return name.replace(/[\\/:*?"<>|#^[\]]/g, "").trim();
}

/** The entry of `paths` that names the same file. macOS and iOS ignore case in file names. */
export function samePath(path: string, paths: Iterable<string>): string | undefined {
  const key = path.toLowerCase();
  for (const p of paths) if (p.toLowerCase() === key) return p;
  return undefined;
}

/** `<folder>/<name>.md`, or with ` 2`, ` 3` added until it is not in `taken`. */
export function uniquePath(folder: string, name: string, taken: ReadonlySet<string>): string {
  const base = folder === "" ? "" : `${folder}/`;
  const safe = clean(name) || "Untitled";
  let path = `${base}${safe}.md`;
  for (let n = 2; samePath(path, taken) !== undefined; n++) path = `${base}${safe} ${n}.md`;
  return path;
}
