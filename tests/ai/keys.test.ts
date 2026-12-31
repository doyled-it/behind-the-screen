import { describe, expect, it } from "vitest";
import { clearKey, readKey, secretId, writeKey, type SecretStore } from "../../src/core/ai/keys";

function memoryStore(): SecretStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getSecret: (id) => map.get(id) ?? null,
    setSecret: (id, value) => void map.set(id, value),
  };
}

describe("keys", () => {
  it("names one secret per provider", () => {
    expect(secretId("anthropic")).toBe("bts-ai-anthropic");
    expect(secretId("local")).toBe("bts-ai-local");
  });

  it("round-trips for the same origin", () => {
    const s = memoryStore();
    writeKey(s, "openai", "https://a.example", "sk-test-1");
    expect(readKey(s, "openai", "https://a.example")).toBe("sk-test-1");
  });

  it("returns a key only for the origin it was saved for", () => {
    const s = memoryStore();
    writeKey(s, "openai", "https://a.example", "sk-test-1");
    expect(readKey(s, "openai", "https://b.example")).toBeNull();
    expect(readKey(s, "openai", "http://a.example")).toBeNull();
    expect(readKey(s, "anthropic", "https://a.example")).toBeNull();
  });

  it("trims a pasted key and refuses one with inner whitespace", () => {
    const s = memoryStore();
    writeKey(s, "openai", "https://a.example", "  sk-test-1\n");
    expect(readKey(s, "openai", "https://a.example")).toBe("sk-test-1");
    for (const bad of [
      "sk test",
      "sk-te\nst",
      "sk-te\tst",
      "sk-\u00e9",
      "sk-\u200bx",
      "sk-\u0000x",
      "",
      "   ",
    ]) {
      expect(() => writeKey(s, "openai", "https://a.example", bad)).toThrow(Error);
    }
    // the refused key did not replace the good one
    expect(readKey(s, "openai", "https://a.example")).toBe("sk-test-1");
  });

  it("does not put the key in a refusal message", () => {
    const s = memoryStore();
    try {
      writeKey(s, "openai", "https://a.example", "sk-secret value");
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("sk-secret");
    }
  });

  it("does not leak the key when the store throws", () => {
    const s: SecretStore = {
      getSecret: () => null,
      setSecret: (_id, value) => {
        throw new Error(value);
      },
    };
    try {
      writeKey(s, "anthropic", "https://a.example", "sk-test-leak");
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("sk-test-leak");
    }
  });

  it("reads null on a broken or odd stored value", () => {
    const s = memoryStore();
    for (const v of [
      "",
      "sk-plain",
      "{",
      "null",
      "[]",
      '{"key":5,"origin":"o"}',
      '{"key":"","origin":"o"}',
      '{"key":"k"}',
    ]) {
      s.map.set("bts-ai-local", v);
      expect(readKey(s, "local", "o")).toBeNull();
    }
    const throwing: SecretStore = {
      getSecret: () => {
        throw new Error("boom");
      },
      setSecret: () => undefined,
    };
    expect(readKey(throwing, "local", "o")).toBeNull();
  });

  it("clears by writing an empty string", () => {
    const s = memoryStore();
    writeKey(s, "local", "http://localhost:1", "k");
    clearKey(s, "local");
    expect(s.map.get("bts-ai-local")).toBe("");
    expect(readKey(s, "local", "http://localhost:1")).toBeNull();
  });
});
