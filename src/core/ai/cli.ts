import type { CliProviderId } from "./config";
import { DraftError, cut, redact, type Reply } from "./errors";
import type { Prompt } from "./prompt";

export interface CliSpec {
  program: string;
  args: string[];
  /** Variables the plugin adds. The program also inherits Obsidian's environment. */
  env: Record<string, string>;
  stdin: string;
}

/** The versions the flags below were checked against. */
export const MIN_VERSIONS: Record<CliProviderId, string> = {
  "claude-code": "2.1.358",
  pi: "1.12.0",
};

export function defaultProgram(id: CliProviderId): string {
  return id === "pi" ? "pi" : "claude";
}

/** A reason to refuse the program setting, or null. Blank, a bare name and an absolute path are fine. */
export function programProblem(text: string): string | null {
  const t = text.trim();
  if (t === "") return null;
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(t)) return "The program path holds a control character.";
  if (/\.(cmd|bat)$/i.test(t))
    return "Windows .cmd and .bat programs need a shell, which is not used.";
  const hasSeparator = /[\\/]/.test(t);
  const absolute = t.startsWith("/") || /^[A-Za-z]:[\\/]/.test(t) || t.startsWith("\\\\");
  if (hasSeparator && !absolute) return "Use a bare program name or a full path.";
  return null;
}

const SETTINGS_NO_HOOKS = '{"disableAllHooks":true}';

export function buildCliSpec(
  id: CliProviderId,
  program: string,
  model: string,
  prompt: Prompt,
): CliSpec {
  const m = model.trim();
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (m.startsWith("-") || /[\u0000-\u001f\u007f]/.test(m)) {
    throw new DraftError("That model name is not allowed.");
  }
  const name = program.trim() === "" ? defaultProgram(id) : program.trim();
  const modelArgs = m === "" ? [] : ["--model", m];
  if (id === "claude-code") {
    return {
      program: name,
      args: [
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--system-prompt",
        prompt.system,
        "--tools",
        "",
        "--disallowedTools",
        "*",
        "--strict-mcp-config",
        "--safe-mode",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--permission-mode",
        "dontAsk",
        "--no-chrome",
        "--settings",
        SETTINGS_NO_HOOKS,
        ...modelArgs,
      ],
      env: {
        CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
        ENABLE_CLAUDEAI_MCP_SERVERS: "false",
        CLAUDE_CODE_DISABLE_ARTIFACT: "1",
        CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1",
      },
      stdin: prompt.user,
    };
  }
  return {
    program: name,
    args: [
      "-p",
      "--mode",
      "json",
      "--no-tools",
      "--no-extensions",
      "--no-mcp",
      "--no-skills",
      "--no-prompt-templates",
      "--no-context-files",
      "--no-themes",
      "--no-session",
      "--no-approve",
      "--offline",
      "--system-prompt",
      prompt.system,
      // An empty value skips the APPEND_SYSTEM.md lookup, so nothing unseen is added.
      "--append-system-prompt",
      "",
      ...modelArgs,
    ],
    env: {},
    stdin: prompt.user,
  };
}

const VERSION_LINES: Record<CliProviderId, RegExp> = {
  "claude-code": /^(\d+\.\d+\.\d+) \(Claude Code\)$/,
  pi: /^(\d+\.\d+\.\d+)$/,
};

/** The x.y.z of a line that is exactly the program's version line, or null. */
export function parseVersionLine(id: CliProviderId, output: string): string | null {
  for (const line of output.split("\n")) {
    const m = VERSION_LINES[id].exec(line.trim());
    if (m) return m[1] ?? null;
  }
  return null;
}

/** The first x.y.z in the output is compared with `min`. False when there is none. */
export function versionAtLeast(output: string, min: string): boolean {
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(output);
  if (!found) return false;
  const have = [found[1], found[2], found[3]].map(Number);
  const need = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const h = have[i] ?? 0;
    const n = need[i] ?? 0;
    if (h !== n) return h > n;
  }
  return true;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseLine(line: string): Record<string, unknown> | null {
  const t = line.trim();
  if (t === "" || t[0] !== "{") return null;
  try {
    const v: unknown = JSON.parse(t);
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * "found" when any object nested in `value` has a `type` in `types`. "unchecked" when the size or
 * depth budget ran out first, which the caller treats like a find.
 */
function hasBlockType(value: unknown, types: ReadonlySet<string>): "found" | "unchecked" | "none" {
  let budget = 20000;
  let over = false;
  const walk = (v: unknown, depth: number): boolean => {
    if (budget-- <= 0 || depth > 12) {
      over = true;
      return false;
    }
    if (Array.isArray(v)) return v.some((x) => walk(x, depth + 1));
    if (!isRecord(v)) return false;
    if (typeof v.type === "string" && types.has(v.type)) return true;
    return Object.values(v).some((x) => walk(x, depth + 1));
  };
  if (walk(value, 0)) return "found";
  return over ? "unchecked" : "none";
}

const CLAUDE_TOOL_BLOCKS: ReadonlySet<string> = new Set([
  "tool_use",
  "server_tool_use",
  "mcp_tool_use",
]);
const PI_TOOL_BLOCKS: ReadonlySet<string> = new Set(["toolCall"]);

const UNCHECKED = (who: string): string =>
  `${who} sent an event too large to check for tool use, so the run was stopped.`;

const isEmptyArray = (v: unknown) => Array.isArray(v) && v.length === 0;

/** A reason to kill the run, or null. Lines that are not JSON are ignored. */
export function guardCliLine(id: CliProviderId, line: string): string | null {
  const ev = parseLine(line);
  if (!ev) return null;
  if (id === "claude-code") {
    if (
      ev.type === "system" &&
      ev.subtype === "init" &&
      !(isEmptyArray(ev.tools) && isEmptyArray(ev.mcp_servers))
    ) {
      return "Claude Code started with tools or MCP servers available, so the run was stopped.";
    }
    const found = hasBlockType(ev, CLAUDE_TOOL_BLOCKS);
    if (found === "found") return "Claude Code tried to use a tool, so the run was stopped.";
    if (found === "unchecked") return UNCHECKED("Claude Code");
    return null;
  }
  const inner = isRecord(ev.assistantMessageEvent) ? ev.assistantMessageEvent : null;
  const found = hasBlockType(ev, PI_TOOL_BLOCKS);
  if (
    (typeof ev.type === "string" && ev.type.startsWith("tool_execution_")) ||
    (typeof inner?.type === "string" && inner.type.startsWith("toolcall_")) ||
    found === "found"
  ) {
    return "Pi tried to use a tool, so the run was stopped.";
  }
  if (found === "unchecked") return UNCHECKED("Pi");
  return null;
}

function eventsOf(id: CliProviderId, stdout: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of stdout.split("\n")) {
    const ev = parseLine(line);
    if (!ev) continue;
    const reason = guardCliLine(id, line);
    if (reason !== null) throw new DraftError(reason);
    out.push(ev);
  }
  return out;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as unknown[])
    .map((b) => (isRecord(b) && b.type === "text" && typeof b.text === "string" ? b.text : ""))
    .join("");
}

function parseClaude(stdout: string): Reply {
  const events = eventsOf("claude-code", stdout);
  const init = events.find((e) => e.type === "system" && e.subtype === "init");
  if (!init || !isEmptyArray(init.tools) || !isEmptyArray(init.mcp_servers)) {
    throw new DraftError(
      "Claude Code did not report that it had no tools, so the draft was refused.",
    );
  }
  const result = [...events].reverse().find((e) => e.type === "result");
  if (!result) throw new DraftError("Claude Code sent no result.");
  if (result.is_error !== false) {
    const why =
      typeof result.result === "string" ? cut(redact(result.result, null).trim(), 300) : "";
    throw new DraftError(`Claude Code reported an error${why === "" ? "." : `: ${why}`}`);
  }
  if (typeof result.result !== "string" || result.result.trim() === "") {
    throw new DraftError("Claude Code returned no text.");
  }
  return { text: result.result, truncated: result.stop_reason === "max_tokens" };
}

function parsePi(stdout: string): Reply {
  const events = eventsOf("pi", stdout);
  const last = [...events]
    .reverse()
    .find((e) => e.type === "message_end" && isRecord(e.message) && e.message.role === "assistant");
  if (!last || !isRecord(last.message)) throw new DraftError("Pi sent no reply.");
  const message = last.message;
  if (message.stopReason === "error" || message.stopReason === "aborted") {
    const why =
      typeof message.errorMessage === "string"
        ? cut(redact(message.errorMessage, null).trim(), 300)
        : "";
    throw new DraftError(`Pi stopped with an error${why === "" ? "." : `: ${why}`}`);
  }
  const text = textOf(message.content);
  if (text.trim() === "") throw new DraftError("Pi returned no text.");
  return { text, truncated: message.stopReason === "length" };
}

export function parseCliOutput(id: CliProviderId, stdout: string): Reply {
  return id === "claude-code" ? parseClaude(stdout) : parsePi(stdout);
}
