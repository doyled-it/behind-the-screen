import { programProblem, type CliSpec } from "../../core/ai/cli";
import { DraftError } from "../../core/ai/errors";
import type { ProcessRunner } from "../../core/ai/call";

export interface NodeModules {
  childProcess: typeof import("child_process");
  fs: typeof import("fs");
  os: typeof import("os");
  path: typeof import("path");
  env: Record<string, string | undefined>;
  platform: string;
}

export interface RunnerTimers {
  set(fn: () => void, ms: number): number;
  clear(handle: number): void;
}

interface Limits {
  maxBytes?: number;
  killGraceMs?: number;
  /** Defaults to the window's timers, which is what Obsidian wants in a popout window. */
  timers?: RunnerTimers;
}

const STDERR_TAIL = 2000;
const EXTRA_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"];

/**
 * Runs harness programs with no shell. The caller passes the Node modules in, so this file loads
 * nothing itself and can be imported on a phone.
 */
export function createNodeRunner(node: NodeModules, limits: Limits = {}): ProcessRunner {
  const maxBytes = limits.maxBytes ?? 4_000_000;
  const killGraceMs = limits.killGraceMs ?? 2000;
  const timers: RunnerTimers = limits.timers ?? {
    set: (fn, ms) => window.setTimeout(fn, ms),
    clear: (h) => window.clearTimeout(h),
  };
  const win = node.platform === "win32";
  const sep = win ? ";" : ":";
  const live = new Set<() => void>();

  // A relative PATH entry would depend on whatever folder Obsidian happens to run in.
  const pathDirs = (): string[] =>
    (node.env.PATH ?? "").split(sep).filter((d) => d !== "" && node.path.isAbsolute(d));

  // The fixed folders resolve to the drive root on Windows, where other users can create them.
  const extraDirs = (): string[] => [
    node.path.join(node.os.homedir(), ".local", "bin"),
    ...(win ? [] : EXTRA_DIRS),
  ];

  const isExecutable = (file: string): boolean => {
    try {
      if (!node.fs.statSync(file).isFile()) return false;
      if (!win) node.fs.accessSync(file, node.fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };

  const isAbsolute = (p: string): boolean => node.path.isAbsolute(p);

  function resolve(program: string): string | null {
    const name = program.trim();
    if (name === "" || programProblem(name) !== null) return null;
    if (isAbsolute(name)) return isExecutable(name) ? name : null;
    if (/[\\/]/.test(name)) return null;
    const dirs = [...pathDirs(), ...extraDirs()];
    const file = win && !/\.exe$/i.test(name) ? `${name}.exe` : name;
    for (const dir of dirs) {
      const candidate = node.path.join(dir, file);
      if (isExecutable(candidate)) return candidate;
    }
    return null;
  }

  function run(
    spec: CliSpec,
    opts: { signal: AbortSignal; guard: (line: string) => string | null },
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolvePromise, rejectPromise) => {
      if (opts.signal.aborted) {
        rejectPromise(new DraftError("Cancelled."));
        return;
      }
      let cwd: string;
      try {
        cwd = node.fs.mkdtempSync(node.path.join(node.os.tmpdir(), "bts-ai-"));
      } catch {
        rejectPromise(new DraftError("Could not make a working folder."));
        return;
      }

      const program = resolve(spec.program) ?? spec.program;
      const programDir = isAbsolute(program) ? node.path.dirname(program) : null;
      const pathParts = [...(programDir ? [programDir] : []), ...pathDirs(), ...extraDirs()];
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(node.env)) if (v !== undefined) env[k] = v;
      env.PATH = [...new Set(pathParts)].join(sep);
      Object.assign(env, spec.env);

      let settled = false;
      let stdout = "";
      let stderr = "";
      let pending = "";
      let bytes = 0;
      const outDecoder = new TextDecoder("utf-8");
      const errDecoder = new TextDecoder("utf-8");
      let exitTimer: number | null = null;

      let child: import("child_process").ChildProcess;
      try {
        child = node.childProcess.spawn(program, spec.args, {
          shell: false,
          cwd,
          env,
          detached: !win,
          windowsHide: true,
          stdio: "pipe",
        });
      } catch {
        node.fs.rmSync(cwd, { recursive: true, force: true });
        rejectPromise(new DraftError(`Could not start ${spec.program}.`));
        return;
      }

      let exited = false;
      const killTree = (): void => {
        // The pid may be reused once the program has exited.
        if (exited) return;
        // taskkill is started by absolute path, so a planted program on PATH cannot stand in for it.
        const root = node.env.SystemRoot ?? node.env.SYSTEMROOT ?? "C:\\Windows";
        try {
          const killer = node.childProcess.spawn(
            node.path.join(root, "System32", "taskkill.exe"),
            ["/pid", String(child.pid), "/T", "/F"],
            { shell: false, windowsHide: true, stdio: "ignore" },
          );
          killer.on("error", () => undefined);
          killer.unref();
        } catch {
          // already gone
        }
      };
      const killGroup = (signal: NodeJS.Signals): void => {
        try {
          if (win && child.pid !== undefined) killTree();
          else if (!win && child.pid !== undefined) process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          // already gone
        }
      };
      // SIGTERM first and SIGKILL after a grace period, or SIGKILL at once when `immediate`.
      const kill = (immediate = false): void => {
        if (immediate) {
          killGroup("SIGKILL");
          return;
        }
        killGroup("SIGTERM");
        timers.set(() => killGroup("SIGKILL"), killGraceMs);
      };

      const removeCwd = (): void => {
        try {
          node.fs.rmSync(cwd, { recursive: true, force: true });
        } catch {
          // best effort
        }
      };
      const cleanup = (): void => {
        live.delete(onDispose);
        opts.signal.removeEventListener("abort", onAbort);
        if (exitTimer) timers.clear(exitTimer);
        removeCwd();
      };
      const fail = (error: DraftError, immediate = false): void => {
        if (settled) return;
        settled = true;
        kill(immediate);
        cleanup();
        rejectPromise(error);
      };
      const succeed = (code: number | null): void => {
        if (settled) return;
        settled = true;
        if (pending !== "") {
          const reason = opts.guard(pending);
          if (reason !== null) {
            kill(true);
            cleanup();
            rejectPromise(new DraftError(reason));
            return;
          }
        }
        // Anything the program left behind in its group goes too.
        killGroup("SIGKILL");
        child.stdout?.destroy();
        child.stderr?.destroy();
        cleanup();
        resolvePromise({ code, stdout, stderr });
      };

      function onAbort(): void {
        fail(new DraftError("Cancelled."));
      }
      function onDispose(): void {
        fail(new DraftError("Cancelled."), true);
      }
      live.add(onDispose);
      opts.signal.addEventListener("abort", onAbort, { once: true });

      child.on("error", () => fail(new DraftError(`Could not start ${spec.program}.`)));

      child.stdout?.on("data", (chunk: Buffer) => {
        if (settled) return;
        bytes += chunk.length;
        if (bytes > maxBytes) {
          fail(new DraftError("The program sent too much output."), true);
          return;
        }
        const text = outDecoder.decode(chunk, { stream: true });
        stdout += text;
        pending += text;
        let nl = pending.indexOf("\n");
        while (nl !== -1) {
          const line = pending.slice(0, nl);
          pending = pending.slice(nl + 1);
          const reason = opts.guard(line);
          if (reason !== null) {
            fail(new DraftError(reason), true);
            return;
          }
          nl = pending.indexOf("\n");
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr = (stderr + errDecoder.decode(chunk, { stream: true })).slice(-STDERR_TAIL);
      });

      child.on("exit", (code) => {
        exited = true;
        exitTimer = timers.set(() => succeed(code), killGraceMs);
      });
      child.on("close", (code) => {
        // Windows cannot remove a folder a program still stands in, so try again once it is gone.
        if (settled) removeCwd();
        succeed(code);
      });

      child.stdin?.on("error", () => undefined);
      child.stdin?.end(spec.stdin);
    });
  }

  function dispose(): void {
    for (const stop of [...live]) stop();
  }

  return { resolve, run, dispose };
}
