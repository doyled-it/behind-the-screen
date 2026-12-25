import { promises as fs } from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import bundleSchema from "../../schemas/publish-bundle.schema.json";
import { FRONTMATTER_ALLOWLIST } from "../../src/core/publish/allowlist";
import { validateNote } from "../../src/core/validator";

const root = path.resolve(__dirname, "../..");
const ajv = new Ajv({ strict: false, allErrors: true });
const validate = ajv.compile(bundleSchema);

interface TestNote {
  type: string;
  slug: string;
  frontmatter: Record<string, unknown>;
  [key: string]: unknown;
}
interface TestBundle {
  campaign: Record<string, unknown>;
  home: unknown;
  notes: TestNote[];
  [key: string]: unknown;
}

async function golden(): Promise<TestBundle> {
  const text = await fs.readFile(
    path.join(root, "fixtures/publish/lantern-coast.bundle.json"),
    "utf8",
  );
  return JSON.parse(text) as TestBundle;
}

function mutate(base: TestBundle, change: (copy: TestBundle) => void): TestBundle {
  const copy = JSON.parse(JSON.stringify(base)) as TestBundle;
  change(copy);
  return copy;
}

function noteOf(bundle: TestBundle, type: string): TestNote {
  const note = bundle.notes.find((n) => n.type === type);
  if (!note) throw new Error(`no ${type} note in the bundle`);
  return note;
}

describe("publish bundle schema", () => {
  it("accepts the golden bundle", async () => {
    expect(validate(await golden()), JSON.stringify(validate.errors)).toBe(true);
  });

  it("rejects a stray key at every level", async () => {
    const base = await golden();
    for (const change of [
      (b: TestBundle) => (b.extra = 1),
      (b: TestBundle) => (b.campaign.extra = 1),
      (b: TestBundle) => (noteOf(b, "campaign").extra = 1),
      (b: TestBundle) => (noteOf(b, "session").frontmatter["bts-player"] = "x"),
    ]) {
      expect(validate(mutate(base, change))).toBe(false);
    }
  });

  it("rejects a wrong format or version", async () => {
    const base = await golden();
    expect(validate(mutate(base, (b) => (b.version = 2)))).toBe(false);
    expect(validate(mutate(base, (b) => (b.format = "other")))).toBe(false);
  });

  it("rejects a bad id, slug or home", async () => {
    const base = await golden();
    expect(validate(mutate(base, (b) => (b.campaign.id = "Lantern Coast")))).toBe(false);
    expect(validate(mutate(base, (b) => (noteOf(b, "campaign").slug = "../x")))).toBe(false);
    expect(validate(mutate(base, (b) => (b.home = "Not A Slug")))).toBe(false);
    expect(validate(mutate(base, (b) => (b.home = null)))).toBe(true);
  });

  it("rejects a frontmatter key that does not belong to the note type", async () => {
    const base = await golden();
    expect(
      validate(
        mutate(base, (b) => {
          noteOf(b, "npc").frontmatter["bts-class"] = "Rogue";
        }),
      ),
    ).toBe(false);
  });

  it("rejects a frontmatter value that is not a short string or a number", async () => {
    const base = await golden();
    for (const value of [true, null, ["x"], { a: 1 }, "x".repeat(201)]) {
      expect(
        validate(
          mutate(base, (b) => {
            noteOf(b, "npc").frontmatter["bts-role"] = value;
          }),
        ),
      ).toBe(false);
    }
  });

  it("lists the same frontmatter keys per type as the allowlist", () => {
    interface Rule {
      if: { properties: { type: { const: string } } };
      then: {
        properties: { frontmatter: { propertyNames?: { enum: string[] }; maxProperties?: number } };
      };
    }
    const rules = (
      bundleSchema as unknown as { properties: { notes: { items: { allOf: Rule[] } } } }
    ).properties.notes.items.allOf;
    const fromSchema: Record<string, string[]> = {};
    for (const rule of rules) {
      const type = rule.if.properties.type.const;
      // Draft-07 forbids an empty enum, so a type with no allowed keys says maxProperties: 0.
      const fm = rule.then.properties.frontmatter;
      fromSchema[type] = fm.propertyNames ? [...fm.propertyNames.enum].sort() : [];
      if (!fm.propertyNames) expect(fm).toEqual({ maxProperties: 0 });
    }
    const fromCode = Object.fromEntries(
      Object.entries(FRONTMATTER_ALLOWLIST).map(([type, keys]) => [type, [...keys].sort()]),
    );
    expect(fromSchema).toEqual(fromCode);
  });
});

describe("campaign schema and bts-publish", () => {
  const base = "---\nbts-type: campaign\nbts-id: x\nbts-standard: 1\n";

  it("accepts bts-publish: true and false", () => {
    expect(validateNote("c.md", `${base}bts-publish: true\n---\n`).issues).toEqual([]);
    expect(validateNote("c.md", `${base}bts-publish: false\n---\n`).issues).toEqual([]);
  });

  it("rejects a bts-publish that is not a boolean", () => {
    for (const value of ['"true"', "yes", "1", "[true]"]) {
      const report = validateNote("c.md", `${base}bts-publish: ${value}\n---\n`);
      const issue = report.issues.find((i) => i.code === "schema-violation");
      if (value === "yes") {
        // YAML 1.1 reads yes as a boolean, so the lint accepts it; the exporter does not.
        expect(report.issues).toEqual([]);
      } else {
        expect(issue?.pointer, value).toBe("/bts-publish");
      }
    }
  });

  it("still rejects other unknown bts keys, including near misses", () => {
    for (const key of ["bts-publsh", "bts-published", "bts-public", "bts-export"]) {
      const report = validateNote("c.md", `${base}${key}: true\n---\n`);
      expect(
        report.issues.map((i) => i.code),
        key,
      ).toEqual(["unknown-bts-key"]);
    }
  });

  it("accepts the fixture campaign note", async () => {
    const text = await fs.readFile(
      path.join(root, "fixtures/vaults/publish/campaigns/lantern-coast/The Lantern Coast.md"),
      "utf8",
    );
    expect(validateNote("The Lantern Coast.md", text).issues).toEqual([]);
  });
});
