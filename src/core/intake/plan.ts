import type { Campaign } from "../campaigns";
import { validateNote } from "../validator";
import type { VaultAdapter } from "../vault-adapter";
import { diffLines, type DiffLine } from "./diff";
import { buildPcNote, campaignLink, pcNotePath } from "./pc-note";
import type { Connection, IntakeRecord } from "./types";
import { verifyRecord } from "./verify";

export interface IntakeEntry {
  /** The record id, the one to acknowledge. */
  id: string;
  /** The character name, or "" for a rejected record. */
  name: string;
  /** The note path, or "" for a rejected record. */
  path: string;
  action: "create" | "unchanged" | "conflict" | "rejected";
  /** Set for `rejected`: `wrong-campaign`, `bad-signature`, `bad-payload: ...` or `would-not-validate`. */
  reason?: string;
  /** The text at the path now, or "" when there is no note. */
  before: string;
  /** The note this record would write. "" for a rejected record. */
  after: string;
  diff: DiffLine[];
}

export interface IntakePlan {
  campaign: Campaign;
  entries: IntakeEntry[];
}

function rejected(id: string, reason: string): IntakeEntry {
  return { id, name: "", path: "", action: "rejected", reason, before: "", after: "", diff: [] };
}

/**
 * Plan what pulling these records would do, without writing. Each record is verified against the
 * connection first. A note already at the target path is `unchanged` when identical and a
 * `conflict` when not; paths are only made distinct among records of this pull.
 */
export async function planIntakeImport(
  records: readonly IntakeRecord[],
  conn: Connection,
  vault: VaultAdapter,
  campaign: Campaign,
): Promise<IntakePlan> {
  const files = await vault.listFiles();
  const existing = new Map(files.map((p) => [p.toLowerCase(), p]));
  const mdPaths = files.filter((p) => p.toLowerCase().endsWith(".md"));
  const link = campaignLink(campaign, mdPaths);
  const planned = new Set<string>();
  const entries: IntakeEntry[] = [];

  for (const record of records) {
    const verified = await verifyRecord(record, conn);
    if (!verified.ok) {
      entries.push(rejected(record.id, verified.reason));
      continue;
    }
    const name = verified.character.character;
    const natural = pcNotePath(campaign, name, planned);
    const path = existing.get(natural.toLowerCase()) ?? natural;
    planned.add(natural);
    const after = buildPcNote(verified.character, link);
    if (validateNote(path, after).issues.some((i) => i.severity === "error")) {
      entries.push(rejected(record.id, "would-not-validate"));
      continue;
    }
    let before = "";
    let action: IntakeEntry["action"] = "create";
    if (existing.has(path.toLowerCase())) {
      try {
        before = await vault.read(path);
        action = before === after ? "unchanged" : "conflict";
      } catch {
        entries.push(rejected(record.id, "unreadable-target"));
        continue;
      }
    }
    entries.push({
      id: record.id,
      name,
      path,
      action,
      before,
      after,
      diff: diffLines(before, after),
    });
  }
  return { campaign, entries };
}
