import { describe, expect, it } from "vitest";
import {
  PROVIDER_IDS,
  PROVIDER_LABELS,
  defaultAiSettings,
  isCliProvider,
  parseAiSettings,
} from "../../src/core/ai/config";

describe("defaultAiSettings", () => {
  it("is off, with the documented defaults", () => {
    const s = defaultAiSettings();
    expect(s.provider).toBeNull();
    expect(s.timeoutSeconds).toBe(180);
    expect(s.allowedHttp).toEqual([]);
    expect(s.providers.anthropic.baseUrl).toBe("https://api.anthropic.com");
    expect(s.providers.openai.baseUrl).toBe("https://api.openai.com/v1");
    expect(s.providers.local.baseUrl).toBe("http://localhost:11434/v1");
    expect(s.providers.anthropic.model).toBe("claude-sonnet-5-6");
    expect(s.providers.openai.model).toBe("");
    expect(s.providers.pi.program).toBe("");
    for (const id of PROVIDER_IDS) expect(s.providers[id].consent).toBeNull();
  });

  it("returns a fresh object each call", () => {
    const a = defaultAiSettings();
    a.providers.anthropic.model = "x";
    a.allowedHttp.push("http://h");
    const b = defaultAiSettings();
    expect(b.providers.anthropic.model).toBe("claude-sonnet-5-6");
    expect(b.allowedHttp).toEqual([]);
  });
});

describe("labels and kinds", () => {
  it("labels every provider", () => {
    expect(PROVIDER_LABELS).toEqual({
      anthropic: "Anthropic",
      openai: "OpenAI-compatible",
      local: "local model",
      "claude-code": "Claude Code",
      pi: "Pi",
    });
  });
  it("tells CLI providers apart", () => {
    expect(isCliProvider("pi")).toBe(true);
    expect(isCliProvider("claude-code")).toBe(true);
    expect(isCliProvider("anthropic")).toBe(false);
  });
});

describe("parseAiSettings", () => {
  it("parses junk into defaults", () => {
    const d = defaultAiSettings();
    expect(parseAiSettings(null)).toEqual(d);
    expect(parseAiSettings("x")).toEqual(d);
    expect(parseAiSettings([])).toEqual(d);
    expect(parseAiSettings({ provider: "codex", timeoutSeconds: 1e9 })).toEqual({
      ...d,
      timeoutSeconds: 900,
    });
  });

  it("clamps the timeout", () => {
    expect(parseAiSettings({ timeoutSeconds: 1 }).timeoutSeconds).toBe(10);
    expect(parseAiSettings({ timeoutSeconds: "60" }).timeoutSeconds).toBe(180);
    expect(parseAiSettings({ timeoutSeconds: NaN }).timeoutSeconds).toBe(180);
    expect(parseAiSettings({ timeoutSeconds: 61.6 }).timeoutSeconds).toBe(62);
  });

  it("keeps good fields and drops bad ones", () => {
    const s = parseAiSettings({
      provider: "pi",
      allowedHttp: ["http://a.example", 3, null, "http://a.example"],
      providers: {
        pi: { model: "p/m", program: "/bin/pi", consent: "pi|/bin/pi|p/m" },
        openai: { baseUrl: 5, model: ["x"], consent: 7 },
        bogus: { model: "x" },
      },
    });
    expect(s.provider).toBe("pi");
    expect(s.allowedHttp).toEqual(["http://a.example"]);
    expect(s.providers.pi).toEqual({
      baseUrl: "",
      model: "p/m",
      program: "/bin/pi",
      consent: "pi|/bin/pi|p/m",
    });
    expect(s.providers.openai.baseUrl).toBe("https://api.openai.com/v1");
    expect(s.providers.openai.model).toBe("");
    expect(s.providers.openai.consent).toBeNull();
    expect("bogus" in s.providers).toBe(false);
  });

  it("is not polluted by __proto__ keys", () => {
    const raw: unknown = JSON.parse(
      '{"providers":{"__proto__":{"model":"x"}},"__proto__":{"provider":"pi"}}',
    );
    const s = parseAiSettings(raw);
    expect(s.provider).toBeNull();
    expect(({} as Record<string, unknown>).model).toBeUndefined();
  });
});
