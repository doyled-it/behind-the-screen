import { stripInvisible } from "./invisible";
import type { DraftKind } from "../post-session/draft-provider";

export type Shape = "prose" | "one-line" | "lines";

export const MAX_DRAFT = 20000;

export interface Cleaned {
  text: string;
  removed: string[];
}

export function shapeOf(kind: DraftKind): Shape {
  switch (kind) {
    case "npc-update":
    case "thread-update":
      return "one-line";
    case "next-seeds":
    case "scene-ideas":
    case "secret-ideas":
      return "lines";
    default:
      return "prose";
  }
}

export function isPlayerVisible(kind: DraftKind): boolean {
  return kind === "recap";
}

/** A warning for kinds whose text is written where players may read it, or null. Level 1 default, owner to confirm. */
export function playerWarning(kind: DraftKind): string | null {
  if (kind === "recap") return "Players can read a recap. Check it for secrets.";
  if (kind === "npc-update" || kind === "thread-update")
    return "This line goes in the open part of the note, where players may read it. Check it for secrets.";
  return null;
}

const LABELS = [
  "hidden characters",
  "code formatting",
  "HTML or template tags",
  "links",
  "embeds",
  "headings or dividers",
  "text over the limit",
  "text that kept changing",
] as const;
type Label = (typeof LABELS)[number];

// A list prefix (bullets, numbers, nesting) at the start of a line.
const LIST_PREFIX = /^[ \t]*(?:(?:[-*+•‣◦]|\d{1,9}[.)])(?:[ \t]+|$))+/;
const TASK_BOX = /^\[[ xX]\](?:[ \t]+|$)/;

function stripHidden(s: string, hit: (l: Label) => void): string {
  const out = stripInvisible(s);
  if (out !== s) hit("hidden characters");
  return out;
}

function stripCode(s: string, hit: (l: Label) => void): string {
  const out = s.replace(/`/g, "").replace(/~{3,}/g, "");
  if (out !== s) hit("code formatting");
  return out;
}

function stripTags(s: string, hit: (l: Label) => void): string {
  const out = s.replace(/</g, "‹");
  if (out !== s) hit("HTML or template tags");
  return out;
}

function stripComments(s: string, hit: (l: Label) => void): string {
  const out = s.replace(/%%+/g, "").replace(/\$\$+/g, "").replace(/::/g, ":");
  if (out !== s) hit("hidden characters");
  return out;
}

function stripLinks(s: string, hit: (l: Label) => void): string {
  let out = s.replace(/^[ \t>]*(?:(?:[-*+•‣◦]|\d{1,9}[.)])[ \t]+)*\[[^\]\n]*\]:[^\n]*$/gm, "");
  out = out.replace(/(!?)\[([^\]\n]*)\]\(([^)\n]*)\)/g, (_m, bang: string, text: string) => {
    if (bang) hit("embeds");
    return text;
  });
  out = out.replace(/\]\(/g, "] (");
  out = out.replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, "(link removed)");
  out = out.replace(/\b(?:https?|ftp|wss?):\/+\S*/gi, "(link removed)");
  out = out.replace(/(^|[\s([])\/\/[a-z0-9]\S*/gi, "$1(link removed)");
  out = out.replace(/\b(?:data|javascript|vbscript|file|mailto|obsidian):\S+/gi, "(link removed)");
  if (out !== s) hit("links");
  return out;
}

function stripBlockMarkers(s: string, hit: (l: Label) => void): string {
  const lines: string[] = [];
  for (const line of s.split("\n")) {
    if (/^[ \t]*[-=*_][-=*_ \t]*$/.test(line)) continue;
    const m =
      /^([ \t]*(?:(?:[-*+•‣◦]|\d{1,9}[.)])[ \t]+)*)(?:(?:#{1,6}(?:[ \t]+|$)|>[ \t]?)[ \t]*)+/.exec(
        line,
      );
    lines.push(m ? (m[1] ?? "") + line.slice(m[0].length) : line);
  }
  const out = lines.join("\n");
  if (out !== s) hit("headings or dividers");
  return out;
}

function stripMarkers(line: string): string {
  let cur = line;
  for (;;) {
    const next = cur.replace(LIST_PREFIX, "").replace(TASK_BOX, "");
    if (next === cur) return cur.trim();
    cur = next;
  }
}

function shape(s: string, kind: DraftKind): string {
  const sh = shapeOf(kind);
  if (sh === "prose") return s;
  const items = s
    .split("\n")
    .map(stripMarkers)
    .filter((l) => l !== "");
  return sh === "lines" ? items.join("\n") : items.join(" ");
}

function stripEmbedMarks(s: string, hit: (l: Label) => void): string {
  const out = s.replace(/!+(?=\[)/g, "");
  if (out !== s) hit("embeds");
  return out;
}

function pass(s: string, kind: DraftKind, hit: (l: Label) => void): string {
  let t = stripCode(s, hit);
  t = stripTags(t, hit);
  t = stripComments(t, hit);
  t = stripLinks(t, hit);
  t = stripBlockMarkers(t, hit);
  t = shape(t, kind);
  return stripEmbedMarks(t, hit);
}

function cutAt(s: string, max: number): string {
  if (s.length <= max) return s;
  let out = s.slice(0, max);
  if (/[\ud800-\udbff]$/.test(out)) out = out.slice(0, -1);
  return out.trimEnd();
}

/**
 * Makes model output inert before it reaches a field. The steps run again until the text stops
 * changing, so removing one thing cannot leave behind something that a later step would have caught.
 */
export function cleanDraft(raw: string, kind: DraftKind): Cleaned {
  const found = new Set<Label>();
  const hit = (l: Label) => void found.add(l);

  let text = raw.replace(/\r\n?/g, "\n").replace(/[\u2028\u2029]/g, "\n");
  text = text.replace(/\p{Zs}/gu, " ");
  text = stripHidden(text, hit);
  // Cap before the passes: some of their patterns are quadratic, and a program can print megabytes.
  if (text.length > MAX_DRAFT) {
    text = cutAt(text, MAX_DRAFT);
    found.add("text over the limit");
  }
  text = text.trim();
  let settled = false;
  for (let i = 0; i < 8; i++) {
    const next = pass(text, kind, hit).trim();
    if (next === text) {
      settled = true;
      break;
    }
    text = next;
  }
  if (!settled) {
    found.add("text that kept changing");
    return { text: "", removed: LABELS.filter((l) => found.has(l)) };
  }
  if (text.length > MAX_DRAFT) {
    text = cutAt(text, MAX_DRAFT);
    found.add("text over the limit");
  }
  return { text, removed: LABELS.filter((l) => found.has(l)) };
}
