import type { ErrorObject } from "ajv";
import { parseNote } from "./frontmatter";
import { SCHEMA_NAMES, validateAgainst } from "./schemas";
import type { VaultAdapter } from "./vault-adapter";

/**
 * Stable issue codes:
 * - schema-violation: frontmatter breaks its schema
 * - unknown-bts-key: a `bts-` key the schema does not list
 * - unknown-bts-type: `bts-type` names no schema
 * - yaml-parse-error: a frontmatter block that does not parse as a mapping
 * - layout-name-parentheses: a Fantasy Statblocks layout name with ( or )
 * - tracker-sync-off: Initiative Tracker `sync` is not true
 * - settings-parse-error: a plugin settings file that is missing or is not JSON
 */
export interface Issue {
  /** Vault-relative path of the note or settings file. */
  path: string;
  severity: "error" | "warning";
  code: string;
  message: string;
  /** JSON pointer to the failing value inside the frontmatter, when there is one. */
  pointer?: string;
}

export interface NoteReport {
  path: string;
  /** The schema chosen (a type name), or null when the note is not ours. */
  schema: string | null;
  issues: Issue[];
}

export interface VaultReport {
  /** Notes that carry a Behind the Screen marker and were validated. */
  checked: number;
  /** Notes read and left alone: no `bts-type` and no creature flag. */
  skipped: number;
  /** Plugin settings files that existed and were inspected. */
  settingsChecked: number;
  errors: number;
  warnings: number;
  issues: Issue[];
}

// Plugin settings live under the vault's config folder, which the user can rename. Core code has no
// Vault#configDir, so callers pass it to validateVault. These paths are relative to that folder.
export const STATBLOCKS_SETTINGS_PATH = "plugins/obsidian-5e-statblocks/data.json";
export const INITIATIVE_TRACKER_SETTINGS_PATH = "plugins/initiative-tracker/data.json";

const CREATURE_FLAGS: readonly unknown[] = [true, "true", "inline"];

function isCreatureFlag(value: unknown): boolean {
  return CREATURE_FLAGS.includes(value);
}

function describe(error: ErrorObject): Issue["code"] {
  return error.keyword === "false schema" && error.schemaPath.includes("patternProperties")
    ? "unknown-bts-key"
    : "schema-violation";
}

function toIssue(path: string, error: ErrorObject): Issue {
  const code = describe(error);
  const where = error.instancePath === "" ? "(note)" : error.instancePath;
  if (code === "unknown-bts-key") {
    const key = error.instancePath.split("/").pop() ?? "";
    return {
      path,
      severity: "error",
      code,
      pointer: error.instancePath,
      message: `Unknown bts- key "${key}" (${where} ${error.message ?? "is not allowed"}).`,
    };
  }
  return {
    path,
    severity: "error",
    code,
    pointer: error.instancePath,
    message: `${where} ${error.message ?? "is invalid"}`,
  };
}

/** Validate one note's text. Never throws: bad input becomes issues. */
export function validateNote(path: string, text: string): NoteReport {
  const note = parseNote(text);
  if (note.parseError !== undefined) {
    return {
      path,
      schema: null,
      issues: [
        {
          path,
          severity: "error",
          code: "yaml-parse-error",
          message: `Frontmatter could not be read: ${note.parseError}`,
        },
      ],
    };
  }
  const fm = note.frontmatter;
  if (!fm) return { path, schema: null, issues: [] };

  const btsType = fm["bts-type"];
  const hasType = btsType !== undefined && btsType !== null;
  const creature = isCreatureFlag(fm["statblock"]);
  if (!hasType && !creature) return { path, schema: null, issues: [] };

  let schema: string;
  if (hasType) {
    if (typeof btsType !== "string" || !SCHEMA_NAMES.includes(btsType)) {
      return {
        path,
        schema: null,
        issues: [
          {
            path,
            severity: "error",
            code: "unknown-bts-type",
            pointer: "/bts-type",
            message: `No schema for bts-type ${JSON.stringify(btsType)}. Known types: ${SCHEMA_NAMES.join(", ")}.`,
          },
        ],
      };
    }
    schema = btsType;
  } else {
    schema = "creature";
  }

  // A note that is also a creature (for example an NPC with a statblock) must satisfy both.
  // The creature schema only owns the creature fields there: it insists on bts-type creature and
  // rejects the owner type's own bts- keys, so those two kinds of error are left to the owner.
  const secondary = creature && schema !== "creature";
  const names = secondary ? [schema, "creature"] : [schema];
  const seen = new Set<string>();
  const issues: Issue[] = [];
  for (const name of names) {
    for (const error of validateAgainst(name, fm)) {
      const issue = toIssue(path, error);
      if (secondary && name === "creature") {
        if (issue.code === "unknown-bts-key" || issue.pointer === "/bts-type") continue;
      }
      const key = `${issue.code}|${issue.pointer}|${issue.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push(issue);
    }
  }
  return { path, schema, issues };
}

function warning(path: string, code: string, message: string): Issue {
  return { path, severity: "warning", code, message };
}

function asObject(json: unknown): Record<string, unknown> {
  return json !== null && typeof json === "object" && !Array.isArray(json)
    ? (json as Record<string, unknown>)
    : {};
}

/** Trap check on the Fantasy Statblocks `data.json`: layout names with parentheses. */
export function checkStatblocksSettings(
  json: unknown,
  path: string = STATBLOCKS_SETTINGS_PATH,
): Issue[] {
  const layouts = asObject(json)["layouts"];
  if (!Array.isArray(layouts)) return [];
  const issues: Issue[] = [];
  for (const layout of layouts) {
    const { name, cssProperties } = asObject(layout);
    if (typeof name !== "string" || !/[()]/.test(name)) continue;
    const hasCss = cssProperties !== undefined && cssProperties !== null;
    issues.push(
      warning(
        path,
        "layout-name-parentheses",
        hasCss
          ? `Layout "${name}" has parentheses and cssProperties, so the plugin builds an invalid CSS rule and can fail to load its commands. Rename it without ( or ).`
          : `Layout "${name}" has parentheses. It only breaks loading if cssProperties is added later, but rename it without ( or ) to be safe.`,
      ),
    );
  }
  return issues;
}

/** Trap check on the Initiative Tracker `data.json`: `sync` must be exactly true. */
export function checkInitiativeTrackerSettings(
  json: unknown,
  path: string = INITIATIVE_TRACKER_SETTINGS_PATH,
): Issue[] {
  if (asObject(json)["sync"] === true) return [];
  return [
    warning(
      path,
      "tracker-sync-off",
      "Initiative Tracker sync is not on, so it will not read creature notes (no HP or AC). Turn on sync in its settings.",
    ),
  ];
}

function isNotePath(path: string): boolean {
  if (!path.endsWith(".md")) return false;
  return !path.split("/").some((segment) => segment === "_templates" || segment.startsWith("."));
}

async function checkSettingsFile(
  vault: VaultAdapter,
  path: string,
  check: (json: unknown) => Issue[],
): Promise<Issue[]> {
  let json: unknown;
  try {
    json = JSON.parse(await vault.read(path));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return [
      warning(path, "settings-parse-error", `Settings file could not be read as JSON: ${reason}`),
    ];
  }
  return check(json);
}

export interface ValidateVaultOptions {
  /**
   * The vault's config folder (Vault#configDir). The two plugin settings files are checked only
   * when this is given and the adapter lists them.
   */
  configDir?: string;
}

/** Validate every note and the two plugin settings files in a vault. Never throws on bad content. */
export async function validateVault(
  vault: VaultAdapter,
  options: ValidateVaultOptions = {},
): Promise<VaultReport> {
  const files = await vault.listFiles();
  const report: VaultReport = {
    checked: 0,
    skipped: 0,
    settingsChecked: 0,
    errors: 0,
    warnings: 0,
    issues: [],
  };

  for (const path of files.filter(isNotePath).sort()) {
    let text: string;
    try {
      text = await vault.read(path);
    } catch {
      report.skipped++;
      continue;
    }
    const note = validateNote(path, text);
    if (note.schema === null && note.issues.length === 0) {
      report.skipped++;
    } else {
      report.checked++;
      report.issues.push(...note.issues);
    }
  }

  const { configDir } = options;
  const settings: [string, (json: unknown, path: string) => Issue[]][] = [
    [STATBLOCKS_SETTINGS_PATH, checkStatblocksSettings],
    [INITIATIVE_TRACKER_SETTINGS_PATH, checkInitiativeTrackerSettings],
  ];
  for (const [relative, check] of configDir === undefined ? [] : settings) {
    const path = `${configDir}/${relative}`;
    if (!files.includes(path)) continue;
    report.settingsChecked++;
    report.issues.push(...(await checkSettingsFile(vault, path, (json) => check(json, path))));
  }

  for (const issue of report.issues) {
    if (issue.severity === "error") report.errors++;
    else report.warnings++;
  }
  return report;
}
