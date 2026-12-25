import loot from "../../../../schemas/loot.schema.json";
import npc from "../../../../schemas/npc.schema.json";
import thread from "../../../../schemas/thread.schema.json";
import type { NoteRef } from "../../../core/post-session/context";

interface EnumSchema {
  properties: Record<string, { enum?: string[] }>;
}

function values(schema: unknown, key: string): string[] {
  return (schema as EnumSchema).properties[key]?.enum ?? [];
}

/** Allowed values come from the schemas, the single source of truth. */
export const NPC_STATUSES = values(npc, "bts-status");
export const THREAD_KINDS = values(thread, "bts-kind");
export const LOOT_STATUSES = values(loot, "bts-status");

export const THREAD_ACTIONS: Record<string, string> = {
  advance: "Advanced",
  resolve: "Resolved",
  dormant: "Set aside",
  reopen: "Reopened",
};

export function asOptions(values: readonly string[]): Record<string, string> {
  return Object.fromEntries(values.map((v) => [v, v.charAt(0).toUpperCase() + v.slice(1)]));
}

export function refOptions(refs: readonly NoteRef[], prefix = ""): Record<string, string> {
  return Object.fromEntries(refs.map((r) => [r.path, `${prefix}${r.name}`]));
}

/** Local calendar date as YYYY-MM-DD. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A trimmed string, or undefined when empty, so empty keys are never stored. */
export function opt(value: string | undefined): string | undefined {
  const t = (value ?? "").trim();
  return t === "" ? undefined : t;
}
