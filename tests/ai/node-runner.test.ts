import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createNodeRunner, type NodeModules } from "../../src/ui/ai/node-runner";
import type { RunnerTimers } from "../../src/ui/ai/node-runner";
import type { CliSpec } from "../../src/core/ai/cli";

const posix = process.platform !== "win32";
const d = posix ? describe : describe.skip;

let dir: string;
let tmp: string;

function modules(env: Record<string, string | undefined> = {}): NodeModules {
  return {
    childProcess: childProcess,
    fs: fs,
    os: { ...os, tmpdir: () => tmp, homedir: () => dir },
    path: path,
    env: { PATH: "/usr/bin:/bin", ...env },
    platform: process.platform,
  };
}

function script(name: string, body: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
  return file;
}

function spec(program: string, args: string[] = [], stdin = "", env = {}): CliSpec {
  return { program, args, env, stdin };
}

const nodeTimers: RunnerTimers = {
  set: (fn, ms) => setTimeout(fn, ms) as unknown as number,
  clear: (h) => clearTimeout(h),
};
const noGuard = { guard: () => null };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bts-runner-prog-"));
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bts-runner-tmp-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
});

d("node runner", () => {
  it("passes arguments literally and the prompt on stdin", async () => {
    const prog = script(
      "echo.js",
      `let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{process.stdout.write(JSON.stringify({args:process.argv.slice(2),s,e:process.env.BTS_X}))})`,
    );
    const args = ["", "$(touch x)", "; ls", "a b"];
    const r = createNodeRunner(modules(), { timers: nodeTimers });
    const out = await r.run(spec(prog, args, "héllo ✓", { BTS_X: "1" }), {
      signal: new AbortController().signal,
      ...noGuard,
    });
    expect(JSON.parse(out.stdout)).toEqual({ args, s: "héllo ✓", e: "1" });
    expect(out.code).toBe(0);
    expect(fs.existsSync(path.join(dir, "x"))).toBe(false);
    expect(fs.existsSync("x")).toBe(false);
  });

  it("runs in an empty folder that is removed afterwards", async () => {
    const prog = script(
      "cwd.js",
      `const fs=require("fs");process.stdout.write(JSON.stringify({cwd:process.cwd(),n:fs.readdirSync(".").length}))`,
    );
    const r = createNodeRunner(modules(), { timers: nodeTimers });
    const out = await r.run(spec(prog), { signal: new AbortController().signal, ...noGuard });
    const got = JSON.parse(out.stdout) as { cwd: string; n: number };
    expect(got.n).toBe(0);
    expect(fs.realpathSync(path.dirname(got.cwd))).toBe(fs.realpathSync(tmp));
    expect(fs.existsSync(got.cwd)).toBe(false);
  });

  it("kills a program that never exits when aborted, and its child", async () => {
    const pidFile = path.join(dir, "child.pid");
    const prog = script(
      "hang.js",
      `const cp=require("child_process");const c=cp.spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});require("fs").writeFileSync(${JSON.stringify(pidFile)},String(c.pid));setInterval(()=>{},1000)`,
    );
    const ac = new AbortController();
    const r = createNodeRunner(modules(), { killGraceMs: 200, timers: nodeTimers });
    const p = r.run(spec(prog), { signal: ac.signal, ...noGuard });
    const failed = expect(p).rejects.toThrow("Cancelled.");
    for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++)
      await new Promise((x) => setTimeout(x, 20));
    await new Promise((x) => setTimeout(x, 100));
    ac.abort();
    await failed;
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    let alive = true;
    for (let i = 0; i < 50 && alive; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((x) => setTimeout(x, 50));
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it("settles when a child keeps stdout open after exit", async () => {
    const prog = script(
      "orphan.js",
      `const cp=require("child_process");cp.spawn(process.execPath,["-e","setTimeout(()=>{},30000)"],{stdio:["ignore","inherit","ignore"],detached:false}).unref();process.stdout.write("done")`,
    );
    const r = createNodeRunner(modules(), { killGraceMs: 200, timers: nodeTimers });
    const start = Date.now();
    const out = await r.run(spec(prog), { signal: new AbortController().signal, ...noGuard });
    expect(out.stdout).toBe("done");
    expect(Date.now() - start).toBeLessThan(10000);
  });

  it("kills on a guard line before the program finishes", async () => {
    const prog = script("guard.js", `process.stdout.write("ok\\nBAD\\n");setInterval(()=>{},1000)`);
    const r = createNodeRunner(modules(), { killGraceMs: 200, timers: nodeTimers });
    await expect(
      r.run(spec(prog), {
        signal: new AbortController().signal,
        guard: (line) => (line === "BAD" ? "A tool was listed." : null),
      }),
    ).rejects.toThrow("A tool was listed.");
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it("kills a program that floods output", async () => {
    const prog = script(
      "flood.js",
      `const b="x".repeat(65536);(function w(){while(process.stdout.write(b)){}process.stdout.once("drain",w)})()`,
    );
    const r = createNodeRunner(modules(), {
      maxBytes: 200000,
      killGraceMs: 200,
      timers: nodeTimers,
    });
    await expect(
      r.run(spec(prog), { signal: new AbortController().signal, ...noGuard }),
    ).rejects.toThrow("The program sent too much output.");
  });

  it("finds a program's sibling interpreter through PATH", async () => {
    const sib = path.join(dir, "bin");
    fs.mkdirSync(sib);
    fs.writeFileSync(path.join(sib, "mynode"), "#!/bin/sh\necho sibling-ok\n", { mode: 0o755 });
    const prog = path.join(sib, "cli");
    fs.writeFileSync(prog, "#!/bin/sh\nmynode\n", { mode: 0o755 });
    const r = createNodeRunner(modules(), { timers: nodeTimers });
    const out = await r.run(spec(prog), { signal: new AbortController().signal, ...noGuard });
    expect(out.stdout.trim()).toBe("sibling-ok");
  });

  it("says it could not start a missing program", async () => {
    const r = createNodeRunner(modules(), { timers: nodeTimers });
    await expect(
      r.run(spec(path.join(dir, "nope")), { signal: new AbortController().signal, ...noGuard }),
    ).rejects.toThrow(/Could not start/);
  });

  it("returns a non-zero exit code and the stderr tail", async () => {
    const prog = script("fail.js", `console.error("boom");process.exit(3)`);
    const r = createNodeRunner(modules(), { timers: nodeTimers });
    const out = await r.run(spec(prog), { signal: new AbortController().signal, ...noGuard });
    expect(out.code).toBe(3);
    expect(out.stderr).toContain("boom");
  });

  it("resolves bare names, absolute paths and refuses shims", () => {
    const bin = path.join(dir, ".local", "bin");
    fs.mkdirSync(bin, { recursive: true });
    const tool = path.join(bin, "mytool");
    fs.writeFileSync(tool, "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(bin, "plain"), "x", { mode: 0o644 });
    const r = createNodeRunner(modules(), { timers: nodeTimers });
    expect(r.resolve("mytool")).toBe(tool);
    expect(r.resolve(tool)).toBe(tool);
    expect(r.resolve("plain")).toBeNull();
    expect(r.resolve("missing")).toBeNull();
    expect(r.resolve("some/relative")).toBeNull();
    expect(r.resolve(path.join(bin, "x.cmd"))).toBeNull();
  });

  it("never looks in a relative PATH folder", () => {
    script("rel-tool", "");
    const rel = path.relative(process.cwd(), dir);
    const r = createNodeRunner(modules({ PATH: rel }), { timers: nodeTimers });
    expect(r.resolve("rel-tool")).toBeNull();
  });
});
