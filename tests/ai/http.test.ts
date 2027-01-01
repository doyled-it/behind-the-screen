import { describe, expect, it } from "vitest";
import { DraftError, redact } from "../../src/core/ai/errors";
import { buildHttpRequest, parseHttpReply } from "../../src/core/ai/http";

const prompt = { system: "SYS rules", user: "Campaign: C\nThe party fled." };

describe("redact", () => {
  it("replaces the key, sk- tokens and bearer values", () => {
    expect(redact("bad key abc123XYZ here", "abc123XYZ")).toBe("bad key [key] here");
    expect(redact("Incorrect API key: sk-proj-AbC_123-x", null)).toBe("Incorrect API key: [key]");
    expect(redact("Authorization: Bearer tok.en/1+=", null)).toBe("Authorization: [key]");
    expect(redact("x sk-test-1 y sk-test-1", "sk-test-1")).toBe("x [key] y [key]");
  });
  it("covers a key that a server echoes JSON-escaped", () => {
    const key = 'a"b\\c';
    expect(redact(JSON.stringify({ m: key }), key)).not.toContain("b\\\\c");
    expect(redact("echo " + key, key)).toBe("echo [key]");
  });
  it("leaves text alone with no key and nothing key-like", () => {
    expect(redact("The server is busy.", null)).toBe("The server is busy.");
    expect(redact("a task: ask-me", null)).toBe("a task: ask-me");
  });
});

describe("buildHttpRequest", () => {
  it("builds the anthropic request", () => {
    const r = buildHttpRequest(
      "anthropic",
      "https://api.anthropic.com",
      "claude-sonnet-5-6",
      prompt,
    );
    expect(r.url).toBe("https://api.anthropic.com/v1/messages");
    expect(r.method).toBe("POST");
    expect(r.headers).toEqual({
      "Content-Type": "application/json",
      "anthropic-version": "2026-10-21",
    });
    expect(JSON.parse(r.body)).toEqual({
      model: "claude-sonnet-5-6",
      max_tokens: 8000,
      system: "SYS rules",
      messages: [{ role: "user", content: prompt.user }],
    });
  });

  it("builds the openai request with store false only for api.openai.com", () => {
    const a = buildHttpRequest("openai", "https://api.openai.com/v1", "m", prompt);
    expect(a.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(JSON.parse(a.body)).toEqual({
      model: "m",
      messages: [
        { role: "system", content: "SYS rules" },
        { role: "user", content: prompt.user },
      ],
      max_completion_tokens: 8000,
      store: false,
    });
    const b = JSON.parse(
      buildHttpRequest("openai", "https://gateway.example/v1/", "m", prompt).body,
    ) as object;
    expect(b).not.toHaveProperty("store");
    expect(b).toHaveProperty("max_completion_tokens", 8000);
    expect(buildHttpRequest("openai", "https://gateway.example/v1/", "m", prompt).url).toBe(
      "https://gateway.example/v1/chat/completions",
    );
    // a lookalike host does not get the store flag
    const c = JSON.parse(
      buildHttpRequest("openai", "https://api.openai.com.evil.test/v1", "m", prompt).body,
    ) as object;
    expect(c).not.toHaveProperty("store");
  });

  it("builds the local request with max_tokens and no store", () => {
    const r = buildHttpRequest("local", "http://localhost:11434/v1", "llama", prompt);
    expect(r.url).toBe("http://localhost:11434/v1/chat/completions");
    const body = JSON.parse(r.body) as Record<string, unknown>;
    expect(body.max_tokens).toBe(8000);
    expect(body).not.toHaveProperty("max_completion_tokens");
    expect(body).not.toHaveProperty("store");
  });

  it("has no tools field and no Authorization header, ever", () => {
    for (const id of ["anthropic", "openai", "local"] as const) {
      const r = buildHttpRequest(id, "https://h.example", "m", prompt);
      const body = JSON.parse(r.body) as Record<string, unknown>;
      for (const k of [
        "tools",
        "tool_choice",
        "functions",
        "function_call",
        "stream",
        "temperature",
        "top_p",
      ]) {
        expect(body).not.toHaveProperty(k);
      }
      expect(Object.keys(r.headers).map((h) => h.toLowerCase())).not.toContain("authorization");
    }
  });

  it("refuses a base url it cannot parse", () => {
    expect(() => buildHttpRequest("openai", "https://u:p@h.example", "m", prompt)).toThrow(
      DraftError,
    );
    expect(() => buildHttpRequest("openai", "nope", "m", prompt)).toThrow(DraftError);
  });

  it("keeps the DM's text as data inside JSON", () => {
    const p = { system: "S", user: 'x"}],"tools":[{"name":"rm"}],"y":["' };
    const body = JSON.parse(
      buildHttpRequest("anthropic", "https://h.example", "m", p).body,
    ) as Record<string, unknown>;
    expect(body).not.toHaveProperty("tools");
  });
});

describe("parseHttpReply", () => {
  const ok = (id: "anthropic" | "openai" | "local", obj: unknown, key: string | null = null) =>
    parseHttpReply(id, 200, JSON.stringify(obj), key);

  it("reads anthropic text blocks by type", () => {
    const r = ok("anthropic", {
      content: [
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: "Hello " },
        { type: "tool_use", name: "x" },
        { type: "text", text: "world" },
      ],
      stop_reason: "end_turn",
    });
    expect(r).toEqual({ text: "Hello world", truncated: false });
  });

  it("flags anthropic truncation and refusal", () => {
    expect(
      ok("anthropic", { content: [{ type: "text", text: "a" }], stop_reason: "max_tokens" })
        .truncated,
    ).toBe(true);
    expect(() =>
      ok("anthropic", { content: [{ type: "text", text: "a" }], stop_reason: "refusal" }),
    ).toThrow("The model declined to answer.");
    expect(() => ok("anthropic", { content: [], stop_reason: "refusal" })).toThrow(
      "The model declined to answer.",
    );
  });

  it("reads the openai shape", () => {
    expect(
      ok("openai", { choices: [{ message: { content: "Hi" }, finish_reason: "stop" }] }),
    ).toEqual({
      text: "Hi",
      truncated: false,
    });
    expect(
      ok("local", { choices: [{ message: { content: "Hi" }, finish_reason: "length" }] }).truncated,
    ).toBe(true);
    expect(
      ok("openai", {
        choices: [
          {
            message: {
              content: [
                { type: "text", text: "A" },
                { type: "text", text: "B" },
              ],
            },
          },
        ],
      }).text,
    ).toBe("AB");
    expect(() =>
      ok("openai", { choices: [{ message: { content: null, refusal: "no" } }] }),
    ).toThrow("The model declined to answer.");
  });

  it.each([
    ["html", "<html><body>Bad gateway</body></html>"],
    ["empty", ""],
    ["whitespace", "  \n"],
    ["json null", "null"],
    ["json string", '"hi"'],
    ["json array", "[]"],
    ["no content", "{}"],
    ["empty content", '{"content":[]}'],
    ["blank text", '{"content":[{"type":"text","text":"  "}]}'],
    ["no choices", '{"choices":[]}'],
    ["null content", '{"choices":[{"message":{"content":null}}]}'],
    ["number content", '{"choices":[{"message":{"content":5}}]}'],
  ])("reports a %s 200 reply plainly", (_name, body) => {
    for (const id of ["anthropic", "openai", "local"] as const) {
      expect(() => parseHttpReply(id, 200, body, null)).toThrow(
        new DraftError("The server sent a reply with no text."),
      );
    }
  });

  it("reports an error status with the server message", () => {
    expect(() =>
      parseHttpReply("openai", 429, JSON.stringify({ error: { message: "Slow down" } }), null),
    ).toThrow("The server answered 429: Slow down");
    expect(() => parseHttpReply("openai", 502, "<html>Bad gateway</html>", null)).toThrow(
      "The server answered 502: <html>Bad gateway</html>",
    );
    expect(() => parseHttpReply("openai", 500, "", null)).toThrow(/^The server answered 500: /);
  });

  it("cuts a long error to 300 characters", () => {
    try {
      parseHttpReply("openai", 500, "x".repeat(5000), null);
      expect.unreachable();
    } catch (e) {
      const m = (e as Error).message;
      expect(m.length).toBe("The server answered 500: ".length + 300);
    }
  });

  it("keeps the key out of an error message, even split by the cut", () => {
    const key = "sk-test-123";
    const bodies = [
      JSON.stringify({ error: { message: `Incorrect key ${key}` } }),
      `Incorrect key ${key}`,
      JSON.stringify({ error: { message: "p".repeat(290) + key } }),
      "p".repeat(290) + key,
      JSON.stringify({ error: { message: `Bearer ${key}` } }),
      JSON.stringify({ message: key }),
    ];
    for (const body of bodies) {
      try {
        parseHttpReply("anthropic", 401, body, key);
        expect.unreachable();
      } catch (e) {
        const m = (e as Error).message;
        expect(m).not.toContain(key);
        expect(m).not.toContain("sk-test");
        expect(m).not.toContain("123");
      }
    }
  });

  it("treats a 5xx with a JSON error object that has no message as the body", () => {
    expect(() => parseHttpReply("openai", 500, '{"error":{"code":7}}', null)).toThrow(
      'The server answered 500: {"error":{"code":7}}',
    );
  });
});

describe("M9: a key echoed in a successful reply", () => {
  it("is replaced in anthropic and chat replies", () => {
    const key = "my-secret-key-123";
    const a = parseHttpReply(
      "anthropic",
      200,
      JSON.stringify({ content: [{ type: "text", text: `hdr Bearer ${key} end` }] }),
      key,
    );
    expect(a.text).not.toContain(key);
    expect(a.text).toContain("[key]");
    const c = parseHttpReply(
      "local",
      200,
      JSON.stringify({ choices: [{ message: { content: `x ${key} y` } }] }),
      key,
    );
    expect(c.text).toBe("x [key] y");
  });
  it("leaves other key-shaped text alone", () => {
    const r = parseHttpReply(
      "local",
      200,
      JSON.stringify({ choices: [{ message: { content: "a sk-abc b" } }] }),
      "other-key",
    );
    expect(r.text).toBe("a sk-abc b");
  });
});
