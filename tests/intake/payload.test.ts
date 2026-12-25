import { describe, expect, it } from "vitest";
import { parsePayload } from "../../src/core/intake/payload";
import { vector } from "./helpers";

const base = JSON.parse(vector.record.payload) as Record<string, unknown>;
const text = (o: Record<string, unknown>) => JSON.stringify(o);

describe("parsePayload", () => {
  it("parses the fixture payload", () => {
    const r = parsePayload(vector.record.payload);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.character).toBe("Wren Ash");
      expect(r.value.level).toBe(1);
      expect(r.value.connection).toBe("");
    }
  });

  it("flattens whitespace and newlines to one line and trims", () => {
    const r = parsePayload(
      text({ ...base, bond: "  one\n\ntwo\r\n  three\t ", character: " Wren\nAsh " }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.bond).toBe("one two three");
      expect(r.value.character).toBe("Wren Ash");
    }
  });

  it("removes invisible and directional characters so the dry run shows what the note will hold", () => {
    const r = parsePayload(
      text({ ...base, character: "Ev\u202Eil\u200B\u206A\u{E0041}Name", bond: "a\u2066b" }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.character).toBe("EvilName");
      expect(r.value.bond).toBe("ab");
    }
  });

  it("rejects extra and missing keys and a wrong version", () => {
    expect(parsePayload(text({ ...base, spark: "x" })).ok).toBe(false);
    expect(parsePayload(text({ ...base, secret: "x" })).ok).toBe(false);
    const { bond: _bond, ...missing } = base;
    expect(parsePayload(text(missing)).ok).toBe(false);
    expect(parsePayload(text({ ...base, v: 2 })).ok).toBe(false);
  });

  it("rejects non-JSON, arrays and non-objects", () => {
    expect(parsePayload("nope").ok).toBe(false);
    expect(parsePayload("[]").ok).toBe(false);
    expect(parsePayload("null").ok).toBe(false);
    expect(parsePayload('"x"').ok).toBe(false);
  });

  it("enforces lengths", () => {
    expect(parsePayload(text({ ...base, bond: "x".repeat(600) })).ok).toBe(true);
    expect(parsePayload(text({ ...base, bond: "x".repeat(700) })).ok).toBe(false);
    expect(parsePayload(text({ ...base, character: "x".repeat(81) })).ok).toBe(false);
    expect(parsePayload(text({ ...base, want: "x".repeat(601) })).ok).toBe(false);
    expect(parsePayload(text({ ...base, connection: "x".repeat(601) })).ok).toBe(false);
  });

  it("requires non-empty required fields, but allows an empty connection", () => {
    for (const k of [
      "character",
      "player",
      "class",
      "species",
      "district",
      "pronouns",
      "background",
      "bond",
      "want",
    ]) {
      expect(parsePayload(text({ ...base, [k]: "  " })).ok, k).toBe(false);
    }
    expect(parsePayload(text({ ...base, connection: "" })).ok).toBe(true);
  });

  it("enforces integer ranges and types", () => {
    const bad: [string, unknown][] = [
      ["level", 0],
      ["level", 21],
      ["hp", 0],
      ["hp", 1000],
      ["ac", 0],
      ["ac", 41],
      ["modifier", -11],
      ["modifier", 21],
      ["age", 0],
      ["age", 1000],
      ["level", 1.5],
      ["hp", "12"],
      ["ac", null],
      ["age", true],
    ];
    for (const [k, v] of bad)
      expect(parsePayload(text({ ...base, [k]: v })).ok, `${k}=${String(v)}`).toBe(false);
    expect(
      parsePayload(text({ ...base, modifier: -10, level: 20, hp: 999, ac: 40, age: 999 })).ok,
    ).toBe(true);
    expect(parsePayload(text({ ...base, character: 5 })).ok).toBe(false);
  });
});
