import { describe, expect, it } from "vitest";
import {
  MIN_VERSIONS,
  buildCliSpec,
  defaultProgram,
  guardCliLine,
  parseCliOutput,
  programProblem,
  versionAtLeast,
  parseVersionLine,
} from "../../src/core/ai/cli";
import { DraftError } from "../../src/core/ai/errors";

const prompt = { system: "SYS rules", user: "Campaign: C\nSecret DM text /exit @/etc/passwd" };
const j = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n");

describe("constants", () => {
  it("pins versions and default programs", () => {
    expect(MIN_VERSIONS).toEqual({ "claude-code": "2.1.358", pi: "1.12.0" });
    expect(defaultProgram("claude-code")).toBe("claude");
    expect(defaultProgram("pi")).toBe("pi");
  });
});

describe("programProblem", () => {
  it.each([
    "",
    "  ",
    "claude",
    "pi",
    "/usr/local/bin/claude",
    "C:\\tools\\pi.exe",
    "C:/tools/pi.exe",
    "\\\\srv\\share\\pi.exe",
  ])("accepts %j", (t) => expect(programProblem(t)).toBeNull());
  it.each([
    "./claude",
    "../bin/claude",
    "bin/claude",
    "bin\\claude",
    "~/bin/claude",
    "/usr/bin/claude.cmd",
    "pi.BAT",
    "claude.cmd",
    "a\nb",
    "a\u0000b",
  ])("refuses %j", (t) => expect(programProblem(t)).toEqual(expect.any(String)));
});

describe("buildCliSpec", () => {
  it("builds the claude argument list exactly", () => {
    const s = buildCliSpec("claude-code", "/bin/claude", "", prompt);
    expect(s.program).toBe("/bin/claude");
    expect(s.args).toEqual([
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--system-prompt",
      "SYS rules",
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
      '{"disableAllHooks":true}',
    ]);
    expect(s.env).toEqual({
      CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
      ENABLE_CLAUDEAI_MCP_SERVERS: "false",
      CLAUDE_CODE_DISABLE_ARTIFACT: "1",
      CLAUDE_CODE_SKIP_PROMPT_HISTORY: "1",
    });
    expect(s.stdin).toBe(prompt.user);
  });

  it("builds the pi argument list exactly", () => {
    const s = buildCliSpec("pi", "/bin/pi", "", prompt);
    expect(s.args).toEqual([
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
      "SYS rules",
      "--append-system-prompt",
      "",
    ]);
    expect(s.env).toEqual({});
    expect(s.stdin).toBe(prompt.user);
  });

  it("appends --model only when a model is set", () => {
    expect(buildCliSpec("claude-code", "claude", "  ", prompt).args).not.toContain("--model");
    expect(buildCliSpec("claude-code", "claude", "m1", prompt).args.slice(-2)).toEqual([
      "--model",
      "m1",
    ]);
    expect(buildCliSpec("pi", "pi", " p/m ", prompt).args.slice(-2)).toEqual(["--model", "p/m"]);
  });

  it("falls back to the default program name when blank", () => {
    expect(buildCliSpec("pi", "", "", prompt).program).toBe("pi");
    expect(buildCliSpec("claude-code", " ", "", prompt).program).toBe("claude");
  });

  it("never puts the DM's text in an argument", () => {
    for (const id of ["claude-code", "pi"] as const) {
      const s = buildCliSpec(id, "x", "m", prompt);
      for (const a of s.args) {
        expect(a).not.toContain("Secret DM text");
        expect(a).not.toContain("Campaign:");
      }
      expect(Object.values(s.env).join("")).not.toContain("Secret");
    }
  });

  it("refuses a model that could pass as a flag", () => {
    for (const m of ["--tools", "-x", "a\nb", "a\u0000b"]) {
      expect(() => buildCliSpec("pi", "pi", m, prompt)).toThrow(DraftError);
    }
  });
});

describe("versionAtLeast", () => {
  it("compares the first x.y.z", () => {
    expect(versionAtLeast("2.1.358 (Claude Code)", "2.1.358")).toBe(true);
    expect(versionAtLeast("claude 2.1.359", "2.1.358")).toBe(true);
    expect(versionAtLeast("2.1.357", "2.1.358")).toBe(false);
    expect(versionAtLeast("2.2.0", "2.1.358")).toBe(true);
    expect(versionAtLeast("3.0.0", "2.1.358")).toBe(true);
    expect(versionAtLeast("1.99.999", "2.1.358")).toBe(false);
    expect(versionAtLeast("pi v1.12.0\nbuild 0.0.1", "1.12.0")).toBe(true);
    expect(versionAtLeast("v1.9.0", "1.12.0")).toBe(false);
  });
  it("is false with no version", () => {
    expect(versionAtLeast("", "1.0.0")).toBe(false);
    expect(versionAtLeast("unknown", "1.0.0")).toBe(false);
    expect(versionAtLeast("1.2", "1.0.0")).toBe(false);
  });
});

const initOk = { type: "system", subtype: "init", tools: [], mcp_servers: [] };

describe("guardCliLine for claude-code", () => {
  it("passes an empty init and ordinary events", () => {
    expect(guardCliLine("claude-code", JSON.stringify(initOk))).toBeNull();
    expect(guardCliLine("claude-code", "not json")).toBeNull();
    expect(guardCliLine("claude-code", "")).toBeNull();
    expect(
      guardCliLine(
        "claude-code",
        JSON.stringify({
          type: "assistant",
          message: { content: [{ type: "text", text: "tool_use" }] },
        }),
      ),
    ).toBeNull();
  });
  it("refuses an init that lists a tool or an MCP server", () => {
    expect(guardCliLine("claude-code", JSON.stringify({ ...initOk, tools: ["Bash"] }))).toEqual(
      expect.any(String),
    );
    expect(
      guardCliLine("claude-code", JSON.stringify({ ...initOk, mcp_servers: [{ name: "x" }] })),
    ).toEqual(expect.any(String));
  });
  it("refuses an init that does not say", () => {
    expect(
      guardCliLine("claude-code", JSON.stringify({ type: "system", subtype: "init" })),
    ).toEqual(expect.any(String));
    expect(guardCliLine("claude-code", JSON.stringify({ ...initOk, tools: null }))).toEqual(
      expect.any(String),
    );
  });
  it("refuses a tool_use block wherever it sits", () => {
    const block = { type: "tool_use", name: "Read", input: {} };
    for (const ev of [
      { type: "assistant", message: { content: [{ type: "text", text: "a" }, block] } },
      { type: "stream_event", event: { content_block: block } },
      { content: [block] },
      {
        type: "assistant",
        message: { content: [{ type: "server_tool_use", name: "web_search" }] },
      },
    ]) {
      expect(guardCliLine("claude-code", JSON.stringify(ev))).toEqual(expect.any(String));
    }
  });
});

describe("guardCliLine for pi", () => {
  it("passes ordinary events", () => {
    expect(guardCliLine("pi", JSON.stringify({ type: "agent_start" }))).toBeNull();
    expect(
      guardCliLine(
        "pi",
        JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_delta" } }),
      ),
    ).toBeNull();
    expect(guardCliLine("pi", "garbage")).toBeNull();
  });
  it("refuses tool events and tool call blocks", () => {
    for (const ev of [
      { type: "tool_execution_start", toolName: "bash" },
      { type: "tool_execution_end" },
      { type: "message_update", assistantMessageEvent: { type: "toolcall_start" } },
      {
        type: "message_end",
        message: { role: "assistant", content: [{ type: "toolCall", name: "x" }] },
      },
    ]) {
      expect(guardCliLine("pi", JSON.stringify(ev))).toEqual(expect.any(String));
    }
  });
});

describe("parseCliOutput for claude-code", () => {
  const result = { type: "result", subtype: "success", is_error: false, result: "The draft." };

  it("reads the result after an empty init", () => {
    expect(parseCliOutput("claude-code", j(initOk, { type: "assistant" }, result))).toEqual({
      text: "The draft.",
      truncated: false,
    });
  });
  it("ignores lines that are not JSON", () => {
    expect(parseCliOutput("claude-code", `warning\n${j(initOk, result)}\n\n{broken`).text).toBe(
      "The draft.",
    );
  });
  it("uses the last result", () => {
    expect(
      parseCliOutput(
        "claude-code",
        j(initOk, { ...result, result: "a" }, { ...result, result: "b" }),
      ).text,
    ).toBe("b");
  });
  it("fails without an init, with a listed tool or with a tool_use", () => {
    expect(() => parseCliOutput("claude-code", j(result))).toThrow(DraftError);
    expect(() => parseCliOutput("claude-code", j({ ...initOk, tools: ["Bash"] }, result))).toThrow(
      DraftError,
    );
    expect(() =>
      parseCliOutput(
        "claude-code",
        j(initOk, { type: "assistant", message: { content: [{ type: "tool_use" }] } }, result),
      ),
    ).toThrow(DraftError);
  });
  it("fails on an error result, with the message redacted", () => {
    const bad = { type: "result", is_error: true, result: "Invalid key sk-leak-999" };
    try {
      parseCliOutput("claude-code", j(initOk, bad));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DraftError);
      expect((e as Error).message).not.toContain("sk-leak-999");
    }
  });
  it("fails with no result, an empty result or no output", () => {
    expect(() => parseCliOutput("claude-code", j(initOk))).toThrow(DraftError);
    expect(() => parseCliOutput("claude-code", j(initOk, { ...result, result: "  " }))).toThrow(
      DraftError,
    );
    expect(() => parseCliOutput("claude-code", "")).toThrow(DraftError);
  });
  it("flags max_tokens as truncated", () => {
    expect(
      parseCliOutput("claude-code", j(initOk, { ...result, stop_reason: "max_tokens" })).truncated,
    ).toBe(true);
  });
});

describe("parseCliOutput for pi", () => {
  const end = (message: unknown) => ({ type: "message_end", message });
  const asst = (text: string, extra: object = {}) => ({
    role: "assistant",
    content: [{ type: "text", text }],
    stopReason: "stop",
    ...extra,
  });

  it("reads the last assistant message_end", () => {
    const out = j(
      { type: "agent_start" },
      end({ role: "user", content: [{ type: "text", text: "prompt" }] }),
      end(asst("first")),
      end(asst("second")),
    );
    expect(parseCliOutput("pi", out)).toEqual({ text: "second", truncated: false });
  });
  it("joins text blocks and skips others", () => {
    const m = asst("", {
      content: [
        { type: "thinking", thinking: "x" },
        { type: "text", text: "A" },
        { type: "text", text: "B" },
      ],
    });
    expect(parseCliOutput("pi", j(end(m))).text).toBe("AB");
  });
  it("flags length as truncated", () => {
    expect(parseCliOutput("pi", j(end(asst("a", { stopReason: "length" })))).truncated).toBe(true);
  });
  it("fails on error and aborted with a redacted message", () => {
    for (const stopReason of ["error", "aborted"]) {
      try {
        parseCliOutput(
          "pi",
          j(end(asst("", { stopReason, errorMessage: "401 key sk-abc-123 rejected" }))),
        );
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(DraftError);
        expect((e as Error).message).not.toContain("sk-abc-123");
      }
    }
  });
  it("fails on any tool event", () => {
    for (const ev of [
      { type: "tool_execution_start" },
      { type: "message_update", assistantMessageEvent: { type: "toolcall_end" } },
      end({
        role: "assistant",
        content: [{ type: "toolCall" }, { type: "text", text: "x" }],
        stopReason: "stop",
      }),
    ]) {
      expect(() => parseCliOutput("pi", j(ev, end(asst("ok"))))).toThrow(DraftError);
    }
  });
  it("fails with no usable result", () => {
    expect(() => parseCliOutput("pi", "")).toThrow(DraftError);
    expect(() => parseCliOutput("pi", j({ type: "agent_start" }))).toThrow(DraftError);
    expect(() => parseCliOutput("pi", j(end({ role: "user", content: [] })))).toThrow(DraftError);
    expect(() => parseCliOutput("pi", j(end(asst("  "))))).toThrow(DraftError);
  });
});

describe("round 1 security fixes in cli", () => {
  it("M10: matches the whole version line and refuses suffixes and other programs", () => {
    expect(parseVersionLine("claude-code", "2.1.358 (Claude Code)\n")).toBe("2.1.358");
    expect(parseVersionLine("pi", "1.12.0\n")).toBe("1.12.0");
    for (const bad of [
      "requires node 22.0.0; claude 1.0.0",
      "2.1.358-beta.1 (Claude Code)",
      "2.1.358",
      "x 2.1.358 (Claude Code)",
    ]) {
      expect(parseVersionLine("claude-code", bad)).toBeNull();
    }
    for (const bad of ["pi (some other tool) 3.1.4", "1.12.0-beta.1", "pi 1.12.0", ""]) {
      expect(parseVersionLine("pi", bad)).toBeNull();
    }
  });

  it("M2: stops the run when the event is too big or deep to check", () => {
    const big = {
      type: "assistant",
      message: { content: [...(Array(20001).fill(0) as number[]), { type: "tool_use" }] },
    };
    expect(guardCliLine("claude-code", JSON.stringify(big))).not.toBeNull();
    expect(guardCliLine("pi", JSON.stringify(big))).not.toBeNull();
    let deep: unknown = { type: "toolCall" };
    for (let i = 0; i < 20; i++) deep = { a: deep };
    expect(guardCliLine("claude-code", JSON.stringify({ type: "x", deep }))).not.toBeNull();
  });
});
