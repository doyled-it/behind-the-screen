import type { IntakeEntry, IntakePlan } from "./plan";

const ID_MAX = 40;

function shortId(id: string): string {
  const flat = id.replace(/\s+/g, " ");
  return flat.length > ID_MAX ? `${flat.slice(0, ID_MAX)}...` : flat;
}

function line(e: IntakeEntry): string[] {
  switch (e.action) {
    case "create":
      return [`create     ${e.name}  ->  ${e.path}`];
    case "unchanged":
      return [`unchanged  ${e.name}  ->  ${e.path} (already there, will be acknowledged)`];
    case "conflict":
      return [
        `conflict   ${e.name}  ->  ${e.path} (a note is there and differs; it is kept unless you choose Replace)`,
        ...e.diff.map((d) => `${d.kind === "add" ? "+" : d.kind === "del" ? "-" : " "} ${d.text}`),
      ];
    case "rejected":
      return [
        `rejected   id ${shortId(e.id)}: ${e.reason ?? "unknown"} (not written, not acknowledged)`,
      ];
  }
}

/** The dry-run report as plain text. */
export function formatIntakeReport(plan: IntakePlan): string {
  if (plan.entries.length === 0) {
    return `No new characters for ${plan.campaign.name} on the intake site.`;
  }
  const count = (a: IntakeEntry["action"]) => plan.entries.filter((e) => e.action === a).length;
  const out = [
    `Intake sync for ${plan.campaign.name}: ${plan.entries.length} ${plan.entries.length === 1 ? "record" : "records"}`,
    `${count("create")} to create, ${count("unchanged")} unchanged, ${count("conflict")} conflict, ${count("rejected")} rejected`,
    "",
  ];
  for (const e of plan.entries) out.push(...line(e), "");
  return out.join("\n").trimEnd();
}
