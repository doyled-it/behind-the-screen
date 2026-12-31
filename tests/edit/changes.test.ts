import { describe, expect, it } from "vitest";
import {
  applyChangeSet,
  findStale,
  lineDiff,
  summarise,
  undoJournal,
  type ChangeSet,
} from "../../src/core/edit/changes";
import { InMemoryWritableVault } from "../helpers/in-memory-writable-vault";

const START = { "a.md": "one\ntwo\n", "b.md": "keep\n" };

function set(): ChangeSet {
  return {
    label: "Test run",
    notes: [],
    changes: [
      { path: "a.md", kind: "modify", before: "one\ntwo\n", after: "one\n2\n" },
      { path: "c.md", kind: "create", after: "new\n" },
    ],
  };
}

describe("lineDiff", () => {
  it("marks adds", () => {
    expect(lineDiff("a\n", "a\nb\n")).toEqual([
      { op: "same", text: "a" },
      { op: "add", text: "b" },
    ]);
  });
  it("marks deletes", () => {
    expect(lineDiff("a\nb\n", "a\n")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
    ]);
  });
  it("marks a replace as del then add", () => {
    expect(lineDiff("a\nb\nc\n", "a\nX\nc\n")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
      { op: "add", text: "X" },
      { op: "same", text: "c" },
    ]);
  });
  it("is all same when identical", () => {
    expect(lineDiff("a\nb", "a\nb").every((l) => l.op === "same")).toBe(true);
  });
  it("is all adds for a create", () => {
    expect(lineDiff("", "x\ny\n")).toEqual([
      { op: "add", text: "x" },
      { op: "add", text: "y" },
    ]);
  });
});

describe("summarise", () => {
  it("counts creates and modifies", () => {
    expect(summarise(set())).toEqual({ created: 1, modified: 1 });
  });
});

describe("applyChangeSet", () => {
  it("writes creates and modifies and returns a journal", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set(), () => new Date("2026-12-25T10:00:00Z"));
    expect(res.ok).toBe(true);
    expect(vault.snapshot()).toEqual({ "a.md": "one\n2\n", "b.md": "keep\n", "c.md": "new\n" });
    if (res.ok) {
      expect(res.journal.at).toBe("2026-12-25T10:00:00.000Z");
      expect(res.journal.label).toBe("Test run");
      expect(res.journal.files.map((f) => f.path)).toEqual(["a.md", "c.md"]);
    }
  });

  it("writes nothing when one file is stale, and lists it", async () => {
    const vault = new InMemoryWritableVault({ ...START, "a.md": "one\nchanged\n" });
    const before = vault.snapshot();
    const res = await applyChangeSet(vault, set());
    expect(res).toEqual({ ok: false, stale: ["a.md"] });
    expect(vault.snapshot()).toEqual(before);
  });

  it("treats a create onto an existing path as stale", async () => {
    const vault = new InMemoryWritableVault({ ...START, "c.md": "already here" });
    expect(await findStale(vault, set())).toEqual(["c.md"]);
    const res = await applyChangeSet(vault, set());
    expect(res.ok).toBe(false);
    expect(vault.snapshot()["a.md"]).toBe("one\ntwo\n");
  });

  it("treats a modify of a missing file as stale", async () => {
    const vault = new InMemoryWritableVault({ "b.md": "keep\n" });
    expect(await findStale(vault, set())).toContain("a.md");
  });
});

describe("undoJournal", () => {
  it("restores a modified file and removes a created one", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set());
    if (!res.ok) throw new Error("apply failed");
    const undone = await undoJournal(vault, res.journal);
    expect(undone).toEqual({ restored: ["a.md", "c.md"], skipped: [] });
    expect(vault.snapshot()).toEqual(START);
  });

  it("skips a file edited after apply and reports it", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set());
    if (!res.ok) throw new Error("apply failed");
    await vault.modify("a.md", "one\n2\n", "one\n2\nmy own edit\n");
    const undone = await undoJournal(vault, res.journal);
    expect(undone).toEqual({ restored: ["c.md"], skipped: ["a.md"] });
    expect(vault.snapshot()["a.md"]).toBe("one\n2\nmy own edit\n");
    expect("c.md" in vault.snapshot()).toBe(false);
  });

  it("skips a created file that is already gone", async () => {
    const vault = new InMemoryWritableVault(START);
    const res = await applyChangeSet(vault, set());
    if (!res.ok) throw new Error("apply failed");
    await vault.remove("c.md");
    const undone = await undoJournal(vault, res.journal);
    expect(undone.skipped).toEqual(["c.md"]);
  });
});

class FailingVault extends InMemoryWritableVault {
  writes = 0;
  constructor(
    files: Record<string, string>,
    private readonly failOn: number,
    private readonly failRollback = false,
  ) {
    super(files);
  }
  private tick(): void {
    this.writes++;
    if (this.writes === this.failOn) throw new Error("disk went away");
  }
  override create(path: string, text: string): Promise<void> {
    this.tick();
    return super.create(path, text);
  }
  override modify(path: string, expectedBefore: string, after: string): Promise<void> {
    if (this.failRollback && this.writes >= this.failOn) {
      return Promise.reject(new Error("rollback refused"));
    }
    this.tick();
    return super.modify(path, expectedBefore, after);
  }
}

describe("applyChangeSet partial failure", () => {
  it("rolls back files already written and reports the failing path as stale", async () => {
    const vault = new FailingVault(START, 2);
    const res = await applyChangeSet(vault, set());
    expect(res).toEqual({
      ok: false,
      stale: [],
      failed: { path: "c.md", message: "disk went away" },
    });
    expect(vault.snapshot()).toEqual(START);
  });

  it("keeps rolling back past a file it cannot restore and names every failure", async () => {
    // a.md, b.md modified, c.md created, then d.md fails. b.md is edited before the rollback.
    const files = { "a.md": "a0", "b.md": "b0" };
    const set3: ChangeSet = {
      label: "x",
      notes: [],
      changes: [
        { path: "a.md", kind: "modify", before: "a0", after: "a1" },
        { path: "b.md", kind: "modify", before: "b0", after: "b1" },
        { path: "c.md", kind: "create", after: "c1" },
        { path: "d.md", kind: "create", after: "d1" },
      ],
    };
    class V extends InMemoryWritableVault {
      override async create(path: string, text: string): Promise<void> {
        if (path === "d.md") {
          await super.modify("b.md", "b1", "b edited meanwhile");
          throw new Error("disk went away");
        }
        return super.create(path, text);
      }
    }
    const vault = new V(files);
    await expect(applyChangeSet(vault, set3)).rejects.toThrow(/b\.md/);
    // a.md and c.md were still restored; b.md keeps the user's text.
    expect(vault.snapshot()["a.md"]).toBe("a0");
    expect("c.md" in vault.snapshot()).toBe(false);
    expect(vault.snapshot()["b.md"]).toBe("b edited meanwhile");
  });

  it("does not delete a created file the user edited before the rollback", async () => {
    const set2: ChangeSet = {
      label: "x",
      notes: [],
      changes: [
        { path: "c.md", kind: "create", after: "c1" },
        { path: "d.md", kind: "create", after: "d1" },
      ],
    };
    class V extends InMemoryWritableVault {
      override async create(path: string, text: string): Promise<void> {
        if (path === "d.md") {
          await super.modify("c.md", "c1", "my edit");
          throw new Error("disk went away");
        }
        return super.create(path, text);
      }
    }
    const vault = new V({});
    await expect(applyChangeSet(vault, set2)).rejects.toThrow(/c\.md/);
    expect(vault.snapshot()["c.md"]).toBe("my edit");
  });

  it("throws an error naming the file when the rollback itself fails", async () => {
    const vault = new FailingVault(START, 2, true);
    await expect(applyChangeSet(vault, set())).rejects.toThrow(/a\.md/);
  });
});

describe("InMemoryWritableVault", () => {
  it("rejects create on an existing path and modify on a mismatch", async () => {
    const vault = new InMemoryWritableVault(START);
    await expect(vault.create("a.md", "x")).rejects.toThrow();
    await expect(vault.modify("a.md", "nope", "x")).rejects.toThrow();
  });
});
