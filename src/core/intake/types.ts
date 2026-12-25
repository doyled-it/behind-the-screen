/** One signed record as the site returns it. */
export interface IntakeRecord {
  id: string;
  campaign: string;
  /** Unix seconds. */
  created: number;
  /** The exact JSON text that was signed. */
  payload: string;
  /** base64url of the raw 64 byte ECDSA P-256 / SHA-256 signature. */
  sig: string;
}

/** What the DM pastes at setup, parsed. */
export interface Connection {
  site: string;
  campaign: string;
  token: string;
  key: JsonWebKey;
}

/** The character fields a record carries. Spark origin and secret are never stored. */
export interface IntakeCharacter {
  character: string;
  player: string;
  class: string;
  species: string;
  district: string;
  pronouns: string;
  background: string;
  bond: string;
  want: string;
  connection: string;
  level: number;
  hp: number;
  ac: number;
  modifier: number;
  age: number;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
