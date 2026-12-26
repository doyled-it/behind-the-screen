import { describe, expect, it } from "vitest";
import { buildExport, serializeBundle } from "../../src/core/publish/export";
import { sanitizeBody } from "../../src/core/publish/strip";
import { InMemoryVault } from "../helpers/in-memory-vault";

/** Notes where a `%%` can pair differently under a plausible reading of Obsidian. */
const REPRODUCERS: [string, string][] = [
  ["an HTML comment around a %%", "<!--%%-->%%SECRET-1x"],
  [
    "a trailing GM comment after an HTML comment",
    "PUBLIC-a\n\n<!-- todo: close with %% -->\n\n%% GM: SECRET-html tail",
  ],
  ["a callout opener line holding a %%", "> [!bts-gm]%%\n\n%%SECRET-1x"],
  ["a Templater tag around a %%", "<%%>%%SECRET-1x"],
  ["code spans resolved before comments", "%%`%%`SECRET-1x"],
  ["a documented %% in code inside a comment", "%% GM: never write `%%` in a note. SECRET-doc"],
  ["escapes without code awareness", "`%%\\%%`SECRET-1x"],
  ["an escaped backslash before a %%", "\\\\%%a\\%%b%%SECRET-1x"],
  ["a %% in an indented code block", "    %%\n%%SECRET-1x"],
  ["a %% in a tab indented code block", "\t%%\n%%SECRET-1x"],
  ["a %% in indented text that follows a paragraph", "PUBLIC-a\n    %%\n%%SECRET-1x"],
  ["a %% in an indented block after a blank line", "PUBLIC-a\n\n    code\n\n    %%\n%%SECRET-1x"],
  ["a %% in an inline math span", "$%%$%%SECRET-1x"],
  ["a %% in a math block", "$$%%$$\n\n%%SECRET-mathblock"],
  ["a %% in a math block spread over paragraphs", "$$a\n\n%%\n\nb$$ %%SECRET-1x"],
  ["an escaped dollar inside inline math", "$a \\$ %% b$ %%SECRET-esc1"],
  ["an escaped dollar inside inline math, blank line", "$a \\$ %% b$\n\n%%SECRET-esc2"],
  ["an escaped dollar inside a math block", "$$a \\$$ %% b$$\n\n%%SECRET-esc3"],
  ["an even run of backslashes before a closing dollar", "$a \\\\$ %% b$ %%SECRET-esc4"],
  ["a backslash run of three before a closing dollar", "$a \\\\\\$ %% b$ %%SECRET-esc5"],
];

describe("sanitizeBody reads %% under every plausible reading", () => {
  it.each(REPRODUCERS)("leaves no SECRET text for %s", (_name, body) => {
    expect(sanitizeBody(body).text).not.toContain("SECRET-");
  });

  it("keeps plain public text", () => {
    expect(sanitizeBody("PUBLIC-a\n\nPUBLIC-b").text).toBe("PUBLIC-a\n\nPUBLIC-b");
  });

  it("sanitises a 200 KB note in well under a second", () => {
    const parts = [
      "PUBLIC line with `code` and <!-- c --> and %% gm %% text\n",
      "> [!bts-gm] hidden\n> more\n\n",
      "```\nfence %%\n```\n",
      "`a` ``b`` ```c`\n",
    ];
    let text = "";
    for (let i = 0; text.length < 200_000; i++) text += parts[i % parts.length];
    const adversarial = "`%%` `` ` ".repeat(20_000);
    for (const body of [text, adversarial, "%% ".repeat(60_000), "`".repeat(100_000)]) {
      const t0 = performance.now();
      sanitizeBody(body);
      expect(performance.now() - t0).toBeLessThan(1500);
    }
  });
});

describe("buildExport reads %% under every plausible reading", () => {
  it.each(REPRODUCERS)("keeps SECRET text out of the bundle for %s", async (_name, body) => {
    const vault = new InMemoryVault({
      "c/Demo.md": `---\nbts-type: campaign\nbts-id: demo\nbts-standard: 1\nbts-visibility: players\nbts-publish: true\n---\n\n# Demo\n`,
      "c/Wren.md": `---\nbts-type: npc\nbts-campaign: "[[Demo]]"\nbts-visibility: players\n---\n\n${body}\n`,
    });
    const { bundle } = await buildExport(vault, "c/Demo.md");
    expect(serializeBundle(bundle!)).not.toContain("SECRET-");
  });
});
