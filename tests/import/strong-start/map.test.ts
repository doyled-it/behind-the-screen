import { describe, expect, it } from "vitest";
import { textId } from "../../../src/core/import/strong-start/coerce";
import { mapStrongStartNote, type MapInput } from "../../../src/core/import/strong-start/map";

const LINK = "[[Ashfall Reach]]";

function input(
  path: string,
  lazy: Record<string, unknown>,
  extra: Partial<MapInput> = {},
): MapInput {
  return {
    path,
    frontmatter: { lazyCampaign: lazy },
    lazy,
    campaignLink: LINK,
    campaignIdTaken: new Set(),
    ...extra,
  };
}

const codes = (m: { warnings: { code: string }[] }) => m.warnings.map((w) => w.code);

describe("campaign", () => {
  it("maps id, system and status", () => {
    const m = mapStrongStartNote(
      "campaign",
      input(
        "Ashfall Reach/Ashfall Reach.md",
        { type: "campaign", id: "c-4k2j9x", system: "dnd5e", status: "active" },
        { campaignLink: undefined },
      ),
    );
    expect(m.added).toEqual([
      ["bts-type", "campaign"],
      ["bts-id", "4k2j9x"],
      ["bts-standard", 1],
      ["bts-system", "dnd5e"],
      ["bts-status", "active"],
    ]);
    expect(m.body).toBe("");
    expect(m.warnings).toEqual([]);
  });
  it("uses a slug of the file name when the id is missing, with a warning", () => {
    const m = mapStrongStartNote(
      "campaign",
      input("Tidewater/Tide Water.md", { type: "campaign" }, { campaignLink: undefined }),
    );
    expect(m.added).toContainEqual(["bts-id", "tide-water"]);
    expect(codes(m)).toEqual(["id-adjusted"]);
  });
  it("suffixes a missing id when the slug is taken", () => {
    const m = mapStrongStartNote(
      "campaign",
      input(
        "A/Tidewater.md",
        { type: "campaign" },
        { campaignIdTaken: new Set(["tidewater", "tidewater-2"]) },
      ),
    );
    expect(m.added).toContainEqual(["bts-id", "tidewater-3"]);
  });
  it("suffixes a duplicate declared id with a warning", () => {
    const m = mapStrongStartNote(
      "campaign",
      input(
        "A/Tidewater.md",
        { type: "campaign", id: "c-abc" },
        { campaignIdTaken: new Set(["abc"]) },
      ),
    );
    expect(m.added).toContainEqual(["bts-id", "abc-2"]);
    expect(codes(m)).toEqual(["id-adjusted"]);
  });
  it("warns on an unknown status and does not write it", () => {
    const m = mapStrongStartNote("campaign", input("A/B.md", { id: "c-x", status: "paused" }));
    expect(m.added.find(([k]) => k === "bts-status")).toBeUndefined();
    expect(codes(m)).toEqual(["bad-field"]);
  });
});

describe("session", () => {
  const lazy = {
    type: "session",
    session: 4,
    date: new Date("2026-07-18T00:00:00Z"),
    status: "played",
    stepsDone: ["characters", "strong-start"],
    npcs: [[["Ann"]], "Krek the ferryman"],
    locations: ["[[Mill]]", "the crossroads"],
    monsters: ["4 × goblin"],
    secrets: [
      { id: "s-1c9d4e", text: "The mill hides a shrine to Zargon." },
      {
        id: "s-8f3k2a",
        text: "The mayor is a doppelganger.",
        revealed: true,
        note: "Kara recognized the ring",
      },
      { id: "s-old", text: "Old news", archived: true },
      "A bare secret",
    ],
  };
  it("maps every field", () => {
    const m = mapStrongStartNote("session", input("Ashfall Reach/Sessions/Session 4.md", lazy));
    expect(m.added).toEqual([
      ["bts-type", "session"],
      ["bts-campaign", LINK],
      ["bts-session", 4],
      ["bts-status", "played"],
      ["bts-played", "2026-07-18"],
      ["bts-steps-done", ["characters", "strong-start"]],
      ["bts-npcs", ["[[Ann]]"]],
      ["bts-locations", ["[[Mill]]"]],
    ]);
    expect(m.body).toBe(
      [
        "> [!bts-gm] Secrets",
        "> - [ ] The mill hides a shrine to Zargon. ^s-1c9d4e",
        "> - [x] The mayor is a doppelganger. (revealed: Kara recognized the ring) ^s-8f3k2a",
        `> - [ ] A bare secret ^${textId("s", "A bare secret")}`,
        "",
        "## Strong Start fields",
        "",
        "- npcs:",
        "  - Krek the ferryman",
        "- locations:",
        "  - the crossroads",
        "- monsters:",
        "  - 4 × goblin",
        "",
      ].join("\n"),
    );
    expect(m.warnings).toEqual([]);
  });
  it("maps a minimal session with no body", () => {
    const m = mapStrongStartNote(
      "session",
      input("S/Session 2.md", { type: "session", session: "2", status: "prep" }),
    );
    expect(m.added).toEqual([
      ["bts-type", "session"],
      ["bts-campaign", LINK],
      ["bts-session", 2],
      ["bts-status", "prepped"],
    ]);
    expect(m.body).toBe("");
  });
  it("takes the session number from the file name", () => {
    const m = mapStrongStartNote("session", input("S/Session 12.md", { type: "session" }));
    expect(m.added).toContainEqual(["bts-session", 12]);
  });
  it("skips a session with no number", () => {
    const m = mapStrongStartNote("session", input("S/Intro.md", { type: "session" }));
    expect(m.skip?.reason).toBe("no-session-number");
  });
  it("reads a scalar stepsDone and writes a blank secret as (no text)", () => {
    const m = mapStrongStartNote(
      "session",
      input("S/Session 1.md", {
        stepsDone: "characters",
        secrets: [{ id: "s-z" }, { id: "s-y", text: "a\nb" }],
      }),
    );
    expect(m.added).toContainEqual(["bts-steps-done", ["characters"]]);
    expect(m.body).toBe("> [!bts-gm] Secrets\n> - [ ] (no text) ^s-z\n> - [ ] a b ^s-y\n");
  });
  it("warns on a bad status", () => {
    const m = mapStrongStartNote("session", input("S/Session 1.md", { status: "maybe" }));
    expect(codes(m)).toEqual(["bad-field"]);
  });
  it("warns on an invalid date", () => {
    const m = mapStrongStartNote("session", input("S/Session 1.md", { date: "last week" }));
    expect(m.added.find(([k]) => k === "bts-played")).toBeUndefined();
    expect(codes(m)).toEqual(["bad-field"]);
  });
});

describe("session-zero", () => {
  it("maps lines and veils, and done ids to checked items", () => {
    const m = mapStrongStartNote(
      "session-zero",
      input("S/Session Zero.md", {
        type: "session-zero",
        lines: "spiders",
        veils: [{ Violence: "off-screen only" }],
        done: ["safety", "tone"],
      }),
    );
    expect(m.added).toEqual([
      ["bts-type", "session-zero"],
      ["bts-campaign", LINK],
      ["bts-lines", ["spiders"]],
      ["bts-veils", ["Violence: off-screen only"]],
    ]);
    expect(m.body).toBe("## Strong Start fields\n\n- [x] safety\n- [x] tone\n");
  });
});

describe("pc", () => {
  it("maps player, role and level", () => {
    const m = mapStrongStartNote(
      "pc",
      input("P/Kara.md", { player: "Sam", role: "Rogue", level: 3 }),
    );
    expect(m.added).toEqual([
      ["bts-type", "pc"],
      ["bts-campaign", LINK],
      ["bts-player", "Sam"],
      ["bts-role", "Rogue"],
      ["level", 3],
    ]);
  });
  it("drops a level outside 1 to 20 with a warning", () => {
    const m = mapStrongStartNote("pc", input("P/Kara.md", { level: 40 }));
    expect(m.added.find(([k]) => k === "level")).toBeUndefined();
    expect(codes(m)).toEqual(["bad-field"]);
  });
});

describe("npc", () => {
  it("maps role, location link and status", () => {
    const m = mapStrongStartNote(
      "npc",
      input("N/Krek.md", { role: "ferryman", location: [["Mill"]], status: "dead" }),
    );
    expect(m.added).toEqual([
      ["bts-type", "npc"],
      ["bts-campaign", LINK],
      ["bts-role", "ferryman"],
      ["bts-location", "[[Mill]]"],
      ["bts-status", "dead"],
    ]);
  });
  it("keeps a plain-text location in the body and warns", () => {
    const m = mapStrongStartNote("npc", input("N/Krek.md", { location: "the docks" }));
    expect(codes(m)).toEqual(["bad-field"]);
    expect(m.body).toBe("## Strong Start fields\n\n- location: the docks\n");
  });
  it("warns on an unknown status", () => {
    const m = mapStrongStartNote("npc", input("N/Krek.md", { status: "missing" }));
    expect(codes(m)).toEqual(["bad-field"]);
  });
});

describe("location", () => {
  it("maps only the common keys", () => {
    const m = mapStrongStartNote(
      "location",
      input("L/Mill.md", { type: "location", aspects: "x" }),
    );
    expect(m.added).toEqual([
      ["bts-type", "location"],
      ["bts-campaign", LINK],
    ]);
    expect(m.body).toBe("");
  });
});

describe("quest", () => {
  it("maps to a thread, with done as resolved", () => {
    const m = mapStrongStartNote("quest", input("Q/Find the key.md", { status: "done" }));
    expect(m.added).toEqual([
      ["bts-type", "thread"],
      ["bts-campaign", LINK],
      ["bts-kind", "quest"],
      ["bts-status", "resolved"],
    ]);
  });
  it("maps open and leaves absent status absent", () => {
    expect(mapStrongStartNote("quest", input("Q/A.md", { status: "open" })).added).toContainEqual([
      "bts-status",
      "open",
    ]);
    expect(
      mapStrongStartNote("quest", input("Q/A.md", {})).added.find(([k]) => k === "bts-status"),
    ).toBeUndefined();
  });
});

describe("monster", () => {
  it("maps stats and splits flavor", () => {
    const m = mapStrongStartNote(
      "monster",
      input("M/Pit Fiend.md", {
        cr: "1/8",
        ac: 19,
        hp: 300,
        flavor: "Large fiend",
        role: "boss",
        features: ["Fly", "Fire"],
      }),
    );
    expect(m.added).toEqual([
      ["bts-type", "creature"],
      ["bts-campaign", LINK],
      ["statblock", true],
      ["name", "Pit Fiend"],
      ["cr", "1/8"],
      ["ac", 19],
      ["hp", 300],
      ["size", "Large"],
      ["type", "fiend"],
    ]);
    expect(m.body).toBe("## Strong Start fields\n\n- role: boss\n- features: Fly, Fire\n");
  });
  it("reads a parenthetical as subtype", () => {
    const m = mapStrongStartNote("monster", input("M/Imp.md", { flavor: "tiny Fiend (devil)" }));
    expect(m.added).toContainEqual(["size", "Tiny"]);
    expect(m.added).toContainEqual(["type", "fiend"]);
    expect(m.added).toContainEqual(["subtype", "devil"]);
  });
  it("lists a flavor that does not parse", () => {
    const m = mapStrongStartNote("monster", input("M/Thing.md", { flavor: "mostly teeth", cr: 2 }));
    expect(m.added.find(([k]) => k === "size")).toBeUndefined();
    expect(m.added).toContainEqual(["cr", 2]);
    expect(m.body).toBe("## Strong Start fields\n\n- flavor: mostly teeth\n");
  });
  it("warns on a bad ac", () => {
    const m = mapStrongStartNote("monster", input("M/Thing.md", { ac: "high" }));
    expect(m.added.find(([k]) => k === "ac")).toBeUndefined();
    expect(codes(m)).toEqual(["bad-field"]);
  });
  it("keeps an existing name and warns", () => {
    const m = mapStrongStartNote(
      "monster",
      input("M/Thing.md", {}, { frontmatter: { lazyCampaign: {}, name: "Mine" } }),
    );
    expect(m.added.find(([k]) => k === "name")).toBeUndefined();
    expect(codes(m)).toEqual(["key-exists"]);
  });
  it("does not warn when the existing value already matches", () => {
    const m = mapStrongStartNote(
      "monster",
      input("M/Thing.md", {}, { frontmatter: { lazyCampaign: {}, name: "Thing" } }),
    );
    expect(m.warnings).toEqual([]);
  });
});

describe("table", () => {
  it("maps tableId to a slug and links the campaign when known", () => {
    const m = mapStrongStartNote("table", input("T/Loot.md", { tableId: "Pocket Loot" }));
    expect(m.added).toEqual([
      ["bts-type", "table"],
      ["bts-campaign", LINK],
      ["bts-table-id", "pocket-loot"],
    ]);
  });
  it("omits the campaign and id when there are none", () => {
    const m = mapStrongStartNote("table", input("T/Loot.md", {}, { campaignLink: undefined }));
    expect(m.added).toEqual([["bts-type", "table"]]);
  });
});
