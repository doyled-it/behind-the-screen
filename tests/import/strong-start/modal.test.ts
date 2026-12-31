import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatImportReport } from "../../../src/core/import/strong-start/report";
import type {
  ApplyResult,
  ImportPlan,
  PlannedNote,
} from "../../../src/core/import/strong-start/types";
import { StrongStartImportModal } from "../../../src/ui/strong-start-import-modal";
import { MockApp, MockEl, openedModals } from "../../mocks/obsidian";

function note(over: Partial<PlannedNote> & { path: string }): PlannedNote {
  return {
    ssType: "npc",
    action: "import",
    added: [["bts-type", "npc"]],
    bodyAdded: "",
    warnings: [],
    before: "",
    after: "",
    ...over,
  };
}

const importPlan: ImportPlan = { ignored: 0, notes: [note({ path: "a/Ada.md" })] };
const emptyPlan: ImportPlan = {
  ignored: 0,
  notes: [note({ path: "a/Old.md", action: "skip", reason: "already-standard", added: [] })],
};

const ok = (over: Partial<ApplyResult> = {}): ApplyResult => ({
  written: ["a/Ada.md"],
  conflicts: [],
  rolledBack: [],
  ...over,
});

function buttons(modal: StrongStartImportModal): MockEl[] {
  const found: MockEl[] = [];
  const walk = (el: MockEl) => {
    if (el.tag === "button") found.push(el);
    el.children.forEach(walk);
  };
  walk(modal.contentEl as unknown as MockEl);
  return found;
}

const byText = (modal: StrongStartImportModal, text: string) =>
  buttons(modal).find((b) => b.textContent === text);

function open(plan: ImportPlan, onApply = vi.fn(() => Promise.resolve(ok()))) {
  const modal = new StrongStartImportModal(new MockApp({}) as never, plan, onApply);
  modal.open();
  return { modal, onApply };
}

describe("StrongStartImportModal", () => {
  beforeEach(() => {
    openedModals.length = 0;
  });

  it("shows the title and the report text", () => {
    const { modal } = open(importPlan);
    const root = modal.contentEl as unknown as MockEl;
    expect((modal.titleEl as unknown as MockEl).textContent).toBe("Import from Strong Start");
    expect(root.find("bts-import-report")?.textContent).toBe(formatImportReport(importPlan));
  });

  it("offers Apply only when something imports", () => {
    expect(byText(open(importPlan).modal, "Apply")).toBeDefined();
    const { modal } = open(emptyPlan);
    expect(byText(modal, "Apply")).toBeUndefined();
    expect(byText(modal, "Cancel")).toBeDefined();
  });

  it("gives Apply the call to action class and a check icon", () => {
    const apply = byText(open(importPlan).modal, "Apply");
    expect(apply?.hasClass("mod-cta")).toBe(true);
    expect(apply?.children.some((c) => c.icon === "check")).toBe(true);
  });

  it("applies once, shows the result, and ignores a second click", async () => {
    const { modal, onApply } = open(importPlan);
    const apply = byText(modal, "Apply");
    apply?.dispatch("click");
    apply?.dispatch("click");
    await vi.waitFor(() =>
      expect((modal.contentEl as unknown as MockEl).allText()).toContain("Imported 1 notes."),
    );
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(byText(modal, "Close")).toBeDefined();
  });

  it("disables both buttons while applying", async () => {
    let finish: (r: ApplyResult) => void = () => undefined;
    const pending = new Promise<ApplyResult>((resolve) => (finish = resolve));
    const { modal } = open(
      importPlan,
      vi.fn(() => pending),
    );
    byText(modal, "Apply")?.dispatch("click");
    expect(byText(modal, "Apply")?.disabled).toBe(true);
    expect(byText(modal, "Cancel")?.disabled).toBe(true);
    finish(ok());
    await vi.waitFor(() => expect(byText(modal, "Close")).toBeDefined());
  });

  it("reports conflicts and a failure with its rollback", async () => {
    const result = ok({
      written: [],
      conflicts: ["a/Bo.md"],
      failed: { path: "a/Cy.md", message: "disk full" },
      rolledBack: ["a/Ada.md"],
    });
    const { modal } = open(
      importPlan,
      vi.fn(() => Promise.resolve(result)),
    );
    byText(modal, "Apply")?.dispatch("click");
    await vi.waitFor(() => expect(byText(modal, "Close")).toBeDefined());
    const text = (modal.contentEl as unknown as MockEl).allText();
    expect(text).toContain("Imported 0 notes.");
    expect(text).toContain("1 changed since the plan and were skipped");
    expect(text).toContain("Failed on a/Cy.md: disk full. Restored 1 earlier note.");
  });

  it("does not call onApply on Cancel", () => {
    const { modal, onApply } = open(importPlan);
    byText(modal, "Cancel")?.dispatch("click");
    expect(onApply).not.toHaveBeenCalled();
    expect((modal as unknown as { opened: boolean }).opened).toBe(false);
  });

  it("does not call onApply when closed", () => {
    const { modal, onApply } = open(importPlan);
    modal.close();
    expect(onApply).not.toHaveBeenCalled();
  });
});
