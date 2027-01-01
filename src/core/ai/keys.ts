import type { HttpProviderId } from "./config";

export interface SecretStore {
  getSecret(id: string): string | null;
  setSecret(id: string, value: string): void;
}

export function secretId(id: HttpProviderId): string {
  return `bts-ai-${id}`;
}

/** The key, only when it was saved for this origin. Anything odd reads as no key. */
export function readKey(store: SecretStore, id: HttpProviderId, origin: string): string | null {
  let raw: string | null;
  try {
    raw = store.getSecret(secretId(id));
  } catch {
    return null;
  }
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { key, origin: saved } = v as { key?: unknown; origin?: unknown };
  if (typeof key !== "string" || key === "" || typeof saved !== "string") return null;
  return saved === origin ? key : null;
}

/** Throws an Error whose message is fixed and never holds the key. */
export function writeKey(
  store: SecretStore,
  id: HttpProviderId,
  origin: string,
  key: string,
): void {
  const k = key.trim();
  if (k === "") throw new Error("Enter a key.");
  if (!/^[\x21-\x7e]+$/.test(k)) {
    throw new Error("A key can only hold printable characters with no spaces or line breaks.");
  }
  try {
    store.setSecret(secretId(id), JSON.stringify({ key: k, origin }));
  } catch {
    throw new Error("The key could not be saved.");
  }
}

export function clearKey(store: SecretStore, id: HttpProviderId): void {
  store.setSecret(secretId(id), "");
}
