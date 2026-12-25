import { describe, expect, it, vi } from "vitest";
import { ObsidianWritableVault } from "../src/ui/obsidian-vault-adapter";
import { MockApp } from "./mocks/obsidian";

describe("ObsidianWritableVault", () => {
  it("writes through vault.modify", async () => {
    const app = new MockApp({ "a.md": { text: "old" } });
    const vault = new ObsidianWritableVault(app as never);
    await vault.write("a.md", "new");
    expect(app.files["a.md"]?.text).toBe("new");
  });

  it("reads the on-disk text, not the cache", async () => {
    const app = new MockApp({ "a.md": { text: "disk" } });
    const cached = vi.spyOn(app.vault, "cachedRead");
    const vault = new ObsidianWritableVault(app as never);
    expect(await vault.read("a.md")).toBe("disk");
    expect(cached).not.toHaveBeenCalled();
  });

  it("rejects when the file is missing", async () => {
    const vault = new ObsidianWritableVault(new MockApp({}) as never);
    await expect(vault.write("gone.md", "x")).rejects.toThrow("No such file: gone.md");
    await expect(vault.read("gone.md")).rejects.toThrow("No such file: gone.md");
  });
});
