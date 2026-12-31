import { describe, expect, it } from "vitest";
import { toggleIncluded, type Review } from "../../src/ui/encounter-builder/apply-flow";

const SESSION = "camp/sessions/Session 1.md";
const NOTE = "camp/encounters/Ford.md";

const review = (): Review => ({
  set: {
    label: "Encounter: Ford",
    notes: [],
    changes: [
      { path: SESSION, kind: "modify", before: "a", after: "b" },
      { path: NOTE, kind: "create", after: "c" },
    ],
  },
  included: new Set([SESSION, NOTE]),
});

const ticked = (r: Review) => [...r.included].sort();

describe("ticking files in the encounter review", () => {
  it("brings the session link back with the note when unticking the note removed it", () => {
    const r = review();
    toggleIncluded(r, NOTE, false, SESSION);
    expect(ticked(r)).toEqual([]);
    toggleIncluded(r, NOTE, true, SESSION);
    expect(ticked(r)).toEqual([NOTE, SESSION].sort());
  });

  it("leaves a session link the DM unticked unticked when the note is ticked again", () => {
    const r = review();
    toggleIncluded(r, SESSION, false, SESSION);
    toggleIncluded(r, NOTE, false, SESSION);
    toggleIncluded(r, NOTE, true, SESSION);
    expect(ticked(r)).toEqual([NOTE]);
  });

  it("never writes a link without the note it points at", () => {
    const r = review();
    toggleIncluded(r, NOTE, false, SESSION);
    toggleIncluded(r, SESSION, true, SESSION);
    expect(ticked(r)).toEqual([NOTE, SESSION].sort());
  });
});
