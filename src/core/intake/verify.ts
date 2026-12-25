import { fromBase64Url } from "./connection";
import { parsePayload } from "./payload";
import type { Connection, IntakeCharacter, IntakeRecord } from "./types";

export type VerifyResult = { ok: true; character: IntakeCharacter } | { ok: false; reason: string };

/** The bytes that were signed: `bts-intake/1\n<campaign>\n<id>\n<created>\n<payload>`. */
export function signingBytes(
  r: Pick<IntakeRecord, "campaign" | "id" | "created" | "payload">,
): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(
    `bts-intake/1\n${r.campaign}\n${r.id}\n${r.created}\n${r.payload}`,
  );
}

/**
 * Check a pulled record against the pinned connection: campaign, signature, then payload shape.
 * Never throws.
 */
export async function verifyRecord(record: IntakeRecord, conn: Connection): Promise<VerifyResult> {
  try {
    if (record.campaign !== conn.campaign) {
      return { ok: false, reason: "wrong-campaign" };
    }
    const sig = fromBase64Url(record.sig);
    if (!sig || sig.length !== 64) return { ok: false, reason: "bad-signature" };
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: conn.key.x, y: conn.key.y, ext: false },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      sig,
      signingBytes(record),
    );
    if (!valid) return { ok: false, reason: "bad-signature" };
    const parsed = parsePayload(record.payload);
    if (!parsed.ok) return { ok: false, reason: `bad-payload: ${parsed.error}` };
    return { ok: true, character: parsed.value };
  } catch {
    return { ok: false, reason: "bad-signature" };
  }
}
