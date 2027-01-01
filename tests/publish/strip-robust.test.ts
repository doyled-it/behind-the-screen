import { describe, expect, it } from "vitest";
import { buildExport } from "../../src/core/publish/export";
import { sanitizeBody } from "../../src/core/publish/strip";
import { InMemoryVault } from "../helpers/in-memory-vault";

const campaign = `---\nbts-type: campaign\nbts-id: demo\nbts-standard: 1\nbts-visibility: players\nbts-publish: true\n---\n\n# Demo\n`;
const npc = (body: string): string =>
  `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: players\n---\n\n${body}\n`;

function vaultWith(body: string): InMemoryVault {
  return new InMemoryVault({
    "c/Demo.md": campaign,
    "c/Wren.md": npc(body),
    "c/Ok.md": npc("PUBLIC-ok"),
  });
}

/** 600 KB of marks that make big range lists. */
const MARKS = "`~$%".repeat(150_000);
const BIG = [
  ["600000 percent signs", "%".repeat(600_000)],
  ["600 KB of backticks", "`".repeat(600_000)],
  ["600 KB of tildes", "~".repeat(600_000)],
  ["600 KB of dollar signs", "$".repeat(600_000)],
  ["600 KB of mixed marks", MARKS],
  ["600 KB of percent pairs and text", "%% a ".repeat(120_000)],
] as const;

describe("sanitizeBody never throws on a large note", () => {
  it.each(BIG)("returns a string for %s", (_name, body) => {
    const out = sanitizeBody(body);
    expect(typeof out.text).toBe("string");
  });

  it.each(BIG)("buildExport survives %s", async (_name, body) => {
    const { bundle } = await buildExport(vaultWith(body), "c/Demo.md");
    expect(bundle).not.toBeNull();
  });
});

/**
 * These guard against time that grows with the square of the note size, which would take minutes at
 * 1 MB. Linear growth takes 2 to 11 s depending on the machine, so the limit leaves room for a slow one.
 */
const SPEED_LIMIT_MS = 20_000;

describe("sanitizeBody speed on a 1 MB note", () => {
  it("handles an adversarial fenced note", () => {
    const body = "```js\ncode %% here\n```\n".repeat(Math.ceil(1_000_000 / 23));
    const t0 = performance.now();
    sanitizeBody(body);
    expect(performance.now() - t0).toBeLessThan(SPEED_LIMIT_MS);
  }, 60_000);

  it("handles a note that uses every switch", () => {
    const parts = [
      "%% gm ",
      "`a` ",
      "```\nf %%\n```\n",
      "<!-- c %% -->",
      "<% t %%> ",
      "> [!bts-x] %%\n> y\n\n",
      "\\%% ",
      "%%% ",
      "    %% ind\n",
      "\t%%\n",
      "$%%$ ",
      "$$\n%%\n$$\n\n",
      "PUBLIC ",
    ];
    let body = "";
    for (let i = 0; body.length < 1_000_000; i++) body += parts[(i * 7) % parts.length];
    const t0 = performance.now();
    sanitizeBody(body);
    expect(performance.now() - t0).toBeLessThan(SPEED_LIMIT_MS);
  }, 60_000);
});
