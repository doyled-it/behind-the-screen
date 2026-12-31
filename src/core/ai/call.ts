import {
  PROVIDER_LABELS,
  isCliProvider,
  type AiSettings,
  type CliProviderId,
  type HttpProviderId,
} from "./config";
import { destinationOf, hasConsent } from "./consent";
import { parseBaseUrl } from "./endpoint";
import { DraftError, cut, redact, type Reply } from "./errors";
import {
  MIN_VERSIONS,
  buildCliSpec,
  defaultProgram,
  guardCliLine,
  parseCliOutput,
  programProblem,
  parseVersionLine,
  versionAtLeast,
  type CliSpec,
} from "./cli";
import { buildHttpRequest, parseHttpReply, type HttpRequestSpec } from "./http";
import { buildPrompt } from "./prompt";
import type { DraftRequest } from "../post-session/draft-provider";

export type PreparedCall =
  | {
      type: "http";
      provider: HttpProviderId;
      model: string;
      destination: string;
      origin: string;
      request: HttpRequestSpec;
      timeoutMs: number;
    }
  | {
      type: "cli";
      provider: CliProviderId;
      model: string;
      destination: string;
      spec: CliSpec;
      timeoutMs: number;
    };

/**
 * Builds the one object that is previewed and then sent. `program` is the resolved program path.
 * Refuses unless the provider is chosen, its destination is sound and the DM consented to it.
 */
export function prepareCall(s: AiSettings, request: DraftRequest, program?: string): PreparedCall {
  const id = s.provider;
  if (id === null) throw new DraftError("No provider is chosen.");
  const dest = destinationOf(s, id);
  if (dest.problem !== null) throw new DraftError(dest.problem);
  if (!hasConsent(s, id))
    throw new DraftError("Give consent for this destination in the settings first.");

  const prompt = buildPrompt(request);
  const p = s.providers[id];
  const model = p.model.trim();
  const timeoutMs = s.timeoutSeconds * 1000;

  if (isCliProvider(id)) {
    const configured = p.program.trim();
    const configuredProblem = programProblem(configured);
    if (configuredProblem !== null) throw new DraftError(configuredProblem);
    const chosen = program?.trim() || configured || defaultProgram(id);
    const chosenProblem = programProblem(chosen);
    if (chosenProblem !== null) throw new DraftError(chosenProblem);
    return {
      type: "cli",
      provider: id,
      model,
      destination: dest.description,
      spec: buildCliSpec(id, chosen, model, prompt),
      timeoutMs,
    };
  }

  const ep = parseBaseUrl(p.baseUrl);
  if (!ep.ok) throw new DraftError(ep.reason);
  return {
    type: "http",
    provider: id,
    model,
    destination: dest.description,
    origin: ep.origin,
    request: buildHttpRequest(id, ep.url, model, prompt),
    timeoutMs,
  };
}

/** Everything that will be sent, as text. Built from the call alone. */
export function previewText(call: PreparedCall, hasKey: boolean): string {
  if (call.type === "http") {
    const r = call.request;
    const lines = [`${r.method} ${r.url}`];
    for (const [k, v] of Object.entries(r.headers)) lines.push(`${k}: ${v}`);
    if (hasKey) lines.push("Authorization: Bearer (your saved key, not shown)");
    lines.push("", JSON.stringify(JSON.parse(r.body), null, 2));
    return lines.join("\n");
  }
  const s = call.spec;
  const lines = [s.program];
  for (const a of s.args) lines.push(a === "" ? '""' : a);
  for (const [k, v] of Object.entries(s.env)) lines.push(`${k}=${v}`);
  lines.push(
    "The program is first run with --version, which gets no notes.",
    "The program adds a few lines of its own that are not shown, such as the model name, the date and the temporary folder it runs in (on Windows that folder path holds the account name).",
    "Also inherits Obsidian's environment.",
    "PATH also gets the program's folder and the usual install folders.",
    "",
    s.stdin,
  );
  return lines.join("\n");
}

export type Transport = (req: HttpRequestSpec) => Promise<{ status: number; text: string }>;

export interface ProcessRunner {
  resolve(program: string): string | null;
  run(
    spec: CliSpec,
    opts: { signal: AbortSignal; guard: (line: string) => string | null },
  ): Promise<{ code: number | null; stdout: string; stderr: string }>;
  /** Kills every live program at once and removes its temporary folder. */
  dispose?(): void;
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

interface Deps {
  transport: Transport;
  runner: ProcessRunner | null;
  key: string | null;
  timers: Timers;
}

const TOKEN = /^[\x21-\x7e]+$/;

async function sendHttp(call: Extract<PreparedCall, { type: "http" }>, deps: Deps): Promise<Reply> {
  const headers: Record<string, string> = { ...call.request.headers };
  const key = deps.key === "" ? null : deps.key;
  if (key === null) {
    if (call.provider !== "local") throw new DraftError("Save a key in the settings first.");
  } else {
    if (!TOKEN.test(key)) throw new DraftError("The saved key is not valid. Enter it again.");
    headers.Authorization = `Bearer ${key}`;
  }
  const res = await deps.transport({ ...call.request, headers });
  return parseHttpReply(call.provider, res.status, res.text, key);
}

async function sendCli(
  call: Extract<PreparedCall, { type: "cli" }>,
  deps: Deps,
  signal: AbortSignal,
): Promise<Reply> {
  const runner = deps.runner;
  if (!runner) throw new DraftError("This provider only works in the desktop app.");
  const id = call.provider;
  const label = PROVIDER_LABELS[id];
  const min = MIN_VERSIONS[id];
  const spec = call.spec;

  const v = await runner.run(
    { program: spec.program, args: ["--version"], env: spec.env, stdin: "" },
    { signal, guard: () => null },
  );
  if (v.code !== 0) throw new DraftError(`Could not check the version of ${label}.`);
  const found = parseVersionLine(id, v.stdout) ?? parseVersionLine(id, v.stderr);
  if (found === null) throw new DraftError(`${label} did not report a version.`);
  if (!versionAtLeast(found, min)) {
    throw new DraftError(`${label} is older than ${min}. Update it and try again.`);
  }

  const run = await runner.run(spec, { signal, guard: (line) => guardCliLine(id, line) });
  for (const line of run.stdout.split("\n")) {
    const reason = guardCliLine(id, line);
    if (reason !== null) throw new DraftError(reason);
  }
  try {
    return parseCliOutput(id, run.stdout);
  } catch (e) {
    if (run.code !== 0) {
      const tail = redact(run.stderr, null).trim().slice(-300);
      throw new DraftError(`${label} stopped with an error: ${tail === "" ? "no details" : tail}`);
    }
    throw e;
  }
}

function normalise(e: unknown, key: string | null): DraftError {
  if (e instanceof DraftError) return new DraftError(redact(e.message, key));
  const msg = e instanceof Error ? e.message : String(e);
  return new DraftError(`The request failed: ${cut(redact(msg, key), 300)}`);
}

/**
 * Sends a prepared call. Cancel and timeout reject at once and abort what the runner was given. A
 * reply that arrives after that is ignored.
 */
export async function sendCall(
  call: PreparedCall,
  deps: Deps,
  signal: AbortSignal,
): Promise<Reply> {
  if (signal.aborted) throw new DraftError("Cancelled.");
  const inner = new AbortController();
  let handle: unknown;
  let onAbort: () => void = () => undefined;

  const stop = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      inner.abort();
      reject(new DraftError("Cancelled."));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    handle = deps.timers.set(() => {
      inner.abort();
      reject(new DraftError(`No answer after ${Math.round(call.timeoutMs / 1000)} seconds.`));
    }, call.timeoutMs);
  });
  stop.catch(() => undefined);

  const work = call.type === "http" ? sendHttp(call, deps) : sendCli(call, deps, inner.signal);
  work.catch(() => undefined);

  try {
    return await Promise.race([work, stop]);
  } catch (e) {
    throw normalise(e, deps.key);
  } finally {
    deps.timers.clear(handle);
    signal.removeEventListener("abort", onAbort);
  }
}
