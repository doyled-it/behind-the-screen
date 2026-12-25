import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import campaign from "../../schemas/campaign.schema.json";
import common from "../../schemas/common.schema.json";
import creature from "../../schemas/creature.schema.json";
import encounter from "../../schemas/encounter.schema.json";
import event from "../../schemas/event.schema.json";
import faction from "../../schemas/faction.schema.json";
import location from "../../schemas/location.schema.json";
import loot from "../../schemas/loot.schema.json";
import npc from "../../schemas/npc.schema.json";
import pc from "../../schemas/pc.schema.json";
import sessionZero from "../../schemas/session-zero.schema.json";
import session from "../../schemas/session.schema.json";
import table from "../../schemas/table.schema.json";
import thread from "../../schemas/thread.schema.json";

/** Schema name (the `bts-type` value) to its JSON Schema document. */
const documents: Record<string, object> = {
  campaign,
  "session-zero": sessionZero,
  session,
  pc,
  npc,
  location,
  faction,
  thread,
  loot,
  event,
  encounter,
  creature,
  table,
};

/** The schema names a note can select, in a stable order. */
export const SCHEMA_NAMES: readonly string[] = Object.keys(documents);

// strict is off because the schemas carry annotation keywords ("description" beside "$ref",
// "if" without "type") that Ajv's strict mode rejects. allErrors reports every problem in a
// note instead of the first. Formats are not used, so ajv-formats is not needed.
const ajv = new Ajv({ strict: false, allErrors: true });
// The per-type schemas reference this one by relative "$ref", so it must be registered first.
ajv.addSchema(common);

const compiled = new Map<string, ValidateFunction>();
for (const [name, document] of Object.entries(documents)) {
  compiled.set(name, ajv.compile(document));
}

/** Validate parsed frontmatter against one named schema. Returns Ajv's errors (empty when valid). */
export function validateAgainst(name: string, frontmatter: unknown): ErrorObject[] {
  const validate = compiled.get(name);
  if (!validate) return [];
  validate(frontmatter);
  return validate.errors ?? [];
}
