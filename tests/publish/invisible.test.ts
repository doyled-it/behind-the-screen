import { describe, expect, it } from "vitest";
import { buildExport, serializeBundle } from "../../src/core/publish/export";
import { hasSpoofingCharacter, isSafeText } from "../../src/core/publish/allowlist";
import { InMemoryVault } from "../helpers/in-memory-vault";

// The characters the rule rejects. The site repo duplicates this list in its bundle test and
// both lists must stay equal: C0 controls except tab, LF and CR; DEL; U+200B, U+200E, U+200F,
// U+2028, U+2029; U+202A to U+202E; U+2066 to U+2069; U+FEFF. U+200C and U+200D are allowed.
const REJECTED_RANGES: [number, number][] = [
  [0x0000, 0x0008],
  [0x000b, 0x000c],
  [0x000e, 0x001f],
  [0x007f, 0x007f],
  [0x200b, 0x200b],
  [0x200e, 0x200f],
  [0x2028, 0x2029],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];
const REJECTED = REJECTED_RANGES.flatMap(([a, b]) =>
  Array.from({ length: b - a + 1 }, (_, k) => String.fromCodePoint(a + k)),
);
const ALLOWED_IN_BODY = ["\t", "\n", "\r", "\u200c", "\u200d", "\u00a0", "\ufe0f", "\u2764"];

describe("hasSpoofingCharacter", () => {
  it.each(REJECTED.map((c) => [c.codePointAt(0)!.toString(16), c]))("rejects U+%s", (_code, ch) => {
    expect(hasSpoofingCharacter(`a${ch}b`)).toBe(true);
  });

  it("allows the characters real text needs", () => {
    for (const ch of ALLOWED_IN_BODY) expect(hasSpoofingCharacter(`a${ch}b`)).toBe(false);
    expect(hasSpoofingCharacter("PUBLIC family \u{1f468}\u200d\u{1f469}\u200d\u{1f467}")).toBe(
      false,
    );
    expect(hasSpoofingCharacter("\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645")).toBe(false);
  });

  it("rejects the examples that matter: LRM, ZWSP, RLO, BOM", () => {
    for (const ch of ["\u200e", "\u200b", "\u202e", "\ufeff"]) {
      expect(hasSpoofingCharacter(`a${ch}b`)).toBe(true);
    }
  });
});

describe("isSafeText", () => {
  it("applies the same set, and keeps single-line values free of tab and line breaks", () => {
    for (const ch of REJECTED) expect(isSafeText(`a${ch}b`)).toBe(false);
    for (const ch of ["\t", "\n", "\r"]) expect(isSafeText(`a${ch}b`)).toBe(false);
    expect(isSafeText("family \u{1f468}\u200d\u{1f469}")).toBe(true);
    expect(isSafeText("a\u200cb")).toBe(true);
  });
});

function vaultWith(body: string): InMemoryVault {
  return new InMemoryVault({
    "c/Demo.md": `---\nbts-type: campaign\nbts-id: demo\nbts-standard: 1\nbts-visibility: players\nbts-publish: true\n---\n\n# Demo\n`,
    "c/Wren.md": `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: players\n---\n\n${body}\n`,
  });
}

describe("buildExport and invisible characters in a body", () => {
  it("keeps a note with a ZWJ emoji and a ZWNJ word", async () => {
    const body =
      "PUBLIC family \u{1f468}\u200d\u{1f469}\u200d\u{1f467} \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645";
    const { bundle, report } = await buildExport(vaultWith(body), "c/Demo.md");
    expect(report.excluded).toEqual([]);
    expect(serializeBundle(bundle!)).toContain("\u200d");
  });

  it.each([
    ["LRM", "\u200e"],
    ["ZWSP", "\u200b"],
    ["RLO", "\u202e"],
    ["BOM", "\ufeff"],
    ["a line separator", "\u2028"],
  ])("leaves out a note whose body holds %s", async (_name, ch) => {
    const { bundle, report } = await buildExport(vaultWith(`PUBLIC a${ch}b`), "c/Demo.md");
    expect(bundle!.notes.some((n) => n.title === "Wren")).toBe(false);
    expect(report.excluded).toEqual([{ path: "c/Wren.md", reason: "failed-self-check" }]);
  });
});
