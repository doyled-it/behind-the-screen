import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkInitiativeTrackerSettings,
  checkStatblocksSettings,
  validateNote,
  validateVault,
} from "../src/core/validator";
import { InMemoryVault } from "./helpers/in-memory-vault";
import { NodeFsVault } from "./helpers/node-fs-vault";

const root = path.resolve(__dirname, "..");
const interop = path.join(root, "fixtures/interop");

async function notesIn(dir: string): Promise<string[]> {
  const files = await fs.readdir(dir);
  return files.filter((f) => f.endsWith(".md")).sort();
}

async function groups(kind: "valid" | "invalid"): Promise<{ group: string; file: string }[]> {
  const out: { group: string; file: string }[] = [];
  for (const group of [
    "calendarium",
    "fantasy-statblocks",
    "initiative-tracker",
    "vault-standard",
  ]) {
    for (const file of await notesIn(path.join(interop, group, kind))) out.push({ group, file });
  }
  return out;
}

function read(group: string, kind: string, file: string): Promise<string> {
  return fs.readFile(path.join(interop, group, kind, file), "utf8");
}

describe("valid interop fixtures", () => {
  it("finds fixtures to check", async () => {
    expect((await groups("valid")).length).toBeGreaterThan(15);
  });

  it("accepts every valid note", async () => {
    for (const { group, file } of await groups("valid")) {
      const report = validateNote(`${group}/valid/${file}`, await read(group, "valid", file));
      expect(report.issues, `${group}/${file}`).toEqual([]);
      // A note that lost its marker would be skipped as not ours and pass vacuously.
      if (file !== "note-not-ours.md") {
        expect(report.schema, `${group}/${file} was validated`).not.toBeNull();
      }
    }
  });

  it("skips note-not-ours with no schema", async () => {
    const report = validateNote("n.md", await read("vault-standard", "valid", "note-not-ours.md"));
    expect(report.schema).toBeNull();
    expect(report.issues).toEqual([]);
  });
});

interface Expectation {
  code: string;
  /** Instance paths that must each appear among the issues. */
  pointers?: string[];
  /** A fragment that must appear in some issue message. */
  message?: string;
}

// Each entry is the "Fails:" sentence at the bottom of the fixture, as a check.
const expected: Record<string, Expectation> = {
  "calendarium/event-calendar-array.md": { code: "schema-violation", pointers: ["/fc-calendar"] },
  "calendarium/event-missing-date.md": { code: "schema-violation", message: "fc-date" },
  "calendarium/event-unknown-fc-style-key.md": {
    code: "unknown-bts-key",
    pointers: ["/bts-fc-date"],
  },
  "calendarium/event-unpadded-date.md": { code: "schema-violation", pointers: ["/fc-date"] },
  "calendarium/event-unquoted-date.md": { code: "schema-violation", pointers: ["/fc-date"] },
  "fantasy-statblocks/creature-missing-name.md": { code: "schema-violation", message: "name" },
  "fantasy-statblocks/creature-saves-two-keys.md": {
    code: "schema-violation",
    pointers: ["/saves"],
  },
  "fantasy-statblocks/creature-statblock-not-a-flag.md": {
    code: "schema-violation",
    pointers: ["/statblock"],
  },
  "fantasy-statblocks/creature-stats-wrong-length.md": {
    code: "schema-violation",
    pointers: ["/stats"],
  },
  "fantasy-statblocks/npc-with-statblock-bad-stats.md": {
    code: "schema-violation",
    pointers: ["/stats"],
  },
  "initiative-tracker/encounter-bad-difficulty.md": {
    code: "schema-violation",
    pointers: ["/bts-difficulty"],
  },
  "initiative-tracker/pc-bare-type.md": { code: "schema-violation", pointers: ["/type"] },
  "initiative-tracker/pc-hp-text.md": { code: "schema-violation", pointers: ["/hp"] },
  "vault-standard/bad-enum.md": { code: "schema-violation", pointers: ["/bts-status"] },
  "vault-standard/campaign-standard-2.md": {
    code: "schema-violation",
    pointers: ["/bts-id", "/bts-standard"],
  },
  "vault-standard/missing-campaign.md": { code: "schema-violation", message: "bts-campaign" },
  "vault-standard/npc-bare-type.md": { code: "schema-violation", pointers: ["/type"] },
  "vault-standard/session-number-text.md": { code: "schema-violation", pointers: ["/bts-session"] },
  "vault-standard/session-unquoted-played-date.md": {
    code: "schema-violation",
    pointers: ["/bts-played"],
  },
  "vault-standard/table-bad-campaign-link.md": {
    code: "schema-violation",
    pointers: ["/bts-campaign"],
  },
  "vault-standard/typo-bts-key.md": { code: "unknown-bts-key", pointers: ["/bts-visiblity"] },
  "vault-standard/unknown-type.md": { code: "unknown-bts-type", message: "monster-manual" },
  "vault-standard/unquoted-link.md": { code: "schema-violation", pointers: ["/bts-campaign"] },
  "vault-standard/visibility-public.md": {
    code: "schema-violation",
    pointers: ["/bts-visibility"],
  },
};

describe("invalid interop fixtures", () => {
  it("has an expectation for every invalid fixture and no stale ones", async () => {
    const found = (await groups("invalid")).map((g) => `${g.group}/${g.file}`).sort();
    expect(Object.keys(expected).sort()).toEqual(found);
  });

  for (const [key, want] of Object.entries(expected)) {
    it(`rejects ${key} for its stated reason`, async () => {
      const [group, file] = key.split("/") as [string, string];
      const report = validateNote(key, await read(group, "invalid", file));
      const errors = report.issues.filter((i) => i.severity === "error");
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every((i) => i.path === key)).toBe(true);
      expect(errors.map((i) => i.code)).toContain(want.code);
      for (const pointer of want.pointers ?? []) {
        // The failing value may be nested under the pointer, such as /saves/0 under /saves.
        const hit = errors.some(
          (i) => i.pointer === pointer || i.pointer?.startsWith(`${pointer}/`),
        );
        expect(hit, `${pointer} in ${JSON.stringify(errors.map((i) => i.pointer))}`).toBe(true);
      }
      if (want.message) expect(errors.some((i) => i.message.includes(want.message!))).toBe(true);
    });
  }
});

describe("validateNote rules", () => {
  const campaignLink = '"[[Example Campaign]]"';

  it("chooses the schema from bts-type", () => {
    const text = `---\nbts-type: npc\nbts-campaign: ${campaignLink}\n---\n`;
    expect(validateNote("a.md", text).schema).toBe("npc");
  });

  it("chooses creature for statblock true, 'true' and 'inline'", () => {
    for (const flag of ["true", '"true"', "inline"]) {
      const report = validateNote("c.md", `---\nstatblock: ${flag}\nname: X\n---\n`);
      expect(report.schema, flag).toBe("creature");
    }
  });

  it("skips a note with neither marker", () => {
    const report = validateNote("x.md", "---\ntitle: hi\nbts-bogus: 1\n---\n");
    expect(report).toEqual({ path: "x.md", schema: null, issues: [] });
  });

  it("skips a note with no frontmatter", () => {
    expect(validateNote("x.md", "# Hello").schema).toBeNull();
  });

  it("accepts bts-publish on a campaign and still rejects other unknown bts keys", () => {
    const base = "---\nbts-type: campaign\nbts-id: demo\nbts-standard: 1\n";
    expect(validateNote("c.md", `${base}bts-publish: true\n---\n`).issues).toEqual([]);
    expect(validateNote("c.md", `${base}bts-publish: false\n---\n`).issues).toEqual([]);
    for (const key of ["bts-publsh", "bts-published", "bts-export"]) {
      const bad = validateNote("c.md", `${base}${key}: true\n---\n`);
      expect(bad.issues.map((i) => i.code)).toEqual(["unknown-bts-key"]);
    }
  });

  it("allows a non-bts key but rejects an unknown bts- key", () => {
    const base = `---\nbts-type: npc\nbts-campaign: ${campaignLink}\n`;
    expect(validateNote("a.md", `${base}cssclasses: [wide]\n---\n`).issues).toEqual([]);
    const bad = validateNote("a.md", `${base}bts-nope: 1\n---\n`);
    expect(bad.issues.map((i) => i.code)).toEqual(["unknown-bts-key"]);
    expect(bad.issues[0]?.severity).toBe("error");
    expect(bad.issues[0]?.message).toContain("bts-nope");
  });

  it("reports malformed YAML in a block as yaml-parse-error and does not throw", () => {
    const report = validateNote("a.md", "---\nbts-type: [unclosed\n  : : :\n---\nbody");
    expect(report.issues.map((i) => i.code)).toEqual(["yaml-parse-error"]);
    expect(report.issues[0]?.severity).toBe("error");
  });

  it("does not throw on odd input", () => {
    expect(() => validateNote("a.md", "---\n- a\n- b\n---\n")).not.toThrow();
    expect(() => validateNote("a.md", "")).not.toThrow();
    expect(() => validateNote("a.md", "---\nbts-type: 5\n---\n")).not.toThrow();
  });
});

describe("settings checks", () => {
  it("warns on a layout name with parentheses, harder when cssProperties is set", () => {
    const plain = checkStatblocksSettings({ layouts: [{ name: "Wide (old)", id: "a" }] });
    const css = checkStatblocksSettings({
      layouts: [{ name: "Compact (small)", id: "b", cssProperties: { a: "b" } }],
    });
    expect(plain.map((i) => i.code)).toEqual(["layout-name-parentheses"]);
    expect(css.map((i) => i.code)).toEqual(["layout-name-parentheses"]);
    expect(plain[0]?.severity).toBe("warning");
    expect(css[0]?.message).not.toBe(plain[0]?.message);
    expect(css[0]?.message).toContain("fail to load");
    expect(plain[0]?.message).not.toContain("fail to load");
  });

  it("accepts clean layouts and missing layouts", () => {
    expect(checkStatblocksSettings({ layouts: [{ name: "Compact" }] })).toEqual([]);
    expect(checkStatblocksSettings({})).toEqual([]);
    expect(checkStatblocksSettings(null)).toEqual([]);
  });

  it("warns when sync is not exactly true", () => {
    for (const json of [{ sync: false }, {}, { sync: "true" }, { sync: 1 }]) {
      expect(checkInitiativeTrackerSettings(json).map((i) => i.code)).toEqual(["tracker-sync-off"]);
    }
    expect(checkInitiativeTrackerSettings({ sync: true })).toEqual([]);
  });
});

// The template vault is a real vault, so its config folder has the real name.
const TEMPLATE_CONFIG_DIR = [".", "obsidian"].join("");

describe("validateVault", () => {
  // The folder name is a test input here, as Vault#configDir is in the plugin.
  const configDir = ".config-test";
  const fs5 = `${configDir}/plugins/obsidian-5e-statblocks/data.json`;
  const it13 = `${configDir}/plugins/initiative-tracker/data.json`;

  it("accepts the template vault with no errors and no warnings", async () => {
    const report = await validateVault(
      new NodeFsVault(path.join(root, "template-vault"), { includeDotfiles: true }),
      { configDir: TEMPLATE_CONFIG_DIR },
    );
    expect(report.issues).toEqual([]);
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(0);
    expect(report.checked).toBeGreaterThanOrEqual(25);
    // The settings files really were read.
    expect(report.settingsChecked).toBe(2);
  });

  it("accepts the multi-campaign vault", async () => {
    const report = await validateVault(
      new NodeFsVault(path.join(root, "fixtures/vaults/multi-campaign")),
    );
    expect(report.issues).toEqual([]);
    expect(report.checked).toBeGreaterThanOrEqual(8);
  });

  it("flags the trap fixtures as warnings", async () => {
    const fsLayout = await fs.readFile(
      path.join(interop, "traps/fs-layout-parentheses/data.json"),
      "utf8",
    );
    const itSync = await fs.readFile(path.join(interop, "traps/it-sync-off/data.json"), "utf8");
    const report = await validateVault(new InMemoryVault({ [fs5]: fsLayout, [it13]: itSync }), {
      configDir,
    });
    expect(report.issues.map((i) => [i.path, i.code, i.severity])).toEqual([
      [fs5, "layout-name-parentheses", "warning"],
      [it13, "tracker-sync-off", "warning"],
    ]);
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(2);
  });

  it("warns on malformed settings JSON without throwing", async () => {
    const report = await validateVault(new InMemoryVault({ [it13]: "{ nope" }), {
      configDir,
    });
    expect(report.issues.map((i) => [i.code, i.severity])).toEqual([
      ["settings-parse-error", "warning"],
    ]);
  });

  it("skips _templates, dot-directories and non-markdown files; counts skipped notes", async () => {
    const bad = "---\nbts-type: npc\n---\n";
    const report = await validateVault(
      new InMemoryVault({
        "_templates/npc.md": bad,
        "campaigns/x/_templates/npc.md": bad,
        ".hidden/npc.md": bad,
        "readme.txt": bad,
        "plain.md": "# no frontmatter",
        "good.md": '---\nbts-type: npc\nbts-campaign: "[[C]]"\n---\n',
        "bad.md": bad,
      }),
    );
    expect(report.checked).toBe(2);
    expect(report.skipped).toBe(1);
    expect(report.errors).toBe(1);
    expect(report.issues.map((i) => i.path)).toEqual(["bad.md"]);
  });
});

describe("validateVault without a configDir", () => {
  it("skips the plugin settings checks", async () => {
    const report = await validateVault(
      new InMemoryVault({ "x/plugins/initiative-tracker/data.json": "{}" }),
    );
    expect(report.settingsChecked).toBe(0);
  });
});
