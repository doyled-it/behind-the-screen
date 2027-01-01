import { describe, expect, it } from "vitest";
import type { Campaign } from "../../src/core/campaigns";
import { applyIntakePlan, type CreatableVault } from "../../src/core/intake/apply";
import type { IntakeEntry, IntakePlan } from "../../src/core/intake/plan";

const campaign: Campaign = { id: "c", name: "C", path: "c/C.md", folder: "c" };

class Vault implements CreatableVault {
  files: Map<string, string>;
  failWrite = new Set<string>();
  failCreate = new Set<string>();
  failRemove = new Set<string>();
  constructor(files: Record<string, string> = {}) {
    this.files = new Map(Object.entries(files));
  }
  listFiles = () => Promise.resolve([...this.files.keys()]);
  read(path: string) {
    const t = this.files.get(path);
    return t === undefined
      ? Promise.reject(new Error(`No such file: ${path}`))
      : Promise.resolve(t);
  }
  write(path: string, text: string) {
    if (this.failWrite.has(path)) return Promise.reject(new Error(`write failed: ${path}`));
    if (!this.files.has(path)) return Promise.reject(new Error(`No such file: ${path}`));
    this.files.set(path, text);
    return Promise.resolve();
  }
  create(path: string, text: string) {
    if (this.failCreate.has(path)) return Promise.reject(new Error(`create failed: ${path}`));
    if (this.files.has(path)) return Promise.reject(new Error(`exists: ${path}`));
    this.files.set(path, text);
    return Promise.resolve();
  }
  remove(path: string) {
    if (this.failRemove.has(path)) return Promise.reject(new Error(`remove failed: ${path}`));
    this.files.delete(path);
    return Promise.resolve();
  }
}

const entry = (
  e: Partial<IntakeEntry> & Pick<IntakeEntry, "id" | "path" | "action">,
): IntakeEntry => ({
  name: e.id,
  before: "",
  after: `new ${e.id}`,
  diff: [],
  ...e,
});
const plan = (...entries: IntakeEntry[]): IntakePlan => ({ campaign, entries });
const none = { replace: new Set<string>() };

describe("applyIntakePlan", () => {
  it("creates notes that are still absent and acks their ids", async () => {
    const v = new Vault();
    const r = await applyIntakePlan(
      v,
      plan(entry({ id: "a", path: "c/pcs/A.md", action: "create" })),
      none,
    );
    expect(v.files.get("c/pcs/A.md")).toBe("new a");
    expect(r).toMatchObject({
      written: ["c/pcs/A.md"],
      ackIds: ["a"],
      conflicts: [],
      skipped: [],
      rolledBack: [],
    });
    expect(r.failed).toBeUndefined();
  });

  it("treats a create whose path now exists as a conflict and does not ack it", async () => {
    const v = new Vault({ "c/pcs/A.md": "someone's note" });
    const r = await applyIntakePlan(
      v,
      plan(entry({ id: "a", path: "c/pcs/A.md", action: "create" })),
      none,
    );
    expect(v.files.get("c/pcs/A.md")).toBe("someone's note");
    expect(r).toMatchObject({ written: [], ackIds: [], conflicts: ["c/pcs/A.md"] });
  });

  it("acks unchanged entries without a write", async () => {
    const v = new Vault({ "c/pcs/A.md": "x" });
    const r = await applyIntakePlan(
      v,
      plan(entry({ id: "a", path: "c/pcs/A.md", action: "unchanged" })),
      none,
    );
    expect(r).toMatchObject({ written: [], ackIds: ["a"] });
  });

  it("leaves an unchosen conflict alone and does not ack it", async () => {
    const v = new Vault({ "c/pcs/A.md": "old" });
    const r = await applyIntakePlan(
      v,
      plan(entry({ id: "a", path: "c/pcs/A.md", action: "conflict", before: "old" })),
      none,
    );
    expect(v.files.get("c/pcs/A.md")).toBe("old");
    expect(r).toMatchObject({ written: [], ackIds: [], skipped: ["c/pcs/A.md"], conflicts: [] });
  });

  it("replaces a chosen conflict only when the note still equals the plan's before", async () => {
    const e = entry({ id: "a", path: "c/pcs/A.md", action: "conflict", before: "old" });
    const choose = { replace: new Set(["c/pcs/A.md"]) };
    const v = new Vault({ "c/pcs/A.md": "old" });
    const r = await applyIntakePlan(v, plan(e), choose);
    expect(v.files.get("c/pcs/A.md")).toBe("new a");
    expect(r).toMatchObject({ written: ["c/pcs/A.md"], ackIds: ["a"] });

    const edited = new Vault({ "c/pcs/A.md": "old, then edited" });
    const r2 = await applyIntakePlan(edited, plan(e), choose);
    expect(edited.files.get("c/pcs/A.md")).toBe("old, then edited");
    expect(r2).toMatchObject({ written: [], ackIds: [], conflicts: ["c/pcs/A.md"] });
  });

  it("treats a chosen conflict whose note vanished as a conflict", async () => {
    const e = entry({ id: "a", path: "c/pcs/A.md", action: "conflict", before: "old" });
    const r = await applyIntakePlan(new Vault(), plan(e), { replace: new Set(["c/pcs/A.md"]) });
    expect(r).toMatchObject({ written: [], ackIds: [], conflicts: ["c/pcs/A.md"] });
  });

  it("never acks a rejected record", async () => {
    const r = await applyIntakePlan(
      new Vault(),
      plan(entry({ id: "bad", path: "", action: "rejected", reason: "bad-signature", after: "" })),
      none,
    );
    expect(r).toMatchObject({ written: [], ackIds: [], conflicts: [], skipped: [] });
  });

  it("restores earlier writes when one fails: removes created notes and restores replaced ones", async () => {
    const v = new Vault({ "c/pcs/R.md": "old R" });
    v.failCreate.add("c/pcs/C.md");
    const r = await applyIntakePlan(
      v,
      plan(
        entry({ id: "n", path: "c/pcs/N.md", action: "create" }),
        entry({ id: "r", path: "c/pcs/R.md", action: "conflict", before: "old R" }),
        entry({ id: "c", path: "c/pcs/C.md", action: "create" }),
      ),
      { replace: new Set(["c/pcs/R.md"]) },
    );
    expect(v.files.has("c/pcs/N.md")).toBe(false);
    expect(v.files.get("c/pcs/R.md")).toBe("old R");
    expect(r.failed).toMatchObject({ path: "c/pcs/C.md" });
    expect(r.rolledBack.sort()).toEqual(["c/pcs/N.md", "c/pcs/R.md"]);
    expect(r.ackIds).toEqual([]);
    expect(r.written).toEqual([]);
  });

  it("a failed replace write also rolls back", async () => {
    const v = new Vault({ "c/pcs/R.md": "old R" });
    v.failWrite.add("c/pcs/R.md");
    const r = await applyIntakePlan(
      v,
      plan(
        entry({ id: "n", path: "c/pcs/N.md", action: "create" }),
        entry({ id: "r", path: "c/pcs/R.md", action: "conflict", before: "old R" }),
      ),
      { replace: new Set(["c/pcs/R.md"]) },
    );
    expect(v.files.has("c/pcs/N.md")).toBe(false);
    expect(r.failed?.path).toBe("c/pcs/R.md");
    expect(r.ackIds).toEqual([]);
  });

  it("does not ack unchanged entries when the run fails and rolls back", async () => {
    const v = new Vault({ "c/pcs/U.md": "x" });
    v.failCreate.add("c/pcs/C.md");
    const r = await applyIntakePlan(
      v,
      plan(
        entry({ id: "u", path: "c/pcs/U.md", action: "unchanged" }),
        entry({ id: "c", path: "c/pcs/C.md", action: "create" }),
      ),
      none,
    );
    expect(r.failed).toBeDefined();
    expect(r.ackIds).toEqual([]);
  });

  it("leaves a failed rollback out of rolledBack", async () => {
    const v = new Vault();
    v.failCreate.add("c/pcs/C.md");
    v.failRemove.add("c/pcs/N.md");
    const r = await applyIntakePlan(
      v,
      plan(
        entry({ id: "n", path: "c/pcs/N.md", action: "create" }),
        entry({ id: "c", path: "c/pcs/C.md", action: "create" }),
      ),
      none,
    );
    expect(r.rolledBack).toEqual([]);
    expect(r.failed?.path).toBe("c/pcs/C.md");
  });
});
