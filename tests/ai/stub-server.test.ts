import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prepareCall, sendCall, type Transport } from "../../src/core/ai/call";
import { defaultAiSettings } from "../../src/core/ai/config";
import { withConsent } from "../../src/core/ai/consent";
import { request } from "./helpers";

const script = fileURLToPath(new URL("../../scripts/ai-stub-server.mjs", import.meta.url));

let child: ChildProcess;
let base = "";
let log = "";

const transport: Transport = async (req) => {
  const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
  return { status: res.status, text: await res.text() };
};
const timers = {
  set: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

beforeAll(async () => {
  child = spawn(process.execPath, [script, "--port", "0"], { stdio: ["ignore", "pipe", "pipe"] });
  child.stderr?.on("data", (c: Buffer) => (log += `ERR ${c.toString()}`));
  base = await new Promise<string>((resolve, reject) => {
    child.once("error", reject);
    child.stdout?.on("data", (c: Buffer) => {
      log += c.toString();
      const m = /http:\/\/127\.0\.0\.1:\d+/.exec(log);
      if (m) resolve(m[0]);
    });
    setTimeout(() => reject(new Error("The stub did not start")), 10000);
  });
});

afterAll(() => {
  child.kill();
});

function settings(id: "anthropic" | "local", baseUrl: string) {
  const s = defaultAiSettings();
  return withConsent(
    {
      ...s,
      provider: id,
      providers: { ...s.providers, [id]: { ...s.providers[id], baseUrl, model: "stub-model" } },
    },
    id,
    true,
  );
}

describe("stub server", () => {
  it("answers an Anthropic request, and logs the path and that a header was present", async () => {
    const call = prepareCall(settings("anthropic", base), request());
    const reply = await sendCall(
      call,
      { transport, runner: null, key: "sk-test-stub", timers },
      new AbortController().signal,
    );
    expect(reply.text).toContain("ferry");
    expect(log).toContain("POST /v1/messages auth=yes");
  });

  it("answers an OpenAI-shaped request from a local model without a key", async () => {
    const call = prepareCall(settings("local", `${base}/v1`), request());
    const reply = await sendCall(
      call,
      { transport, runner: null, key: null, timers },
      new AbortController().signal,
    );
    expect(reply.text).toContain("ferry");
    expect(log).toContain("POST /v1/chat/completions auth=no");
  });

  it("never prints a key", () => {
    expect(log).not.toContain("sk-test-stub");
  });

  it("answers 404 for anything else", async () => {
    const res = await fetch(`${base}/nope`, { method: "POST", body: "{}" });
    expect(res.status).toBe(404);
  });
});
