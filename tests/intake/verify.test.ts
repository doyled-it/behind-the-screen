import { describe, expect, it } from "vitest";
import { verifyRecord } from "../../src/core/intake/verify";
import type { IntakeRecord } from "../../src/core/intake/types";
import { conn, freshKeys, signWith, vector } from "./helpers";

const rec = vector.record;
const reject = async (r: IntakeRecord, c = conn) => {
  const out = await verifyRecord(r, c);
  expect(out.ok).toBe(false);
  if (!out.ok) expect(out.reason.length).toBeGreaterThan(0);
};

describe("verifyRecord", () => {
  it("accepts the fixture record", async () => {
    const out = await verifyRecord(rec, conn);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.character.character).toBe("Wren Ash");
  });

  it("rejects one changed payload byte", async () => {
    await reject({ ...rec, payload: rec.payload.replace("Wren", "Wran") });
  });

  it("rejects a changed id or created", async () => {
    await reject({ ...rec, id: rec.id.replace("0f", "1f") });
    await reject({ ...rec, created: rec.created + 1 });
  });

  it("rejects a changed campaign, even with the original signature", async () => {
    await reject({ ...rec, campaign: "other-campaign" });
  });

  it("rejects a record for another campaign even when validly signed", async () => {
    const keys = await freshKeys();
    const r = { ...rec, campaign: "other-campaign" };
    const sig = await signWith(keys.privateJwk, r);
    await reject({ ...r, sig }, { ...conn, key: keys.publicJwk });
  });

  it("rejects a different key", async () => {
    const keys = await freshKeys();
    await reject(rec, { ...conn, key: keys.publicJwk });
  });

  it("rejects an empty, truncated or non-base64 signature without throwing", async () => {
    await reject({ ...rec, sig: "" });
    await reject({ ...rec, sig: rec.sig.slice(0, 40) });
    await reject({ ...rec, sig: "!!!!" });
  });

  it("rejects a validly signed payload with an extra key", async () => {
    const keys = await freshKeys();
    const payload = JSON.stringify({ ...JSON.parse(rec.payload), spark: "x" });
    const r = { ...rec, payload };
    const sig = await signWith(keys.privateJwk, r);
    await reject({ ...r, sig }, { ...conn, key: keys.publicJwk });
  });

  it("accepts a validly signed record from a fresh key", async () => {
    const keys = await freshKeys();
    const sig = await signWith(keys.privateJwk, rec);
    const out = await verifyRecord({ ...rec, sig }, { ...conn, key: keys.publicJwk });
    expect(out.ok).toBe(true);
  });

  it("never throws on a broken key", async () => {
    await reject(rec, { ...conn, key: { kty: "EC", crv: "P-256", x: "a", y: "b" } });
  });
});
