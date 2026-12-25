import { STRONG_START_TYPES, type ImportPlan } from "./types";

function plain(value: unknown): string {
  return Array.isArray(value) ? value.map(String).join(", ") : String(value);
}

function lineCount(text: string): number {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.length;
}

/** The dry-run report for a plan: plain text with `\n`, deterministic, in plan order. */
export function formatImportReport(plan: ImportPlan): string {
  const imports = plan.notes.filter((n) => n.action === "import");
  const skipped = plan.notes.filter((n) => n.action === "skip");
  const warnings = plan.notes.flatMap((n) => n.warnings);

  const out: string[] = [
    "Strong Start import (dry run)",
    `Notes to import: ${imports.length}, skipped: ${skipped.length}, warnings: ${warnings.length}, not Strong Start: ${plan.ignored}`,
  ];

  if (imports.length === 0) {
    out.push("Nothing to import.");
  } else {
    for (const type of STRONG_START_TYPES) {
      const count = imports.filter((n) => n.ssType === type).length;
      if (count > 0) out.push(`  ${type}: ${count}`);
    }
    out.push("", "Changes");
    for (const note of imports) {
      out.push(`  ${note.path}`);
      for (const [key, value] of note.added) out.push(`    + ${key}: ${plain(value)}`);
      if (note.bodyAdded !== "") out.push(`    + body: ${lineCount(note.bodyAdded)} lines`);
    }
  }

  if (skipped.length > 0) {
    out.push("", "Skipped");
    for (const note of skipped) out.push(`  ${note.path}: ${note.reason ?? ""}`);
  }

  if (warnings.length > 0) {
    out.push("", "Warnings");
    for (const w of warnings) out.push(`  ${w.path}: ${w.code}: ${w.message}`);
  }

  return out.join("\n") + "\n";
}
