import { describe, expect, it } from "vitest";
import { ackRecords, pullRecords, type Http } from "../../src/core/intake/client";
import { conn, TOKEN, vector } from "./helpers";

interface Call {
  url: string;
  headers: Record<string, string>;
  body: string;
}

function fake(replies: { status: number; text: string }[] | Error) {
  const calls: Call[] = [];
  const http: Http = {
    post(url, headers, body) {
      calls.push({ url, headers, body });
      if (replies instanceof Error) return Promise.reject(replies);
      const r = replies.shift();
      return r ? Promise.resolve(r) : Promise.reject(new Error("no reply"));
    },
  };
  return { http, calls };
}

const ok = (o: unknown) => ({ status: 200, text: JSON.stringify(o) });

describe("pullRecords", () => {
  it("posts to the pull path with the bearer token and returns the records", async () => {
    const { http, calls } = fake([ok({ ok: true, records: [vector.record] })]);
    const r = await pullRecords(http, conn);
    expect(r).toEqual({ ok: true, records: [vector.record] });
    expect(calls[0]?.url).toBe("https://example.test/the-dungeon-games/intake/api/pull");
    expect(calls[0]?.headers["Authorization"]).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]?.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(calls[0]?.body ?? "")).toEqual({ campaign: "the-dungeon-games" });
  });

  it("returns an empty list", async () => {
    const r = await pullRecords(fake([ok({ ok: true, records: [] })]).http, conn);
    expect(r).toEqual({ ok: true, records: [] });
  });

  it("maps statuses to plain messages", async () => {
    const msg = async (status: number) => {
      const r = await pullRecords(fake([{ status, text: "{}" }]).http, conn);
      expect(r.ok).toBe(false);
      return r.ok ? "" : r.error;
    };
    expect(await msg(401)).toBe("The site did not accept the token");
    expect(await msg(429)).toBe("Too many attempts");
    expect(await msg(503)).toBe("Intake sync is not set up on the site");
    expect(await msg(500)).toMatch(/500/);
  });

  it("rejects malformed JSON, the wrong shape and ok:false", async () => {
    for (const text of [
      "nope",
      "[]",
      JSON.stringify({ ok: true }),
      JSON.stringify({ ok: false, errors: ["x"] }),
      JSON.stringify({ ok: true, records: "x" }),
    ]) {
      const r = await pullRecords(fake([{ status: 200, text }]).http, conn);
      expect(r.ok, text).toBe(false);
    }
  });

  it("rejects a response over 1 MiB", async () => {
    const r = await pullRecords(
      fake([{ status: 200, text: "x".repeat(1024 * 1024 + 1) }]).http,
      conn,
    );
    expect(r.ok).toBe(false);
  });

  it("treats a record missing a field or of the wrong type as an error", async () => {
    for (const bad of [
      { ...vector.record, sig: undefined },
      { ...vector.record, created: "1" },
      { ...vector.record, id: 5 },
      null,
    ]) {
      const r = await pullRecords(
        fake([ok({ ok: true, records: [vector.record, bad] })]).http,
        conn,
      );
      expect(r.ok).toBe(false);
    }
  });

  it("rejects more than 50 records", async () => {
    const many = Array.from({ length: 51 }, () => vector.record);
    expect((await pullRecords(fake([ok({ ok: true, records: many })]).http, conn)).ok).toBe(false);
  });

  it("turns a thrown network error into ok:false without the token", async () => {
    const r = await pullRecords(
      fake(new Error(`connect failed, header Bearer ${TOKEN}`)).http,
      conn,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain(TOKEN);
  });
});

describe("ackRecords", () => {
  it("posts ids with the campaign and sums deleted", async () => {
    const { http, calls } = fake([ok({ ok: true, deleted: 2 })]);
    const r = await ackRecords(http, conn, ["a", "b"]);
    expect(r).toEqual({ ok: true, deleted: 2 });
    expect(calls[0]?.url).toBe("https://example.test/the-dungeon-games/intake/api/ack");
    expect(JSON.parse(calls[0]?.body ?? "")).toEqual({
      campaign: "the-dungeon-games",
      ids: ["a", "b"],
    });
  });

  it("sends nothing for no ids", async () => {
    const { http, calls } = fake([]);
    expect(await ackRecords(http, conn, [])).toEqual({ ok: true, deleted: 0 });
    expect(calls).toHaveLength(0);
  });

  it("batches by 50", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `id${i}`);
    const { http, calls } = fake([
      ok({ ok: true, deleted: 50 }),
      ok({ ok: true, deleted: 50 }),
      ok({ ok: true, deleted: 20 }),
    ]);
    const r = await ackRecords(http, conn, ids);
    expect(r).toEqual({ ok: true, deleted: 120 });
    expect(calls.map((c) => (JSON.parse(c.body) as { ids: string[] }).ids.length)).toEqual([
      50, 50, 20,
    ]);
  });

  it("stops at the first failed batch and reports it", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `id${i}`);
    const { http, calls } = fake([{ status: 401, text: "{}" }]);
    const r = await ackRecords(http, conn, ids);
    expect(r).toEqual({ ok: false, error: "The site did not accept the token" });
    expect(calls).toHaveLength(1);
  });

  it("rejects a bad reply shape and keeps the token out of errors", async () => {
    expect((await ackRecords(fake([ok({ ok: true })]).http, conn, ["a"])).ok).toBe(false);
    const r = await ackRecords(fake(new Error(`oops ${TOKEN}`)).http, conn, ["a"]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain(TOKEN);
  });
});
