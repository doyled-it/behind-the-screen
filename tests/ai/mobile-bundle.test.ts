import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

describe("mobile bundle", () => {
  it("loads on mobile without requiring a Node module", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bts-bundle-"));
    try {
      const outfile = join(dir, "main.js");
      // The same options as esbuild.config.mjs, so the test sees what ships.
      const res = await build({
        entryPoints: [join(root, "src/main.ts")],
        bundle: true,
        external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules],
        format: "cjs",
        target: "es2020",
        loader: { ".json": "json" },
        outfile,
        write: false,
        logLevel: "silent",
      });
      const code = res.outputFiles[0]?.text ?? "";
      const requested: string[] = [];
      const obsidian = new Proxy(
        { Platform: { isMobile: true, isDesktopApp: false } },
        {
          get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : class {}),
        },
      );
      const req = (name: string): unknown => {
        requested.push(name);
        if (name === "obsidian") return obsidian;
        throw new Error(`Forbidden require: ${name}`);
      };
      const module = { exports: {} as Record<string, unknown> };
      runInNewContext(code, { module, exports: module.exports, require: req, console });
      expect(requested.every((n) => n === "obsidian")).toBe(true);
      expect(module.exports.default).toBeTypeOf("function");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
