import { describe, expect, it } from "vitest";
import { formatConnection, parseConnection } from "../../src/core/intake/connection";
import { conn, TOKEN, vector } from "./helpers";

const enc = (obj: unknown) =>
  "bts-intake1." + Buffer.from(JSON.stringify(obj)).toString("base64url");
const base = {
  v: 1,
  site: conn.site,
  campaign: conn.campaign,
  token: TOKEN,
  key: vector.publicKey,
};

describe("connection string", () => {
  it("round trips", () => {
    const r = parseConnection(formatConnection(conn));
    expect(r).toEqual({ ok: true, value: conn });
  });

  it("trims surrounding whitespace", () => {
    expect(parseConnection(`  ${formatConnection(conn)}\n`).ok).toBe(true);
  });

  it("allows http for localhost and 127.0.0.1 only", () => {
    expect(parseConnection(enc({ ...base, site: "http://localhost:8788" })).ok).toBe(true);
    expect(parseConnection(enc({ ...base, site: "http://127.0.0.1:8788" })).ok).toBe(true);
    expect(parseConnection(enc({ ...base, site: "http://example.com" })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, site: "http://localhost.evil.com" })).ok).toBe(false);
  });

  it("rejects a site with credentials, a path, a query or another scheme", () => {
    for (const site of [
      "https://u:p@example.test",
      "https://example.test/x",
      "https://example.test?x=1",
      "ftp://example.test",
      "not a url",
    ]) {
      expect(parseConnection(enc({ ...base, site })).ok, site).toBe(false);
    }
  });

  it("rejects a key with a private part, the wrong curve or type", () => {
    expect(parseConnection(enc({ ...base, key: { ...vector.publicKey, d: "x" } })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, key: { ...vector.publicKey, crv: "P-384" } })).ok).toBe(
      false,
    );
    expect(parseConnection(enc({ ...base, key: { ...vector.publicKey, kty: "RSA" } })).ok).toBe(
      false,
    );
    expect(parseConnection(enc({ ...base, key: { kty: "EC", crv: "P-256", x: "a" } })).ok).toBe(
      false,
    );
  });

  it("rejects a bad token, campaign, version, prefix or body", () => {
    expect(parseConnection(enc({ ...base, token: "short" })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, token: "A".repeat(44) })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, token: "+".repeat(43) })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, campaign: "Bad Campaign" })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, campaign: "-x" })).ok).toBe(false);
    expect(parseConnection(enc({ ...base, v: 2 })).ok).toBe(false);
    expect(parseConnection(formatConnection(conn).replace("bts-intake1.", "bts-intake2.")).ok).toBe(
      false,
    );
    expect(parseConnection("bts-intake1." + Buffer.from("not json").toString("base64url")).ok).toBe(
      false,
    );
    expect(parseConnection("bts-intake1.***").ok).toBe(false);
    expect(parseConnection("").ok).toBe(false);
    expect(parseConnection(enc([1, 2])).ok).toBe(false);
  });

  it("never carries the token in an error", () => {
    const r = parseConnection(enc({ ...base, site: "http://example.com" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain(TOKEN);
  });
});
