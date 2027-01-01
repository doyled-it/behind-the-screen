import type { Connection, Result } from "./types";

const PREFIX = "bts-intake1.";
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const COORD = /^[A-Za-z0-9_-]+$/;

export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function checkSite(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/" || raw.replace(/\/$/, "").includes("/", raw.indexOf("//") + 2))
    return null;
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol === "https:" || (url.protocol === "http:" && local)) {
    return url.origin;
  }
  return null;
}

function checkKey(raw: unknown): JsonWebKey | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const k = raw as Record<string, unknown>;
  if (k["kty"] !== "EC" || k["crv"] !== "P-256" || "d" in k) return null;
  const { x, y } = k;
  if (typeof x !== "string" || typeof y !== "string" || !COORD.test(x) || !COORD.test(y))
    return null;
  return { kty: "EC", crv: "P-256", x, y };
}

/** Parse a connection string strictly. Never throws; the error never contains the token. */
export function parseConnection(text: string): Result<Connection> {
  const trimmed = text.trim();
  if (!trimmed.startsWith(PREFIX)) return { ok: false, error: "Not an intake connection string." };
  const bytes = fromBase64Url(trimmed.slice(PREFIX.length));
  if (!bytes) return { ok: false, error: "The connection string is not valid base64url." };
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, error: "The connection string does not hold valid JSON." };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, error: "The connection string does not hold an object." };
  }
  const d = data as Record<string, unknown>;
  if (d["v"] !== 1) return { ok: false, error: "Unsupported connection version." };
  const site = checkSite(d["site"]);
  if (site === null) {
    return { ok: false, error: "The site must be an https address (http only for localhost)." };
  }
  const campaign = d["campaign"];
  if (typeof campaign !== "string" || !SLUG.test(campaign)) {
    return { ok: false, error: "The campaign id is not a lowercase slug." };
  }
  const token = d["token"];
  if (typeof token !== "string" || !TOKEN.test(token)) {
    return { ok: false, error: "The token is not the expected shape." };
  }
  const key = checkKey(d["key"]);
  if (key === null) return { ok: false, error: "The key is not an EC P-256 public key." };
  return { ok: true, value: { site, campaign, token, key } };
}

export function formatConnection(c: Connection): string {
  const json = JSON.stringify({
    v: 1,
    site: c.site,
    campaign: c.campaign,
    token: c.token,
    key: c.key,
  });
  return PREFIX + toBase64Url(new TextEncoder().encode(json));
}
