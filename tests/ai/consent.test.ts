import { describe, expect, it } from "vitest";
import { defaultAiSettings } from "../../src/core/ai/config";
import { destinationOf, hasConsent, readiness, withConsent } from "../../src/core/ai/consent";

const env = { desktop: true, secrets: true, hasKey: true };

describe("destinationOf", () => {
  it("describes each provider", () => {
    const s = defaultAiSettings();
    expect(destinationOf(s, "anthropic")).toEqual({
      fingerprint: "anthropic|https://api.anthropic.com",
      description: "Your notes are sent to https://api.anthropic.com.",
      problem: null,
    });
    expect(destinationOf(s, "openai")).toMatchObject({
      fingerprint: "openai|https://api.openai.com/v1",
      problem: "A model name is needed.",
    });
    expect(destinationOf(s, "local").description).toBe(
      "Your notes are sent to http://localhost:11434/v1 on this device.",
    );
    expect(destinationOf(s, "claude-code").description).toBe(
      "Your notes are given to claude, which sends them to the account Claude Code is signed in to. The program\u0027s own settings and environment variables can change where it sends.",
    );
    expect(destinationOf(s, "pi").description).toBe(
      "Your notes are given to pi, which sends them to the model provider set up in Pi. The program\u0027s own settings and environment variables can change where it sends.",
    );
    expect(destinationOf(s, "claude-code").fingerprint).toBe("claude-code|");
    expect(destinationOf(s, "pi").fingerprint).toBe("pi||");
  });

  it("says another machine for a remote local model", () => {
    const s = defaultAiSettings();
    s.providers.local.model = "m";
    s.providers.local.baseUrl = "https://box.example/v1";
    expect(destinationOf(s, "local").description).toBe(
      "Your notes are sent to https://box.example/v1 on another machine.",
    );
  });

  it("flags a bad address and empty models, without echoing the address", () => {
    const s = defaultAiSettings();
    s.providers.anthropic.baseUrl = "https://u:hunter2@x.example";
    const d = destinationOf(s, "anthropic");
    expect(d.problem).toBeTruthy();
    expect(JSON.stringify(d)).not.toContain("hunter2");
    s.providers.anthropic.model = "  ";
    s.providers.anthropic.baseUrl = "https://x.example";
    expect(destinationOf(s, "anthropic").problem).toBeTruthy();
  });

  it("flags plain http to a remote host until the origin is allowed", () => {
    const s = defaultAiSettings();
    s.providers.openai.baseUrl = "http://box.example:8080/v1";
    s.providers.openai.model = "m";
    expect(destinationOf(s, "openai").problem).toMatch(/unencrypted/i);
    s.allowedHttp = ["http://box.example:8080"];
    expect(destinationOf(s, "openai").problem).toBeNull();
  });

  it("does not let an allowed origin cover another port or host", () => {
    const s = defaultAiSettings();
    s.providers.openai.model = "m";
    s.allowedHttp = ["http://box.example:8080"];
    s.providers.openai.baseUrl = "http://box.example:8081/v1";
    expect(destinationOf(s, "openai").problem).toBeTruthy();
    s.providers.openai.baseUrl = "http://box.example.evil.test/v1";
    expect(destinationOf(s, "openai").problem).toBeTruthy();
  });

  it("allows plain http to loopback with no second toggle", () => {
    const s = defaultAiSettings();
    s.providers.local.model = "m";
    expect(destinationOf(s, "local").problem).toBeNull();
  });
});

describe("consent", () => {
  it("starts with no consent and grants for the current destination", () => {
    const s = defaultAiSettings();
    expect(hasConsent(s, "anthropic")).toBe(false);
    const t = withConsent(s, "anthropic", true);
    expect(hasConsent(t, "anthropic")).toBe(true);
    expect(hasConsent(s, "anthropic")).toBe(false);
    expect(hasConsent(withConsent(t, "anthropic", false), "anthropic")).toBe(false);
  });

  it("lapses consent when the address changes", () => {
    let s = withConsent(defaultAiSettings(), "anthropic", true);
    s = {
      ...s,
      providers: {
        ...s.providers,
        anthropic: { ...s.providers.anthropic, baseUrl: "https://other.example" },
      },
    };
    expect(hasConsent(s, "anthropic")).toBe(false);
  });

  it("lapses pi consent when the model or program changes", () => {
    let s = withConsent(defaultAiSettings(), "pi", true);
    expect(hasConsent(s, "pi")).toBe(true);
    const m = { ...s, providers: { ...s.providers, pi: { ...s.providers.pi, model: "a/b" } } };
    expect(hasConsent(m, "pi")).toBe(false);
    const p = { ...s, providers: { ...s.providers, pi: { ...s.providers.pi, program: "/x/pi" } } };
    expect(hasConsent(p, "pi")).toBe(false);
    s = withConsent(s, "pi", false);
    expect(hasConsent(s, "pi")).toBe(false);
  });

  it("does not lapse claude-code consent on a model change", () => {
    const s = withConsent(defaultAiSettings(), "claude-code", true);
    const m = {
      ...s,
      providers: { ...s.providers, "claude-code": { ...s.providers["claude-code"], model: "x" } },
    };
    expect(hasConsent(m, "claude-code")).toBe(true);
  });

  it("refuses to grant while the destination has a problem", () => {
    const s = defaultAiSettings(); // openai has no model
    const t = withConsent(s, "openai", true);
    expect(t.providers.openai.consent).toBeNull();
    expect(hasConsent(t, "openai")).toBe(false);
  });

  it("never counts stored consent as given while there is a problem", () => {
    const s = defaultAiSettings();
    s.providers.openai.consent = "openai|https://api.openai.com/v1";
    expect(hasConsent(s, "openai")).toBe(false);
  });

  it("revoking works even with a problem", () => {
    const s = defaultAiSettings();
    s.providers.openai.consent = "x";
    expect(withConsent(s, "openai", false).providers.openai.consent).toBeNull();
  });
});

describe("readiness", () => {
  it("explains each way of not being ready", () => {
    const s = defaultAiSettings();
    expect(readiness(s, env)).toEqual({ ready: false, reason: "No provider is chosen." });
    s.provider = "anthropic";
    expect(readiness(s, { ...env, secrets: false })).toEqual({
      ready: false,
      reason: "Update Obsidian to 1.11.4 or later.",
    });
    expect(readiness(s, env)).toMatchObject({
      ready: false,
      reason: expect.stringMatching(/consent|allow/i) as string,
    });
    const c = withConsent(s, "anthropic", true);
    expect(readiness(c, { ...env, hasKey: false })).toMatchObject({
      ready: false,
      reason: expect.stringMatching(/key/i) as string,
    });
    expect(readiness(c, env)).toEqual({ ready: true });
  });

  it("blocks harness providers off desktop", () => {
    let s = defaultAiSettings();
    s.provider = "claude-code";
    s = withConsent(s, "claude-code", true);
    expect(readiness(s, env)).toEqual({ ready: true });
    expect(readiness(s, { ...env, desktop: false })).toMatchObject({ ready: false });
  });

  it("reports a destination problem before consent", () => {
    const s = defaultAiSettings();
    s.provider = "openai";
    const r = readiness(s, env);
    expect(r).toEqual({ ready: false, reason: "A model name is needed." });
  });

  it("needs no key for a local model", () => {
    let s = defaultAiSettings();
    s.provider = "local";
    s.providers.local.model = "m";
    s = withConsent(s, "local", true);
    expect(readiness(s, { ...env, hasKey: false })).toEqual({ ready: true });
  });

  it("is not ready when the stored consent is for another address", () => {
    let s = defaultAiSettings();
    s.provider = "anthropic";
    s = withConsent(s, "anthropic", true);
    s.providers.anthropic.baseUrl = "https://elsewhere.example";
    expect(readiness(s, env).ready).toBe(false);
  });
});
