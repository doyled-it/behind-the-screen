import { describe, expect, it, vi } from "vitest";
import { InMemoryVault } from "../helpers/in-memory-vault";

vi.mock("../../src/core/publish/strip", async (orig) => {
  const real = await orig<typeof import("../../src/core/publish/strip")>();
  return {
    ...real,
    sanitizeBody: (input: string) => {
      if (input.includes("BOOM")) throw new RangeError("boom");
      return real.sanitizeBody(input);
    },
  };
});

import { buildExport } from "../../src/core/publish/export";

describe("render guards the sanitiser", () => {
  it("leaves out only the note whose sanitiser throws", async () => {
    const vault = new InMemoryVault({
      "c/Demo.md": `---\nbts-type: campaign\nbts-id: demo\nbts-standard: 1\nbts-visibility: players\nbts-publish: true\n---\n\n# Demo\n`,
      "c/Bad.md": `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: players\n---\n\nBOOM\n`,
      "c/Ok.md": `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: players\n---\n\nPUBLIC-ok\n`,
    });
    const { bundle, report } = await buildExport(vault, "c/Demo.md");
    expect(bundle).not.toBeNull();
    expect(bundle!.notes.map((n) => n.title)).toEqual(["Demo", "Ok"]);
    expect(JSON.stringify(report)).toContain("failed-self-check");
    expect(JSON.stringify(report)).toContain("c/Bad.md");
  });
});
