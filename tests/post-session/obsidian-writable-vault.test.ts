import { describe, expect, it } from "vitest";
import { ObsidianWritableVault } from "../../src/ui/post-session/obsidian-writable-vault";
import { MockApp, apiVersion } from "../mocks/obsidian";

function make(files: ConstructorParameters<typeof MockApp>[0] = {}) {
  const app = new MockApp(files);
  return { app, vault: new ObsidianWritableVault(app as never) };
}

describe("ObsidianWritableVault on an older Obsidian", () => {
  it("falls back to a checked modify and a plain trash", async () => {
    apiVersion.supported = false;
    try {
      const { app, vault } = make({ "x.md": { text: "one" } });
      await vault.modify("x.md", "one", "two");
      expect(app.files["x.md"]?.text).toBe("two");
      await expect(vault.modify("x.md", "one", "three")).rejects.toThrow(/changed/i);
      await vault.remove("x.md");
      expect(app.files["x.md"]).toBeUndefined();
    } finally {
      apiVersion.supported = true;
    }
  });
});

describe("ObsidianWritableVault", () => {
  it("creates a file and any missing folders", async () => {
    const { app, vault } = make();
    await vault.create("a/b/New.md", "hello");
    expect(app.files["a/b/New.md"]?.text).toBe("hello");
    expect(app.folders.has("a")).toBe(true);
    expect(app.folders.has("a/b")).toBe(true);
  });

  it("rejects create when the path exists", async () => {
    const { vault } = make({ "x.md": { text: "t" } });
    await expect(vault.create("x.md", "u")).rejects.toThrow();
  });

  it("modifies only when the text still matches, checked inside the process callback", async () => {
    const { app, vault } = make({ "x.md": { text: "one" } });
    await vault.modify("x.md", "one", "two");
    expect(app.files["x.md"]?.text).toBe("two");
    await expect(vault.modify("x.md", "one", "three")).rejects.toThrow(/changed/i);
    expect(app.files["x.md"]?.text).toBe("two");
  });

  it("removes through the trash and rejects a missing file", async () => {
    const { app, vault } = make({ "x.md": { text: "one" } });
    await vault.remove("x.md");
    expect(app.files["x.md"]).toBeUndefined();
    await expect(vault.remove("gone.md")).rejects.toThrow();
  });

  it("reads fresh text and lists markdown files", async () => {
    const { app, vault } = make({ "x.md": { text: "one" }, "y.png": {} });
    expect(await vault.read("x.md")).toBe("one");
    app.files["x.md"]!.text = "later";
    expect(await vault.read("x.md")).toBe("later");
    expect(await vault.listFiles()).toEqual(["x.md"]);
  });
});
