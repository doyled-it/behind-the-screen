import { describe, expect, it } from "vitest";
import { isLoopbackHost, parseBaseUrl } from "../../src/core/ai/endpoint";

describe("parseBaseUrl", () => {
  it.each([
    "ftp://localhost",
    "https://u:p@example.com",
    "https://u@example.com",
    "https://example.com/v1?key=1",
    "https://example.com/v1?",
    "https://example.com/#x",
    "https://example.com/#",
    "not a url",
    "",
    "   ",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://",
  ])("refuses %j", (text) => {
    expect(parseBaseUrl(text).ok).toBe(false);
  });

  it("allows plain http to a remote host and marks it plain", () => {
    const e = parseBaseUrl("http://example.com/v1");
    expect(e).toMatchObject({ ok: true, plain: true, loopback: false, host: "example.com" });
  });

  it("accepts https and strips trailing slashes", () => {
    const e = parseBaseUrl("  https://api.example.com/v1/// ");
    expect(e).toMatchObject({
      ok: true,
      url: "https://api.example.com/v1",
      origin: "https://api.example.com",
      plain: false,
      loopback: false,
    });
    const root = parseBaseUrl("https://api.example.com/");
    expect(root).toMatchObject({ ok: true, url: "https://api.example.com" });
  });

  it.each([
    "http://localhost:11434/v1",
    "http://127.0.0.1:1/v1",
    "http://127.255.0.9/v1",
    "http://[::1]:1/v1",
    "http://LOCALHOST/v1",
  ])("accepts loopback form %s", (text) => {
    expect(parseBaseUrl(text)).toMatchObject({ ok: true, loopback: true, plain: true });
  });

  it.each([
    "http://localhost.example.com/v1",
    "http://127.example.com/v1",
    "http://128.0.0.1/v1",
    "http://127.0.0.1.example.com/v1",
    "http://[::2]/v1",
    "http://0.0.0.0/v1",
  ])("does not treat look-alike %s as loopback", (text) => {
    expect(parseBaseUrl(text)).toMatchObject({ ok: true, loopback: false });
  });

  it("never echoes a password or secret in the reason", () => {
    for (const text of [
      "https://u:hunter2@h",
      "https://h/v1?token=hunter2",
      "ftp://hunter2.example",
      "hunter2",
    ]) {
      const r = parseBaseUrl(text);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).not.toContain("hunter2");
    }
  });

  it("keeps a path with encoded characters but no query", () => {
    expect(parseBaseUrl("https://h.example/a%20b")).toMatchObject({ ok: true });
  });
});

describe("isLoopbackHost", () => {
  it("matches only real loopback hosts", () => {
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("127.0.0.256")).toBe(false);
    expect(isLoopbackHost("10.0.0.1")).toBe(false);
    expect(isLoopbackHost("")).toBe(false);
  });
});
