import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  bundleFileName,
  buildExport,
  formatReport,
  serializeBundle,
  type ExcludeReason,
} from "../../src/core/publish/export";
import { InMemoryVault } from "../helpers/in-memory-vault";
import { NodeFsVault } from "../helpers/node-fs-vault";

const root = path.resolve(__dirname, "../..");
const vaultDir = path.join(root, "fixtures/vaults/publish");
const goldenPath = path.join(root, "fixtures/publish/lantern-coast.bundle.json");
const CAMPAIGN = "campaigns/lantern-coast/The Lantern Coast.md";
const L = "campaigns/lantern-coast";

const fixture = new NodeFsVault(vaultDir);

/** Markers that must reach the bundle, one per public passage of the fixture vault. */
const PUBLIC_MARKERS = [
  "PUBLIC-campaign-pitch",
  "PUBLIC-session-1-recap",
  "PUBLIC-session-1-callout ",
  "PUBLIC-session-1-callout-tail",
  "PUBLIC-session-2-intro",
  "PUBLIC-session-2-after-lazy",
  "PUBLIC-session-2-list-item",
  "PUBLIC-session-2-middle",
  "PUBLIC-session-2-end",
  "PUBLIC-session-6-open",
  "PUBLIC-session-6-end",
  "PUBLIC-session-5-before",
  "PUBLIC-pc-ilsa",
  "PUBLIC-npc-maro",
  "PUBLIC-npc-wren ",
  "PUBLIC-npc-wren-end",
  "PUBLIC-odd-quoted",
  "PUBLIC-odd-long-role",
  "PUBLIC-location-quay",
  "PUBLIC-location-history",
  "PUBLIC-location-end",
  "PUBLIC-faction-wardens",
  "PUBLIC-thread-ledger",
  "PUBLIC-loot-lantern",
  "PUBLIC-event-fog",
  "PUBLIC-encounter-brawl",
  "PUBLIC-creature-gull",
  "PUBLIC-table-fog",
  "PUBLIC-npc-envoy",
];

async function run(): Promise<NonNullable<Awaited<ReturnType<typeof buildExport>>["bundle"]>> {
  const { bundle } = await buildExport(fixture, CAMPAIGN);
  if (!bundle) throw new Error("expected a bundle");
  return bundle;
}

function campaignNote(extra: string, id = "demo"): string {
  return `---\nbts-type: campaign\nbts-id: ${id}\nbts-standard: 1\nbts-visibility: players\n${extra}---\n\n# Demo\n`;
}

function npc(name: string, vis = "players", body = "PUBLIC-body"): Record<string, string> {
  return {
    [`c/${name}.md`]: `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: ${vis}\n---\n\n${body}\n`,
  };
}

describe("buildExport on the adversarial vault", () => {
  it("leaves no SECRET- text anywhere in the bundle", async () => {
    const text = serializeBundle(await run());
    expect(text).not.toContain("SECRET-");
    expect(text).not.toMatch(/secret/i);
  });

  it("keeps every public marker", async () => {
    const text = serializeBundle(await run());
    for (const marker of PUBLIC_MARKERS) expect(text, marker).toContain(marker);
  });

  it("carries no vault paths, file extensions or timestamps", async () => {
    const text = serializeBundle(await run());
    expect(text).not.toContain("campaigns/");
    expect(text).not.toContain(".md");
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(text).not.toMatch(/bts-publish(?!-bundle)/);
    expect(text).not.toContain("bts-campaign");
    expect(text).not.toContain("bts-visibility");
  });

  it("describes the campaign and picks the home note", async () => {
    const bundle = await run();
    expect(bundle.format).toBe("bts-publish-bundle");
    expect(bundle.version).toBe(1);
    expect(bundle.campaign).toEqual({
      id: "lantern-coast",
      name: "The Lantern Coast",
      system: "dnd5e-2024",
      status: "active",
    });
    expect(bundle.home).toBe("the-lantern-coast");
  });

  it("orders notes by type, then session number, then title, with unique slugs", async () => {
    const bundle = await run();
    const order = [
      "campaign",
      "session",
      "pc",
      "npc",
      "location",
      "faction",
      "thread",
      "loot",
      "event",
      "encounter",
      "creature",
      "table",
    ];
    const types = bundle.notes.map((n) => order.indexOf(n.type));
    expect(types).toEqual([...types].sort((a, b) => a - b));
    expect(types).not.toContain(-1);
    expect(bundle.notes.filter((n) => n.type === "session").map((n) => n.title)).toEqual([
      "Session 1",
      "Session 2",
      "Session 5",
      "Session 6",
    ]);
    const slugs = bundle.notes.map((n) => n.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(bundle.notes.length).toBeGreaterThanOrEqual(14);
  });

  it("rewrites links to exported notes and drops everything else", async () => {
    const bundle = await run();
    const session1 = bundle.notes.find((n) => n.title === "Session 1")!.markdown;
    expect(session1).toContain("[Maro Pell](bts-note:maro-pell)");
    expect(session1).toContain("[the quay](bts-note:salt-quay)");
    expect(session1).toContain("[Session 1](bts-note:session-1)");
    expect(session1).toContain("[Lanterns](https://example.com/lanterns)");
    expect(session1).toContain("[the envoy](bts-note:cross-filed-envoy)");
    expect(session1).toContain("[Salt Quay](bts-note:salt-quay)");
    for (const gone of [
      "Traitor",
      "Dessa",
      "clerk",
      "Harbor Ledger",
      "Dry Harbor",
      "other one",
      "javascript",
      "obsidian",
      "[[",
      "%%",
      "<!--",
      "[!bts",
    ]) {
      expect(session1, gone).not.toContain(gone);
    }
  });

  it("never resolves a same-named link into the other campaign", async () => {
    const bundle = await run();
    const text = serializeBundle(bundle);
    // Harbor Ledger is private here and public (in a campaign that did not opt in) there.
    expect(text).not.toContain("Harbor Ledger");
    expect(bundle.notes.some((n) => n.title === "Harbor Ledger")).toBe(false);
    // Each of the two same-named exported notes is the lantern-coast one.
    expect(bundle.notes.filter((n) => n.title === "Maro Pell")).toHaveLength(1);
    expect(bundle.notes.find((n) => n.title === "Maro Pell")?.markdown).toContain(
      "PUBLIC-npc-maro",
    );
  });

  it("removes embeds and keeps the text around them", async () => {
    const bundle = await run();
    const quay = bundle.notes.find((n) => n.title === "Salt Quay")!.markdown;
    expect(quay).not.toContain("![");
    expect(quay).not.toContain("png");
    expect(quay).not.toContain("^quay-end");
    expect(quay).toContain("[Maro Pell](bts-note:maro-pell)");
    const session2 = bundle.notes.find((n) => n.title === "Session 2")!.markdown;
    expect(session2).toContain("[Maro Pell](bts-note:maro-pell)");
    expect(session2).not.toContain("png");
  });

  it("drops links to notes that stay private from the campaign note", async () => {
    const campaign = (await run()).notes.find((n) => n.type === "campaign")!;
    expect(campaign.markdown).toContain("[Session 1](bts-note:session-1)");
    expect(campaign.markdown).toContain("[Session 2](bts-note:session-2)");
    expect(campaign.markdown).not.toContain("Session zero");
    expect(campaign.markdown).not.toContain("Session 3");
    expect(campaign.markdown).not.toContain("Smugglers");
    expect(campaign.frontmatter).toEqual({});
  });

  it("publishes only allowlisted frontmatter", async () => {
    const bundle = await run();
    const by = (title: string) => bundle.notes.find((n) => n.title === title)!;
    expect(by("Session 1").frontmatter).toEqual({
      "bts-session": 1,
      "bts-status": "played",
      "bts-played": "2026-05-02",
      "fc-date": "1204-06-01",
      "fc-calendar": "Coast Calendar",
    });
    // An unquoted date is a Date object and is dropped.
    expect(by("Session 2").frontmatter).not.toHaveProperty("fc-end");
    expect(by("Ilsa Varn").frontmatter).toEqual({
      "bts-class": "Rogue",
      "bts-ancestry": "Tideborn",
      "bts-role": "scout",
      "bts-status": "active",
      level: 3,
    });
    expect(by("Odd Long Role").frontmatter).toEqual({});
    expect(by("Quay Gull").frontmatter).toEqual({});
    expect(by("Great Fog").frontmatter).toEqual({
      "fc-date": "1204-06-03",
      "fc-end": "1204-06-04",
      "fc-calendar": "Coast Calendar",
      "fc-display-name": "The Great Fog",
    });
  });

  it("removes comments, callouts, code and dynamic text but keeps neighbours", async () => {
    const bundle = await run();
    const by = (title: string) => bundle.notes.find((n) => n.title === title)!.markdown;
    expect(by("Session 6")).toBe(
      "# Session 6\n\nPUBLIC-session-6-open The tide went out.  The gulls stayed.\n\nPUBLIC-session-6-end The lamps were lit.",
    );
    expect(by("Session 5")).toBe("# Session 5\n\nPUBLIC-session-5-before Only this is visible.");
    expect(by("Brass Lantern")).toBe("# Brass Lantern\n\nPUBLIC-loot-lantern Never goes out.");
    expect(by("Harbormaster Wren")).toBe(
      "# Harbormaster Wren\n\nPUBLIC-npc-wren Keeps the quay in order.\n\nPUBLIC-npc-wren-end",
    );
  });

  it("matches the golden file", async () => {
    const actual = serializeBundle(await run());
    if (process.env.UPDATE_GOLDEN === "1") {
      await fs.mkdir(path.dirname(goldenPath), { recursive: true });
      await fs.writeFile(goldenPath, actual);
    }
    expect(actual).toBe(await fs.readFile(goldenPath, "utf8"));
  });

  it("is deterministic, whatever order the vault lists its files in", async () => {
    const first = serializeBundle(await run());
    const second = serializeBundle(await run());
    expect(second).toBe(first);
    const files = await fixture.listFiles();
    const shuffled: Record<string, string> = {};
    for (const file of [...files].reverse()) shuffled[file] = await fixture.read(file);
    const again = await buildExport(new InMemoryVault(shuffled), CAMPAIGN);
    expect(serializeBundle(again.bundle!)).toBe(first);
  });

  it("reports each exclusion reason on the matching note", async () => {
    const { report } = await buildExport(fixture, CAMPAIGN);
    const reasons = new Map(report.excluded.map((e) => [e.path, e.reason]));
    const expected: Record<string, ExcludeReason> = {
      [`${L}/sessions/Session 3.md`]: "private",
      [`${L}/sessions/Session zero.md`]: "session-zero",
      [`${L}/sessions/Handout.md`]: "unknown-type",
      [`${L}/sessions/README.md`]: "unknown-type",
      [`${L}/creatures/Statblock Only.md`]: "unknown-type",
      [`${L}/npcs/Odd Duplicate Keys.md`]: "frontmatter-error",
      [`${L}/npcs/Odd Bom.md`]: "frontmatter-error",
      "Stray Note.md": "not-tied-to-campaign",
      [`${L}/npcs/Cursed %% Name.md`]: "failed-self-check",
      [`${L}/sessions/Session 4.md`]: "unclean-comment-markers",
      [`${L}/npcs/Odd Code Percent.md`]: "unclean-comment-markers",
      [`${L}/npcs/Odd Players Cap.md`]: "private",
      [`${L}/npcs/Odd Players List.md`]: "private",
      [`${L}/npcs/Odd Players Space.md`]: "private",
      [`${L}/npcs/Odd Players Yes.md`]: "private",
      [`${L}/npcs/Odd Players Upper.md`]: "private",
      [`${L}/npcs/Odd Crlf Private.md`]: "private",
      [`${L}/npcs/SECRET-Traitor Dessa.md`]: "private",
      [`${L}/pcs/SECRET-Hidden Hero.md`]: "private",
      [`${L}/locations/SECRET-Smugglers Cove.md`]: "private",
      [`${L}/factions/SECRET-Black Tide.md`]: "private",
      [`${L}/threads/Harbor Ledger.md`]: "private",
      [`${L}/events/SECRET-Lamp Sabotage.md`]: "private",
    };
    for (const [file, reason] of Object.entries(expected))
      expect(reasons.get(file), file).toBe(reason);
    const all = new Set(Object.values(expected));
    for (const reason of [
      "private",
      "session-zero",
      "unknown-type",
      "frontmatter-error",
      "not-tied-to-campaign",
      "failed-self-check",
      "unclean-comment-markers",
    ] as const) {
      expect(all.has(reason)).toBe(true);
    }
    // Notes of the other campaign, templates and the misfiled note are not this campaign's business.
    expect([...reasons.keys()].some((p) => p.startsWith("campaigns/dry-harbor"))).toBe(false);
    expect(reasons.has(`${L}/npcs/Misfiled Ally.md`)).toBe(false);
    expect(reasons.has(`${L}/_templates/session.md`)).toBe(false);
  });

  it("lists every exported note with its counts", async () => {
    const { bundle, report } = await buildExport(fixture, CAMPAIGN);
    expect(report.included.map((i) => i.slug)).toEqual(bundle!.notes.map((n) => n.slug));
    const s1 = report.included.find((i) => i.title === "Session 1")!;
    expect(s1.counts.callouts).toBeGreaterThanOrEqual(2);
    expect(s1.counts.comments).toBeGreaterThanOrEqual(2);
    expect(s1.counts.htmlComments).toBe(2);
    expect(s1.counts.dynamic).toBe(3);
    expect(s1.counts.dropped).toBeGreaterThan(5);
    expect(s1.counts.kept).toBeGreaterThan(3);
    expect(s1.droppedKeys).toEqual(["aliases", "bts-steps-done", "tags"]);
    const s2 = report.included.find((i) => i.title === "Session 2")!;
    expect(s2.droppedKeys).toEqual(["fc-end"]);
    expect(s2.counts.codeBlocks).toBe(4);
  });

  it("formats a report that never echoes removed text", async () => {
    const { report } = await buildExport(fixture, CAMPAIGN);
    const text = formatReport(report);
    // Private file names may appear; text from note bodies, frontmatter or comments may not.
    expect(text).not.toMatch(/SECRET-[a-z]/);
    expect(text).toContain("The Lantern Coast");
    expect(text).toContain("lantern-coast");
    expect(text).toContain("Session 3.md");
    expect(text).toContain("private");
    expect(text).not.toContain("\u2014");
  });
});

describe("buildExport refusals", () => {
  it("refuses the campaign that did not opt in, and reports nothing else", async () => {
    const { bundle, report } = await buildExport(fixture, "campaigns/dry-harbor/Dry Harbor.md");
    expect(bundle).toBeNull();
    expect(report.refusal).toBe("not-opted-in");
    expect(report.included).toEqual([]);
    expect(report.excluded).toEqual([]);
    expect(formatReport(report)).not.toContain("SECRET-");
    expect(formatReport(report)).toContain("bts-publish: true");
  });

  it("opts in only for the YAML boolean true", async () => {
    for (const value of [
      '"true"',
      "'true'",
      "yes",
      "Yes",
      "True",
      "TRUE",
      "1",
      "[true]",
      "false",
      "on",
    ]) {
      const vault = new InMemoryVault({
        "c/Demo.md": campaignNote(`bts-publish: ${value}\n`),
        ...npc("Wren"),
      });
      const { bundle, report } = await buildExport(vault, "c/Demo.md");
      expect(bundle, value).toBeNull();
      expect(report.refusal, value).toBe("not-opted-in");
    }
    const absent = new InMemoryVault({ "c/Demo.md": campaignNote(""), ...npc("Wren") });
    expect((await buildExport(absent, "c/Demo.md")).report.refusal).toBe("not-opted-in");
  });

  it("opts in with true, with a trailing comment too", async () => {
    for (const value of ["true", "true # yes please", "true   "]) {
      const vault = new InMemoryVault({
        "c/Demo.md": campaignNote(`bts-publish: ${value}\n`),
        ...npc("Wren"),
      });
      const { bundle, report } = await buildExport(vault, "c/Demo.md");
      expect(report.refusal, value).toBeUndefined();
      expect(bundle?.notes.map((n) => n.title)).toEqual(["Demo", "Wren"]);
    }
  });

  it("does not opt in when the key is hidden in another value", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("note: |\n  bts-publish: true\n"),
      ...npc("Wren"),
    });
    expect((await buildExport(vault, "c/Demo.md")).report.refusal).toBe("not-opted-in");
  });

  it("refuses a campaign with a duplicate id, even when both opt in", async () => {
    const vault = new InMemoryVault({
      "a/Demo.md": campaignNote("bts-publish: true\n", "same"),
      "b/Other.md": campaignNote("bts-publish: true\n", "same"),
    });
    for (const file of ["a/Demo.md", "b/Other.md"]) {
      const { bundle, report } = await buildExport(vault, file);
      expect(bundle).toBeNull();
      expect(report.refusal).toBe("duplicate-id");
    }
  });

  it("refuses a campaign with a missing or malformed id", async () => {
    const missing = new InMemoryVault({
      "c/Demo.md": "---\nbts-type: campaign\nbts-standard: 1\nbts-publish: true\n---\n",
    });
    expect((await buildExport(missing, "c/Demo.md")).report.refusal).toBe("missing-id");
    for (const id of ["Bad Id", "UPPER", "a_b", "../x", "-a"]) {
      const vault = new InMemoryVault({ "c/Demo.md": campaignNote("bts-publish: true\n", id) });
      const { bundle, report } = await buildExport(vault, "c/Demo.md");
      expect(bundle, id).toBeNull();
      expect(report.refusal, id).toBe("missing-id");
    }
  });

  it("refuses a path that is not a campaign note", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc("Wren"),
    });
    for (const file of ["c/Wren.md", "c/Missing.md"]) {
      const { bundle, report } = await buildExport(vault, file);
      expect(bundle).toBeNull();
      expect(report.refusal).toBe("no-campaign");
    }
  });

  it("refuses a campaign note whose name holds a forbidden construct", async () => {
    const vault = new InMemoryVault({ "c/Demo %% x.md": campaignNote("bts-publish: true\n") });
    const { bundle, report } = await buildExport(vault, "c/Demo %% x.md");
    expect(bundle).toBeNull();
    expect(report.refusal).toBe("unsafe-name");
  });

  it("leaves out a note with a lone %% in code instead of guessing where its comments end", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc("Wren", "players", "PUBLIC-wren\n\n```\n%%\n```\n%%\nSECRET-bundle leak"),
      ...npc("Maro", "players", "PUBLIC-maro `%%` here\n\n%% SECRET-inline note"),
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    const text = serializeBundle(bundle!);
    expect(text).not.toContain("SECRET-");
    expect(text).not.toContain("PUBLIC-wren");
    expect(text).not.toContain("PUBLIC-maro");
    expect(report.excluded.map((e) => e.reason)).toEqual([
      "unclean-comment-markers",
      "unclean-comment-markers",
    ]);
  });

  describe("a player note whose %% markers are not in clean pairs", () => {
    const bodies: Record<string, string> = {
      Lone: "PUBLIC-lone\n\n%% SECRET-lone-comment",
      Fenced: "PUBLIC-fenced\n\n```\n%%\n```\n\n%%\nSECRET-fenced-tail",
      Clean: "PUBLIC-clean %%SECRET-clean-comment%% end",
    };

    it("leaves the note out whole, names it by path and keeps the others", async () => {
      const vault = new InMemoryVault({
        "c/Demo.md": campaignNote("bts-publish: true\n"),
        ...npc("Lone", "players", bodies.Lone),
        ...npc("Fenced", "players", bodies.Fenced),
        ...npc("Clean", "players", bodies.Clean),
        ...npc("Wren", "players", "PUBLIC-wren see [[Lone]] and [[Clean]]"),
      });
      const { bundle, report } = await buildExport(vault, "c/Demo.md");
      const titles = bundle!.notes.map((n) => n.title);
      expect(titles).toEqual(["Demo", "Clean", "Wren"]);
      expect(report.excluded).toEqual([
        { path: "c/Fenced.md", reason: "unclean-comment-markers" },
        { path: "c/Lone.md", reason: "unclean-comment-markers" },
      ]);
      const text = serializeBundle(bundle!);
      expect(text).not.toContain("SECRET-");
      expect(text).not.toContain("PUBLIC-lone");
      expect(text).not.toContain("PUBLIC-fenced");
      expect(text).toContain("PUBLIC-clean");
      const wren = bundle!.notes.find((n) => n.title === "Wren")!.markdown;
      expect(wren).not.toContain("bts-note:lone");
      expect(wren).toContain("bts-note:clean");
      expect(wren).not.toContain("Lone");
    });

    it("reports the note by path with an action the DM can take, and never repeats text", async () => {
      const vault = new InMemoryVault({
        "c/Demo.md": campaignNote("bts-publish: true\n"),
        ...npc("Lone", "players", bodies.Lone),
      });
      const { report } = await buildExport(vault, "c/Demo.md");
      const text = formatReport(report);
      expect(text).toContain("c/Lone.md: has %% markers that some readers would treat as literal");
      expect(text).toContain("close, move or remove them");
      expect(text).not.toContain("SECRET-");
      expect(text).not.toContain("PUBLIC-lone");
      expect(text).not.toContain("\u2014");
    });

    it("leaves out the campaign note itself and sets home to null", async () => {
      const vault = new InMemoryVault({
        "c/Demo.md": `${campaignNote("bts-publish: true\n")}\n%% SECRET-campaign-comment\n`,
        ...npc("Wren"),
      });
      const { bundle, report } = await buildExport(vault, "c/Demo.md");
      expect(bundle!.home).toBeNull();
      expect(bundle!.notes.map((n) => n.title)).toEqual(["Wren"]);
      expect(report.excluded).toEqual([{ path: "c/Demo.md", reason: "unclean-comment-markers" }]);
      expect(serializeBundle(bundle!)).not.toContain("SECRET-");
    });

    it("does not touch a private note with unclean markers (it stays private)", async () => {
      const vault = new InMemoryVault({
        "c/Demo.md": campaignNote("bts-publish: true\n"),
        ...npc("Hidden", "gm", "%% lone"),
      });
      const { report } = await buildExport(vault, "c/Demo.md");
      expect(report.excluded).toEqual([{ path: "c/Hidden.md", reason: "private" }]);
    });
  });

  it.each([
    ["a name over 200 characters", `Demo ${"x".repeat(200)}`],
    ["a name with a control character", "Demo\u0007bell"],
    ["a name with a bidi override", "Demo\u202Egnp"],
    ["a name with a zero width space", "Demo\u200Bx"],
    ["a name with a byte order mark", "Demo\uFEFFx"],
  ])("refuses a campaign with %s", async (_label, name) => {
    const file = `c/${name}.md`;
    const vault = new InMemoryVault({ [file]: campaignNote("bts-publish: true\n") });
    const { bundle, report } = await buildExport(vault, file);
    expect(bundle).toBeNull();
    expect(report.refusal).toBe("unsafe-name");
  });

  it.each([
    ["longer than 200 characters", "N".repeat(201)],
    ["with a control character", "Bell\u0007"],
    ["with a bidi isolate", "Rev\u2066x"],
    ["with a left-to-right mark", "Mark\u200Ex"],
  ])("leaves out a note whose title is %s", async (_label, title) => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc(title),
      ...npc("Wren"),
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    expect(report.excluded).toEqual([{ path: `c/${title}.md`, reason: "failed-self-check" }]);
    expect(bundle!.notes.map((n) => n.title)).toEqual(["Demo", "Wren"]);
  });

  it("keeps a campaign name and title of exactly 200 characters", async () => {
    const name = "D".repeat(200);
    const vault = new InMemoryVault({
      [`c/${name}.md`]: campaignNote("bts-publish: true\n"),
    });
    const { bundle } = await buildExport(vault, `c/${name}.md`);
    expect(bundle!.campaign.name).toBe(name);
  });

  it("exports only the requested campaign when two opt in", async () => {
    const vault = new InMemoryVault({
      "a/Alpha.md": campaignNote("bts-publish: true\n", "alpha"),
      "a/Wren.md": `---\nbts-type: npc\nbts-campaign: "[[Alpha]]"\nbts-visibility: players\n---\nPUBLIC-alpha\n`,
      "b/Beta.md": campaignNote("bts-publish: true\n", "beta"),
      "b/Dax.md": `---\nbts-type: npc\nbts-campaign: "[[Beta]]"\nbts-visibility: players\n---\nSECRET-beta\n`,
    });
    const { bundle } = await buildExport(vault, "a/Alpha.md");
    const text = serializeBundle(bundle!);
    expect(text).toContain("PUBLIC-alpha");
    expect(text).not.toContain("SECRET-beta");
  });
});

describe("buildExport membership", () => {
  it("does not publish a stray note just because there is one campaign", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      "elsewhere/Stray.md": `---\nbts-type: npc\nbts-visibility: players\n---\nSECRET-stray\n`,
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    expect(serializeBundle(bundle!)).not.toContain("SECRET-");
    expect(report.excluded).toEqual([
      { path: "elsewhere/Stray.md", reason: "not-tied-to-campaign" },
    ]);
  });

  it("does not inherit visibility from the campaign note", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc("Gm", "gm", "SECRET-body"),
      ...npc("None", "none", "SECRET-body2"),
    });
    const { bundle } = await buildExport(vault, "c/Demo.md");
    expect(bundle!.notes.map((n) => n.title)).toEqual(["Demo"]);
  });

  it("keeps a note without a bts-visibility key private", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      "c/Open.md": `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\n---\nSECRET-open\n`,
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    expect(bundle!.notes.map((n) => n.title)).toEqual(["Demo"]);
    expect(report.excluded).toEqual([{ path: "c/Open.md", reason: "private" }]);
  });

  it("breaks slug ties with numbers", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc("Wren"),
      "c/sub/Wren.md": npc("Wren")["c/Wren.md"]!,
      "c/Wren 2.md": npc("Wren 2")["c/Wren 2.md"]!,
    });
    const { bundle } = await buildExport(vault, "c/Demo.md");
    const slugs = bundle!.notes.map((n) => n.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toEqual(expect.arrayContaining(["wren", "wren-2", "wren-2-2"]));
  });

  it("gives a title with no usable characters a fallback slug", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc("\u5E7B\u60F3"),
    });
    const { bundle } = await buildExport(vault, "c/Demo.md");
    expect(bundle!.notes.map((n) => n.slug)).toEqual(["demo", "note"]);
  });

  it("drops a link to a note that fails its self-check, and the note itself", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      ...npc("Odd![x"),
      ...npc("Wren", "players", "See [[Odd![x]] and [[Odd![x|that one]]. PUBLIC-wren"),
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    const text = serializeBundle(bundle!);
    expect(text).not.toContain("Odd");
    expect(text).toContain("PUBLIC-wren");
    expect(report.excluded).toEqual([{ path: "c/Odd![x.md", reason: "failed-self-check" }]);
  });

  it("keeps a text in a visible note when a frontmatter value holds a link", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": campaignNote("bts-publish: true\n"),
      "c/Wren.md": `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: players\nbts-role: "[[SECRET-Boss]]"\n---\nPUBLIC-x\n`,
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    expect(serializeBundle(bundle!)).not.toContain("SECRET-");
    expect(report.included.find((i) => i.title === "Wren")?.droppedKeys).toEqual(["bts-role"]);
  });

  it("serialises with two-space indent and one trailing newline", async () => {
    const bundle = await run();
    const text = serializeBundle(bundle);
    expect(text.endsWith("}\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text).toBe(JSON.stringify(bundle, null, 2) + "\n");
    expect(bundleFileName(bundle)).toBe("lantern-coast.bundle.json");
  });
});
