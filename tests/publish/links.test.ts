import { describe, expect, it } from "vitest";
import {
  cleanup,
  rewriteLinks,
  selfCheck,
  type LinkContext,
  type LinkTarget,
} from "../../src/core/publish/links";

const notes: Record<string, LinkTarget> = {
  a: { slug: "a", title: "A" },
  "maro pell": { slug: "maro-pell", title: "Maro Pell" },
  "npcs/maro pell": { slug: "maro-pell", title: "Maro Pell" },
  "session 1": { slug: "session-1", title: "Session 1" },
};

function ctx(): LinkContext {
  return {
    sourcePath: "campaigns/x/Source.md",
    resolve(target) {
      const key = target.trim().toLowerCase().replace(/\.md$/, "").replace(/^\/+/, "");
      return notes[key] ?? null;
    },
  };
}

function rewrite(text: string): string {
  return rewriteLinks(text, ctx()).text;
}

describe("rewriteLinks: wikilinks", () => {
  it("turns a resolved link into a bts-note link", () => {
    expect(rewrite("see [[A]] now")).toBe("see [A](bts-note:a) now");
  });

  it("uses the alias as the link text", () => {
    expect(rewrite("[[A|the first]]")).toBe("[the first](bts-note:a)");
  });

  it("uses the title when the alias is empty", () => {
    expect(rewrite("[[A|]]")).toBe("[A](bts-note:a)");
  });

  it("links to the note only for heading and block references", () => {
    expect(rewrite("[[A#Heading]]")).toBe("[A](bts-note:a)");
    expect(rewrite("[[A#^abc123]]")).toBe("[A](bts-note:a)");
    expect(rewrite("[[A#Heading|text]]")).toBe("[text](bts-note:a)");
  });

  it("resolves a path form and an escaped pipe", () => {
    expect(rewrite("[[npcs/Maro Pell]]")).toBe("[Maro Pell](bts-note:maro-pell)");
    expect(rewrite("| [[A\\|alias]] |")).toBe("| [alias](bts-note:a) |");
  });

  it("removes an unresolved link with no alias entirely", () => {
    const out = rewrite("before [[SECRET-Title]] after");
    expect(out).not.toContain("SECRET-");
    expect(out).toBe("before  after");
  });

  it("removes an unresolved link with an alias entirely", () => {
    const out = rewrite("before [[SECRET-Title|a harmless alias]] after");
    expect(out).not.toContain("SECRET-");
    expect(out).not.toContain("harmless");
  });

  it("removes a same-note section link", () => {
    expect(rewrite("go to [[#SECRET-Heading]] now")).toBe("go to  now");
    expect(rewrite("go to [[#^SECRET-id]] now")).toBe("go to  now");
  });

  it("removes an unclosed link to the end of the line", () => {
    const out = rewrite("keep [[SECRET-Title and more\nnext line");
    expect(out).toBe("keep \nnext line");
  });

  it("strips brackets from an alias", () => {
    expect(rewrite("[[A|x [y] z]]")).toBe("[x y z](bts-note:a)");
  });

  it("rewrites a link inside inline code too", () => {
    const out = rewrite("a `[[SECRET-Title]]` and `[[A]]`");
    expect(out).not.toContain("SECRET-");
    expect(out).toContain("[A](bts-note:a)");
  });

  it("removes a link to a heading of a note that does not resolve", () => {
    expect(rewrite("[[SECRET-Note#SECRET-Heading]]")).toBe("");
  });

  it("does not let a hand-written bts-note link through", () => {
    const out = rewrite("[x](bts-note:secret-npc)");
    expect(out).not.toContain("secret-npc");
  });

  it("ignores private-use characters in the input", () => {
    expect(rewrite("a \uE0000\uE001 b")).toBe("a 0 b");
  });
});

describe("rewriteLinks: embeds", () => {
  it("turns a resolved note embed into a plain link", () => {
    expect(rewrite("![[A]]")).toBe("[A](bts-note:a)");
  });

  it("removes an unresolved embed", () => {
    expect(rewrite("x ![[SECRET-Note]] y")).toBe("x  y");
  });

  it("removes image, pdf and audio embeds", () => {
    expect(rewrite("![[map.png]]")).toBe("");
    expect(rewrite("![[SECRET-doc.pdf]]")).toBe("");
    expect(rewrite("![[A.png|200]]")).toBe("");
    expect(rewrite("![[clip.mp3]]")).toBe("");
  });

  it("removes heading and block embeds even of a public note", () => {
    expect(rewrite("![[A#Heading]]")).toBe("");
    expect(rewrite("![[A#^id]]")).toBe("");
  });

  it("removes markdown images in every form", () => {
    expect(rewrite("![alt](map.png)")).toBe("");
    expect(rewrite("![](map.png)")).toBe("");
    expect(rewrite("![SECRET-alt](https://example.com/x.png)")).toBe("");
    expect(rewrite("![alt][ref]")).toBe("");
    expect(rewrite("![SECRET-alt]")).toBe("");
    expect(rewrite("![SECRET-alt](a(b).png)")).toBe("");
  });

  it("removes an unclosed image opener to the end of the line", () => {
    expect(rewrite("keep ![SECRET-alt\nnext")).toBe("keep \nnext");
  });
});

describe("rewriteLinks: markdown links", () => {
  it("rewrites a resolved link, with and without the extension", () => {
    expect(rewrite("[t](A.md)")).toBe("[t](bts-note:a)");
    expect(rewrite("[t](npcs/Maro%20Pell)")).toBe("[t](bts-note:maro-pell)");
    expect(rewrite("[t](<npcs/Maro Pell.md>)")).toBe("[t](bts-note:maro-pell)");
  });

  it("removes an unresolved link with its text", () => {
    const out = rewrite("see [SECRET-text](SECRET-Note.md) now");
    expect(out).toBe("see  now");
  });

  it("keeps http and https links", () => {
    expect(rewrite("[t](https://example.com/x)")).toBe("[t](https://example.com/x)");
    expect(rewrite("[t](HTTP://example.com/x)")).toBe("[t](HTTP://example.com/x)");
    expect(rewrite('[t](https://example.com/x "a title")')).toBe("[t](https://example.com/x)");
    expect(rewrite("[t](https://example.com/a_(b))")).toBe("[t](https://example.com/a_(b))");
  });

  it("removes other schemes with their text", () => {
    for (const url of [
      "javascript:alert(1)",
      "obsidian://open?vault=V&file=SECRET-x",
      "data:text/html,x",
      "file:///etc/passwd",
      "mailto:a@b.example",
      "//evil.example/x",
      "vbscript:x",
      "C:\\Users\\x",
    ]) {
      const out = rewrite(`a [SECRET-text](${url}) b`);
      expect(out, url).toBe("a  b");
    }
  });

  it("removes an http link whose address holds a forbidden construct", () => {
    expect(rewrite("[t](https://example.com/?u=obsidian://x)")).toBe("");
  });

  it("removes an anchor-only link", () => {
    expect(rewrite("[SECRET-t](#SECRET-heading)")).toBe("");
  });

  it("removes a bare obsidian url", () => {
    expect(rewrite("go obsidian://open?vault=SECRET-V now")).toBe("go  now");
    expect(rewrite("<obsidian://open?x=SECRET-1> now")).toBe(" now");
    expect(rewrite("OBSIDIAN://open?x=SECRET-1")).toBe("");
  });

  it("leaves plain brackets alone", () => {
    expect(rewrite("a [b] c (d)")).toBe("a [b] c (d)");
  });
});

describe("rewriteLinks: counts", () => {
  it("counts kept links, dropped links and dropped embeds", () => {
    const { counts } = rewriteLinks(
      "[[A]] [[SECRET-1]] ![[SECRET-2]] ![[x.png]] [t](https://example.com) [t](javascript:x) ![a](b.png)",
      ctx(),
    );
    expect(counts).toEqual({ kept: 2, dropped: 2, embedsDropped: 3 });
  });
});

describe("cleanup", () => {
  it("removes list items that a removal left empty", () => {
    const input = [
      "- keep",
      "-",
      "- ",
      "* ",
      "1.",
      "  - ",
      "  - nested keep",
      "> - ",
      "> - quoted keep",
    ];
    expect(cleanup(input.join("\n"))).toBe(
      ["- keep", "  - nested keep", "> - quoted keep"].join("\n"),
    );
  });

  it("drops link reference definitions", () => {
    expect(cleanup('a\n\n[ref]: https://example.com "t"\n[SECRET-ref]: SECRET-x\nb')).toBe(
      "a\n\nb",
    );
  });

  it("drops trailing block ids", () => {
    expect(cleanup("a line ^s-1a2b3c\nnext ^abc\n^only-id\n> quoted ^q1")).toBe(
      "a line\nnext\n\n> quoted",
    );
  });

  it("keeps a caret that is not a block id", () => {
    expect(cleanup("2^8 is 256")).toBe("2^8 is 256");
  });

  it("drops headings left empty", () => {
    expect(cleanup("# Title\n\n## \n\n###\n\ntext\n#### ####\n")).toBe("# Title\n\ntext");
  });

  it("collapses runs of blank lines and trims the ends", () => {
    expect(cleanup("\n\n\na\n\n\n\n\nb  \n\n\n")).toBe("a\n\nb");
    expect(cleanup("a\n   \n\t\n \nb")).toBe("a\n\nb");
  });

  it("returns an empty string for an empty note", () => {
    expect(cleanup("\n\n")).toBe("");
  });
});

describe("selfCheck", () => {
  it("passes clean text", () => {
    expect(selfCheck("# Title\n\nA [link](bts-note:a) and `code` and > quote.")).toBeNull();
  });

  it("flags every forbidden construct", () => {
    expect(selfCheck("a %% b")).toBe("%%");
    expect(selfCheck("a <!-- b")).toBe("<!--");
    expect(selfCheck("> [!bts-gm]")).toBe("[!bts-");
    expect(selfCheck("> [!BTS-GM]")).toBe("[!bts-");
    expect(selfCheck("[! bts-gm]")).toBe("[!bts-");
    expect(selfCheck("a\n```js\nx")).toBe("code fence");
    expect(selfCheck("a\n~~~\nx")).toBe("code fence");
    expect(selfCheck("a\n> ```\nx")).toBe("code fence");
    expect(selfCheck("a\n  - ```\nx")).toBe("code fence");
    expect(selfCheck("see [[Note]]")).toBe("[[");
    expect(selfCheck("![img](a.png)")).toBe("![");
    expect(selfCheck("x obsidian://open")).toBe("obsidian://");
    expect(selfCheck("x OBSIDIAN://open")).toBe("obsidian://");
    expect(selfCheck("x <% tp %>")).toBe("<%");
  });

  it("does not flag a fence marker in the middle of a line", () => {
    expect(selfCheck("use ``` inside a sentence")).toBeNull();
  });
});
