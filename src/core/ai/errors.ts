/** An error whose message is safe to show the DM. */
export class DraftError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DraftError";
  }
}

export interface Reply {
  text: string;
  truncated: boolean;
}

/** Only the exact key, raw or JSON-escaped, becomes `[key]`. */
export function redactKey(text: string, key: string | null): string {
  let out = text;
  if (key) {
    const escaped = JSON.stringify(key).slice(1, -1);
    for (const v of escaped === key ? [key] : [escaped, key]) out = out.split(v).join("[key]");
  }
  return out;
}

/** The key (raw or JSON-escaped), anything shaped like `sk-...` and any `Bearer x` become `[key]`. */
export function redact(text: string, key: string | null): string {
  let out = redactKey(text, key);
  out = out.replace(/Bearer\s+[^\s"']+/gi, "[key]");
  out = out.replace(/(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]+/g, "$1[key]");
  return out;
}

export function cut(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}
