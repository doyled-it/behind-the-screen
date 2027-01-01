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

d("round 1: kill behaviour", () => {
  const guardBad = (line: string) => (line === "BAD" ? "A tool was listed." : null);

  it("M3: kills at once when the guard stops a program that ignores SIGTERM", async () => {
    const late = path.join(dir, "late.txt");
    const prog = script(
      "stubborn.js",
      `process.on("SIGTERM",()=>{});process.stdout.write("BAD\\n");setTimeout(()=>require("fs").writeFileSync(${JSON.stringify(late)},"x"),700);setInterval(()=>{},1000)`,
    );
    const r = createNodeRunner(modules(), { killGraceMs: 5000, timers: nodeTimers });
    await expect(
      r.run(spec(prog), { signal: new AbortController().signal, guard: guardBad }),
    ).rejects.toThrow("A tool was listed.");
    await new Promise((x) => setTimeout(x, 1200));
    expect(fs.existsSync(late)).toBe(false);
  });

  it("M3: kills at once on the output limit", async () => {
    const late = path.join(dir, "late2.txt");
    const prog = script(
      "loud.js",
      `process.on("SIGTERM",()=>{});process.stdout.write("x".repeat(5000));setTimeout(()=>require("fs").writeFileSync(${JSON.stringify(late)},"x"),700);setInterval(()=>{},1000)`,
    );
    const r = createNodeRunner(modules(), {
      maxBytes: 1000,
      killGraceMs: 5000,
      timers: nodeTimers,
    });
    await expect(
      r.run(spec(prog), { signal: new AbortController().signal, ...noGuard }),
    ).rejects.toThrow("too much output");
    await new Promise((x) => setTimeout(x, 1200));
    expect(fs.existsSync(late)).toBe(false);
  });

  it("M4: dispose kills every live program and removes its folder", async () => {
    const pidFile = path.join(dir, "d.pid");
    const prog = script(
      "live.js",
      `process.on("SIGTERM",()=>{});require("fs").writeFileSync(${JSON.stringify(pidFile)},String(process.pid));setInterval(()=>{},1000)`,
    );
    const r = createNodeRunner(modules(), { killGraceMs: 5000, timers: nodeTimers });
    const p = r.run(spec(prog), { signal: new AbortController().signal, ...noGuard });
    const failed = expect(p).rejects.toBeInstanceOf(Error);
    for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++)
      await new Promise((x) => setTimeout(x, 20));
    await new Promise((x) => setTimeout(x, 100));
    r.dispose?.();
    await failed;
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    let alive = true;
    for (let i = 0; i < 40 && alive; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((x) => setTimeout(x, 25));
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
    expect(fs.readdirSync(tmp)).toEqual([]);
  });
});

describe("round 1: Windows behaviour with fake modules", () => {
  interface Call {
    program: string;
    args: string[];
    opts: Record<string, unknown>;
  }
  function winModules(existing: string[], env: Record<string, string> = {}) {
    const calls: Call[] = [];
    const removed: string[] = [];
    const closers: (() => void)[] = [];
    const mkChild = (pid: number) => {
      const handlers: Record<string, ((...a: unknown[]) => void)[]> = {};
      const stream = { on: () => undefined, destroy: () => undefined };
      return {
        pid,
        stdout: stream,
        stderr: stream,
        stdin: { on: () => undefined, end: () => undefined },
        on: (n: string, cb: (...a: unknown[]) => void) => {
          (handlers[n] ??= []).push(cb);
          if (n === "close") closers.push(() => cb(null));
        },
        unref: () => undefined,
        kill: () => undefined,
      };
    };
    const fake: NodeModules = {
      childProcess: {
        spawn: (program: string, args: string[], opts: Record<string, unknown>) => {
          calls.push({ program, args, opts });
          return mkChild(calls.length === 1 ? 4321 : 9);
        },
      } as never,
      fs: {
        statSync: (f: string) => {
          if (!existing.includes(f)) throw new Error("ENOENT");
          return { isFile: () => true };
        },
        accessSync: () => undefined,
        constants: { X_OK: 1 },
        mkdtempSync: (p: string) => `${p}1`,
        rmSync: (f: string) => void removed.push(f),
      } as never,
      os: { tmpdir: () => "C:\\Temp", homedir: () => "C:\\Users\\dm" } as never,
      path: path.win32,
      env: { PATH: "C:\\bin", SystemRoot: "C:\\Windows", ...env },
      platform: "win32",
    };
    return { fake, calls, removed, closers };
  }

  it("I6: does not search folders at the drive root", () => {
    const { fake } = winModules([
      "\\usr\\local\\bin\\claude.exe",
      "\\opt\\homebrew\\bin\\claude.exe",
    ]);
    expect(createNodeRunner(fake, { timers: nodeTimers }).resolve("claude")).toBeNull();
  });

  it("I6: still finds a program in PATH and in the user's own folder", () => {
    const { fake } = winModules(["C:\\bin\\claude.exe", "C:\\Users\\dm\\.local\\bin\\pi.exe"]);
    const r = createNodeRunner(fake, { timers: nodeTimers });
    expect(r.resolve("claude")).toBe("C:\\bin\\claude.exe");
    expect(r.resolve("pi")).toBe("C:\\Users\\dm\\.local\\bin\\pi.exe");
  });

  it("M5: a name already ending in .exe is not given a second one", () => {
    const { fake } = winModules(["C:\\bin\\claude.exe"]);
    expect(createNodeRunner(fake, { timers: nodeTimers }).resolve("claude.exe")).toBe(
      "C:\\bin\\claude.exe",
    );
  });

  it("M5: hides the window and kills the tree with taskkill by absolute path", async () => {
    const { fake, calls } = winModules(["C:\\bin\\claude.exe"]);
    const r = createNodeRunner(fake, { killGraceMs: 10, timers: nodeTimers });
    const ac = new AbortController();
    const p = r.run(spec("claude"), { signal: ac.signal, ...noGuard });
    const failed = expect(p).rejects.toThrow("Cancelled.");
    expect(calls[0]?.opts.windowsHide).toBe(true);
    ac.abort();
    await failed;
    const kill = calls[1];
    expect(kill?.program).toBe("C:\\Windows\\System32\\taskkill.exe");
    expect(kill?.args).toEqual(["/pid", "4321", "/T", "/F"]);
    expect(kill?.opts.windowsHide).toBe(true);
    expect(kill?.opts.shell).toBe(false);
  });

  it("removes the working folder again once a killed program has closed", async () => {
    const { fake, removed, closers } = winModules(["C:\\bin\\claude.exe"]);
    const r = createNodeRunner(fake, { killGraceMs: 10, timers: nodeTimers });
    const ac = new AbortController();
    const p = r.run(spec("claude"), { signal: ac.signal, ...noGuard });
    const failed = expect(p).rejects.toThrow("Cancelled.");
    ac.abort();
    await failed;
    expect(removed).toHaveLength(1);
    closers[0]?.();
    expect(removed).toHaveLength(2);
    expect(removed[1]).toBe(removed[0]);
  });
});
