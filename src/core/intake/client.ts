import type { Connection, IntakeRecord } from "./types";

/** The one network call the client needs. The UI layer provides it over `requestUrl`. */
export interface Http {
  post(
    url: string,
    headers: Record<string, string>,
    body: string,
  ): Promise<{ status: number; text: string }>;
}

type Failure = { ok: false; error: string };

const MAX_RESPONSE = 1024 * 1024;
const MAX_RECORDS = 50;
const BATCH = 50;

const STATUS_TEXT: Record<number, string> = {
  401: "The site did not accept the token",
  429: "Too many attempts",
  503: "Intake sync is not set up on the site",
};

function endpoint(conn: Connection, name: "pull" | "ack"): string {
  return `${conn.site}/${conn.campaign}/intake/api/${name}`;
}

/** POST JSON and return the parsed object, or a failure whose text never holds the token. */
async function call(
  http: Http,
  conn: Connection,
  name: "pull" | "ack",
  body: unknown,
): Promise<{ ok: true; data: Record<string, unknown> } | Failure> {
  let reply: { status: number; text: string };
  try {
    reply = await http.post(
      endpoint(conn, name),
      { Authorization: `Bearer ${conn.token}`, "content-type": "application/json" },
      JSON.stringify(body),
    );
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: `Could not reach the site: ${raw.split(conn.token).join("[token]")}`,
    };
  }
  if (reply.status !== 200) {
    return {
      ok: false,
      error: STATUS_TEXT[reply.status] ?? `The site answered with status ${reply.status}`,
    };
  }
  if (reply.text.length > MAX_RESPONSE)
    return { ok: false, error: "The site's answer was too large" };
  let data: unknown;
  try {
    data = JSON.parse(reply.text);
  } catch {
    return { ok: false, error: "The site's answer was not JSON" };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, error: "The site's answer had an unexpected shape" };
  }
  const obj = data as Record<string, unknown>;
  if (obj["ok"] !== true) return { ok: false, error: "The site refused the request" };
  return { ok: true, data: obj };
}

function asRecord(value: unknown): IntakeRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const { id, campaign, created, payload, sig } = v;
  if (
    typeof id !== "string" ||
    typeof campaign !== "string" ||
    typeof created !== "number" ||
    !Number.isFinite(created) ||
    typeof payload !== "string" ||
    typeof sig !== "string"
  ) {
    return null;
  }
  return { id, campaign, created, payload, sig };
}

/** Ask the site for pending records. Nothing is deleted by a pull. */
export async function pullRecords(
  http: Http,
  conn: Connection,
): Promise<{ ok: true; records: IntakeRecord[] } | Failure> {
  const r = await call(http, conn, "pull", { campaign: conn.campaign });
  if (!r.ok) return r;
  const list = r.data["records"];
  if (!Array.isArray(list))
    return { ok: false, error: "The site's answer had an unexpected shape" };
  if (list.length > MAX_RECORDS) return { ok: false, error: "The site sent too many records" };
  const records: IntakeRecord[] = [];
  for (const item of list) {
    const rec = asRecord(item);
    if (!rec) return { ok: false, error: "The site sent a record with a missing field" };
    records.push(rec);
  }
  return { ok: true, records };
}

/** Tell the site which records were collected, in batches of 50. Stops at the first failure. */
export async function ackRecords(
  http: Http,
  conn: Connection,
  ids: readonly string[],
): Promise<{ ok: true; deleted: number } | Failure> {
  let deleted = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const r = await call(http, conn, "ack", {
      campaign: conn.campaign,
      ids: ids.slice(i, i + BATCH),
    });
    if (!r.ok) return r;
    const n = r.data["deleted"];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
      return { ok: false, error: "The site's answer had an unexpected shape" };
    }
    deleted += n;
  }
  return { ok: true, deleted };
}
