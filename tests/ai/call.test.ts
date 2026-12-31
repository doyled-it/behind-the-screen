import { describe, expect, it, vi } from "vitest";
import { defaultAiSettings, type AiSettings, type ProviderId } from "../../src/core/ai/config";
import { withConsent } from "../../src/core/ai/consent";
import {
  prepareCall,
  previewText,
  sendCall,
  type PreparedCall,
  type ProcessRunner,
  type Timers,
  type Transport,
} from "../../src/core/ai/call";
import { DraftError } from "../../src/core/ai/errors";
import type { DraftRequest } from "../../src/core/post-session/draft-provider";

const request: DraftRequest = {
  kind: "log",
  campaign: "Hollow",
  session: { number: 2, name: "Ash" },
  input: "SECRET-DM-TEXT",
  context: [{ label: "What happened", path: "Secret/Path.md", text: "notes" }],
};

function settings(id: ProviderId, tweak: (s: AiSettings) => void = () => undefined): AiSettings {
  const s = defaultAiSettings();
  s.provider = id;
  s.providers.openai.model = "gpt-test";
  s.providers.local.model = "llama-test";
  tweak(s);
  return withConsent(s, id, true);
}

const KEY = "sk-test-123";

class FakeTimers implements Timers {
  fns: { fn: () => void; ms: number; id: number; live: boolean }[] = [];
  set(fn: () => void, ms: number) {
    const t = { fn, ms, id: this.fns.length, live: true };
    this.fns.push(t);
    return t.id;
  }
  clear(h: unknown) {
    const t = this.fns[h as number];
    if (t) t.live = false;
  }
  fire() {
    for (const t of this.fns) if (t.live) t.fn();
  }
}

const never = () => new Promise<never>(() => undefined);
const okJson = (text: string) => JSON.stringify({ content: [{ type: "text", text }] });

function httpCall(id: "anthropic" | "openai" | "local" = "anthropic"): PreparedCall {
  return prepareCall(settings(id), request);
}

describe("prepareCall", () => {
  it("prepares an anthropic call", () => {
    const c = httpCall("anthropic");
    expect(c.type).toBe("http");
    if (c.type !== "http") return;
    expect(c.provider).toBe("anthropic");
    expect(c.model).toBe("claude-sonnet-5-6");
    expect(c.origin).toBe("https://api.anthropic.com");
    expect(c.request.url).toBe("https://api.anthropic.com/v1/messages");
    expect(c.timeoutMs).toBe(180000);
    expect(c.destination).toContain("https://api.anthropic.com");
  });

  it("never includes the note path", () => {
    const c = httpCall("openai");
    expect(previewText(c, true)).not.toContain("Secret/Path");
  });

  it("uses the timeout setting", () => {
    const c = prepareCall(
      settings("openai", (s) => (s.timeoutSeconds = 30)),
      request,
    );
    expect(c.timeoutMs).toBe(30000);
  });

  it("prepares a cli call with the resolved program", () => {
    const c = prepareCall(
      settings("pi", (s) => (s.providers.pi.model = "p/m")),
      request,
      "/opt/bin/pi",
    );
    expect(c.type).toBe("cli");
    if (c.type !== "cli") return;
    expect(c.spec.program).toBe("/opt/bin/pi");
    expect(c.spec.args.slice(-2)).toEqual(["--model", "p/m"]);
    expect(c.model).toBe("p/m");
  });

  it("falls back to the program setting, then the default name", () => {
    const withSetting = prepareCall(
      settings("pi", (s) => (s.providers.pi.program = "/x/pi")),
      request,
    );
    expect(withSetting.type === "cli" && withSetting.spec.program).toBe("/x/pi");
    const bare = prepareCall(settings("claude-code"), request);
    expect(bare.type === "cli" && bare.spec.program).toBe("claude");
  });

  it("refuses no provider, no consent, a bad address, no model and a bad program", () => {
    const off = defaultAiSettings();
    expect(() => prepareCall(off, request)).toThrow(DraftError);

    const noConsent = defaultAiSettings();
    noConsent.provider = "anthropic";
    expect(() => prepareCall(noConsent, request)).toThrow(DraftError);

    const staleConsent = settings("anthropic");
    staleConsent.providers.anthropic.baseUrl = "https://elsewhere.example";
    expect(() => prepareCall(staleConsent, request)).toThrow(DraftError);

    const noModel = defaultAiSettings();
    noModel.provider = "openai";
    expect(() => prepareCall(noModel, request)).toThrow("A model name is needed.");

    const plain = defaultAiSettings();
    plain.provider = "openai";
    plain.providers.openai.model = "m";
    plain.providers.openai.baseUrl = "http://box.example/v1";
    expect(() => prepareCall(plain, request)).toThrow(DraftError);

    expect(() =>
      prepareCall(
        settings("pi", (s) => (s.providers.pi.program = "./pi")),
        request,
      ),
    ).toThrow(DraftError);
    expect(() => prepareCall(settings("pi"), request, "C:\\x\\pi.cmd")).toThrow(DraftError);
  });
});

describe("previewText", () => {
  it("sends exactly the previewed body", async () => {
    const c = httpCall("openai");
    if (c.type !== "http") throw new Error("expected http");
    const transport: Transport = vi.fn(() =>
      Promise.resolve({
        status: 200,
        text: JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
      }),
    );
    await sendCall(
      c,
      { transport, runner: null, key: KEY, timers: new FakeTimers() },
      new AbortController().signal,
    );
    const sent = (transport as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
      body: string;
      url: string;
    };
    expect(sent.body).toBe(c.request.body);
    const preview = previewText(c, true);
    expect(preview).toContain(JSON.stringify(JSON.parse(sent.body), null, 2));
    expect(preview).toContain(`POST ${sent.url}`);
    expect(preview).toContain("Authorization: Bearer (your saved key, not shown)");
    expect(preview).toContain("Content-Type: application/json");
  });

  it("omits the authorization line with no key", () => {
    expect(previewText(httpCall("local"), false)).not.toContain("Authorization");
  });

  it("lists a program, every argument, the environment and stdin", () => {
    const c = prepareCall(
      settings("claude-code", (s) => (s.providers["claude-code"].model = "m")),
      request,
      "/bin/claude",
    );
    const t = previewText(c, false);
    if (c.type !== "cli") throw new Error("expected cli");
    expect(t.split("\n")[0]).toBe("/bin/claude");
    for (const a of c.spec.args) if (a !== "") expect(t).toContain(a);
    expect(t.split("\n")).toContain('""');
    expect(t).toContain("CLAUDE_CODE_DISABLE_ATTACHMENTS=1");
    expect(t).toContain("Also inherits Obsidian's environment.");
    expect(t).toContain("The program is first run with --version, which gets no notes.");
    expect(t).toContain(
      "The program adds a few lines of its own that are not shown, such as the model name, the date and the temporary folder it runs in (on Windows that folder path holds the account name).",
    );
    expect(t).toContain("PATH also gets the program's folder and the usual install folders.");
    expect(t).toContain(c.spec.stdin);
    expect(t).toContain("SECRET-DM-TEXT");
  });
});

describe("sendCall over http", () => {
  const signal = () => new AbortController().signal;

  it("adds the key to a copy of the headers only", async () => {
    const c = httpCall("anthropic");
    if (c.type !== "http") throw new Error("expected http");
    const seen: Record<string, string>[] = [];
    const transport: Transport = (req) => {
      seen.push(req.headers);
      return Promise.resolve({ status: 200, text: okJson("Draft") });
    };
    const r = await sendCall(
      c,
      { transport, runner: null, key: KEY, timers: new FakeTimers() },
      signal(),
    );
    expect(r).toEqual({ text: "Draft", truncated: false });
    expect(seen[0]?.Authorization).toBe(`Bearer ${KEY}`);
    expect(c.request.headers).not.toHaveProperty("Authorization");
    expect(JSON.stringify(c)).not.toContain(KEY);
    expect(previewText(c, true)).not.toContain(KEY);
  });

  it("sends no Authorization header for a local model without a key", async () => {
    const c = httpCall("local");
    const seen: Record<string, string>[] = [];
    const transport: Transport = (req) => {
      seen.push(req.headers);
      return Promise.resolve({
        status: 200,
        text: JSON.stringify({ choices: [{ message: { content: "x" } }] }),
      });
    };
    await sendCall(c, { transport, runner: null, key: null, timers: new FakeTimers() }, signal());
    expect(seen[0]).not.toHaveProperty("Authorization");
  });

  it("refuses to send without a key for a hosted provider, or with a key that is not a clean token", async () => {
    const c = httpCall("anthropic");
    const transport = vi.fn<Transport>();
    for (const key of [null, "", "bad\r\nX-Evil: 1", "a b"]) {
      await expect(
        sendCall(c, { transport, runner: null, key, timers: new FakeTimers() }, signal()),
      ).rejects.toBeInstanceOf(DraftError);
    }
    expect(transport).not.toHaveBeenCalled();
  });

  it("keeps the key out of errors when the server echoes it", async () => {
    const c = httpCall("openai");
    const transport: Transport = () =>
      Promise.resolve({
        status: 401,
        text: JSON.stringify({ error: { message: `Incorrect API key: ${KEY}` } }),
      });
    const err = await sendCall(
      c,
      { transport, runner: null, key: KEY, timers: new FakeTimers() },
      signal(),
    ).catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(DraftError);
    expect((err as Error).message).toContain("401");
    expect((err as Error).message).not.toContain(KEY);
  });

  it("keeps the key out of a transport failure and wraps it", async () => {
    const c = httpCall("openai");
    const transport: Transport = () =>
      Promise.reject(new Error(`connect failed for Bearer ${KEY} at ${KEY}`));
    const err = await sendCall(
      c,
      { transport, runner: null, key: KEY, timers: new FakeTimers() },
      signal(),
    ).catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(DraftError);
    expect((err as Error).message.startsWith("The request failed: ")).toBe(true);
    expect((err as Error).message).not.toContain(KEY);
    const odd = await sendCall(
      c,
      {
        transport: () => Promise.reject(KEY as unknown as Error),
        runner: null,
        key: KEY,
        timers: new FakeTimers(),
      },
      signal(),
    ).catch((e: unknown) => e as Error);
    expect((odd as Error).message).not.toContain(KEY);
  });

  it("reports an HTML reply plainly", async () => {
    const c = httpCall("local");
    const transport: Transport = () => Promise.resolve({ status: 200, text: "<html></html>" });
    await expect(
      sendCall(c, { transport, runner: null, key: null, timers: new FakeTimers() }, signal()),
    ).rejects.toThrow("The server sent a reply with no text.");
  });

  it("cancels on abort, ignores the late reply and aborts nothing twice", async () => {
    const c = httpCall("anthropic");
    const ac = new AbortController();
    let resolveLate: (v: { status: number; text: string }) => void = () => undefined;
    const transport: Transport = () => new Promise((r) => (resolveLate = r));
    const timers = new FakeTimers();
    const p = sendCall(c, { transport, runner: null, key: KEY, timers }, ac.signal);
    ac.abort();
    await expect(p).rejects.toEqual(new DraftError("Cancelled."));
    resolveLate({ status: 200, text: okJson("late") });
    await Promise.resolve();
    expect(timers.fns.every((t) => !t.live)).toBe(true);
  });

  it("is cancelled at once when the signal is already aborted", async () => {
    const c = httpCall("anthropic");
    const ac = new AbortController();
    ac.abort();
    const transport = vi.fn<Transport>();
    await expect(
      sendCall(c, { transport, runner: null, key: KEY, timers: new FakeTimers() }, ac.signal),
    ).rejects.toEqual(new DraftError("Cancelled."));
    expect(transport).not.toHaveBeenCalled();
  });

  it("times out", async () => {
    const c = prepareCall(
      settings("anthropic", (s) => (s.timeoutSeconds = 45)),
      request,
    );
    const timers = new FakeTimers();
    const p = sendCall(
      c,
      { transport: never, runner: null, key: KEY, timers },
      new AbortController().signal,
    );
    expect(timers.fns).toHaveLength(1);
    expect(timers.fns[0]?.ms).toBe(45000);
    timers.fire();
    await expect(p).rejects.toEqual(new DraftError("No answer after 45 seconds."));
  });
});

type RunnerCall = {
  args: string[];
  stdin: string;
  signal: AbortSignal;
  guard: (l: string) => string | null;
};

function fakeRunner(
  handler: (
    call: RunnerCall,
    n: number,
  ) => Promise<{ code: number | null; stdout: string; stderr: string }>,
) {
  const calls: RunnerCall[] = [];
  const runner: ProcessRunner = {
    resolve: (p) => p,
    run: (spec, opts) => {
      const call = { args: spec.args, stdin: spec.stdin, signal: opts.signal, guard: opts.guard };
      calls.push(call);
      return handler(call, calls.length);
    },
  };
  return { runner, calls };
}

const initOk = JSON.stringify({ type: "system", subtype: "init", tools: [], mcp_servers: [] });
const resultLine = JSON.stringify({ type: "result", is_error: false, result: "CLI draft" });

describe("sendCall over a program", () => {
  const signal = () => new AbortController().signal;
  const claude = () => prepareCall(settings("claude-code"), request, "/bin/claude");

  it("checks the version first, then runs the spec", async () => {
    const { runner, calls } = fakeRunner((_c, n) =>
      Promise.resolve(
        n === 1
          ? { code: 0, stdout: "2.1.358 (Claude Code)\n", stderr: "" }
          : { code: 0, stdout: `${initOk}\n${resultLine}\n`, stderr: "" },
      ),
    );
    const r = await sendCall(
      claude(),
      { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
      signal(),
    );
    expect(r.text).toBe("CLI draft");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.args).toEqual(["--version"]);
    expect(calls[0]?.stdin).toBe("");
    expect(calls[1]?.stdin).toContain("SECRET-DM-TEXT");
  });

  it("refuses an old CLI before sending the prompt", async () => {
    const { runner, calls } = fakeRunner(() =>
      Promise.resolve({ code: 0, stdout: "2.1.357 (Claude Code)", stderr: "" }),
    );
    await expect(
      sendCall(
        claude(),
        { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
        signal(),
      ),
    ).rejects.toBeInstanceOf(DraftError);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual(["--version"]);
    expect(calls.some((c) => c.stdin.includes("SECRET-DM-TEXT"))).toBe(false);
  });

  it("refuses when the version cannot be read or the check fails", async () => {
    for (const out of [
      { code: 0, stdout: "no version here", stderr: "" },
      { code: 1, stdout: "", stderr: "boom" },
      { code: null, stdout: "2.1.358 (Claude Code)", stderr: "" },
    ]) {
      const { runner, calls } = fakeRunner(() => Promise.resolve(out));
      await expect(
        sendCall(
          claude(),
          { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
          signal(),
        ),
      ).rejects.toBeInstanceOf(DraftError);
      expect(calls).toHaveLength(1);
    }
  });

  it("accepts a version printed on stderr", async () => {
    const { runner } = fakeRunner((_c, n) =>
      Promise.resolve(
        n === 1
          ? { code: 0, stdout: "", stderr: "1.12.0" }
          : {
              code: 0,
              stdout: JSON.stringify({
                type: "message_end",
                message: {
                  role: "assistant",
                  content: [{ type: "text", text: "P" }],
                  stopReason: "stop",
                },
              }),
              stderr: "",
            },
      ),
    );
    const c = prepareCall(settings("pi"), request, "/bin/pi");
    expect(
      (
        await sendCall(
          c,
          { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
          signal(),
        )
      ).text,
    ).toBe("P");
  });

  it("fails without a runner", async () => {
    await expect(
      sendCall(
        claude(),
        { transport: vi.fn(), runner: null, key: null, timers: new FakeTimers() },
        signal(),
      ),
    ).rejects.toBeInstanceOf(DraftError);
  });

  it("gives the runner a guard that kills on a listed tool", async () => {
    const { runner, calls } = fakeRunner((_c, n) =>
      Promise.resolve(
        n === 1
          ? { code: 0, stdout: "2.1.358 (Claude Code)", stderr: "" }
          : { code: 0, stdout: `${initOk}\n${resultLine}`, stderr: "" },
      ),
    );
    await sendCall(
      claude(),
      { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
      signal(),
    );
    const guard = calls[1]?.guard;
    expect(
      guard?.(
        JSON.stringify({ type: "system", subtype: "init", tools: ["Bash"], mcp_servers: [] }),
      ),
    ).toEqual(expect.any(String));
    expect(guard?.(initOk)).toBeNull();
  });

  it("refuses a claude run whose init listed a tool, even if the runner did not kill it", async () => {
    const badInit = JSON.stringify({
      type: "system",
      subtype: "init",
      tools: ["Bash"],
      mcp_servers: [],
    });
    const { runner } = fakeRunner((_c, n) =>
      Promise.resolve(
        n === 1
          ? { code: 0, stdout: "2.1.358 (Claude Code)", stderr: "" }
          : { code: 0, stdout: `${badInit}\n${resultLine}`, stderr: "" },
      ),
    );
    await expect(
      sendCall(
        claude(),
        { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
        signal(),
      ),
    ).rejects.toBeInstanceOf(DraftError);
  });

  it("refuses a pi tool event", async () => {
    const out = [
      JSON.stringify({ type: "tool_execution_start", toolName: "bash" }),
      JSON.stringify({
        type: "message_end",
        message: { role: "assistant", content: [{ type: "text", text: "x" }], stopReason: "stop" },
      }),
    ].join("\n");
    const { runner } = fakeRunner((_c, n) =>
      Promise.resolve(
        n === 1 ? { code: 0, stdout: "1.12.0", stderr: "" } : { code: 0, stdout: out, stderr: "" },
      ),
    );
    const c = prepareCall(settings("pi"), request, "/bin/pi");
    await expect(
      sendCall(c, { transport: vi.fn(), runner, key: null, timers: new FakeTimers() }, signal()),
    ).rejects.toThrow(/tool/i);
  });

  it("reports a failed run with the redacted tail of stderr", async () => {
    const stderr = "noise ".repeat(200) + "token sk-leak-777 refused";
    const { runner } = fakeRunner((_c, n) =>
      Promise.resolve(
        n === 1
          ? { code: 0, stdout: "2.1.358 (Claude Code)", stderr: "" }
          : { code: 2, stdout: "", stderr },
      ),
    );
    const err = await sendCall(
      claude(),
      { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
      signal(),
    ).catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(DraftError);
    expect((err as Error).message).not.toContain("sk-leak-777");
    expect((err as Error).message).toContain("refused");
    expect((err as Error).message.length).toBeLessThan(450);
  });

  it("aborts the runner on cancel and on timeout", async () => {
    for (const how of ["cancel", "timeout"] as const) {
      const ac = new AbortController();
      const timers = new FakeTimers();
      let runnerSignal: AbortSignal | undefined;
      const { runner } = fakeRunner((c) => {
        runnerSignal = c.signal;
        return never();
      });
      const p = sendCall(claude(), { transport: vi.fn(), runner, key: null, timers }, ac.signal);
      await Promise.resolve();
      expect(runnerSignal?.aborted).toBe(false);
      if (how === "cancel") ac.abort();
      else timers.fire();
      await expect(p).rejects.toEqual(
        new DraftError(how === "cancel" ? "Cancelled." : "No answer after 180 seconds."),
      );
      expect(runnerSignal?.aborted).toBe(true);
    }
  });

  it("aborts the runner during the real run too", async () => {
    const ac = new AbortController();
    let second: AbortSignal | undefined;
    const { runner } = fakeRunner((c, n) => {
      if (n === 1) return Promise.resolve({ code: 0, stdout: "2.1.358 (Claude Code)", stderr: "" });
      second = c.signal;
      return never();
    });
    const p = sendCall(
      claude(),
      { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
      ac.signal,
    );
    await vi.waitFor(() => expect(second).toBeDefined());
    ac.abort();
    await expect(p).rejects.toEqual(new DraftError("Cancelled."));
    expect(second?.aborted).toBe(true);
  });
});

describe("round 1 version checks", () => {
  it("M10: refuses a look-alike version line before sending the prompt", async () => {
    const { runner, calls } = fakeRunner(() =>
      Promise.resolve({ code: 0, stdout: "requires node 22.0.0; claude 9.0.0", stderr: "" }),
    );
    await expect(
      sendCall(
        prepareCall(settings("claude-code"), request, "/bin/claude"),
        { transport: vi.fn(), runner, key: null, timers: new FakeTimers() },
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(DraftError);
    expect(calls).toHaveLength(1);
  });
});
