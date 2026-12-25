import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import type { VaultAdapter } from "../../src/core/vault-adapter";
import { InMemoryVault } from "./in-memory-vault";
import { NodeFsVault } from "./node-fs-vault";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

describe("InMemoryVault", () => {
  it("lists and reads files", async () => {
    const vault: VaultAdapter = new InMemoryVault({ "a/one.md": "one", "two.md": "two" });
    expect((await vault.listFiles()).sort()).toEqual(["a/one.md", "two.md"]);
    expect(await vault.read("a/one.md")).toBe("one");
  });

  it("rejects when reading a missing file", async () => {
    const vault = new InMemoryVault({});
    await expect(vault.read("missing.md")).rejects.toThrow(/missing\.md/);
  });
});

describe("NodeFsVault", () => {
  const vault = new NodeFsVault(`${repoRoot}template-vault`);

  it("lists the template vault with relative forward-slash paths", async () => {
    const files = await vault.listFiles();
    expect(files).toContain("campaigns/salt-road/The Salt Road.md");
    expect(files.every((f) => !f.startsWith("/") && !f.includes("\\"))).toBe(true);
  });

  it("skips .obsidian by default and includes it when asked", async () => {
    expect((await vault.listFiles()).some((f) => f.startsWith(".obsidian/"))).toBe(false);
    const all = new NodeFsVault(`${repoRoot}template-vault`, { includeDotfiles: true });
    expect((await all.listFiles()).some((f) => f.startsWith(".obsidian/"))).toBe(true);
  });

  it("reads a file", async () => {
    const text = await vault.read("campaigns/salt-road/The Salt Road.md");
    expect(text.length).toBeGreaterThan(0);
  });
});
