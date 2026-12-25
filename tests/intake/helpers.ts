import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Connection, IntakeRecord } from "../../src/core/intake/types";

interface Vector {
  publicKey: JsonWebKey;
  record: IntakeRecord;
}

export const vector: Vector = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../fixtures/intake/signed-record.json", import.meta.url)),
    "utf8",
  ),
) as Vector;

export const TOKEN = "A".repeat(43);

export const conn: Connection = {
  site: "https://example.test",
  campaign: "the-dungeon-games",
  token: TOKEN,
  key: vector.publicKey,
};

export const b64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");

/** Sign a record with a fresh key, so tests can build records that are validly signed. */
export async function signWith(
  privateJwk: JsonWebKey,
  r: { campaign: string; id: string; created: number; payload: string },
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const text = `bts-intake/1\n${r.campaign}\n${r.id}\n${r.created}\n${r.payload}`;
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(text),
  );
  return b64url(new Uint8Array(sig));
}

export async function freshKeys(): Promise<{ privateJwk: JsonWebKey; publicJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  return {
    privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey),
    publicJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
  };
}
