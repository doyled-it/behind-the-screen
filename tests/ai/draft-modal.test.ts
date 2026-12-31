import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDraftModal } from "../../src/ui/ai/draft-modal";
import { DraftError, type Reply } from "../../src/core/ai/errors";
import { MockApp, openedModals, type Modal } from "../mocks/obsidian";
import { deferred, tick } from "./helpers";

const app = () => new MockApp({}) as never;

function open(over: Partial<Parameters<typeof openDraftModal>[1]> = {}) {
  const send = vi.fn((_s: AbortSignal) =>
    Promise.resolve<Reply>({ text: "A calm draft.", truncated: false }),
  );
  const handle = openDraftModal(app(), {
    label: "local model",
    preview: "POST http://localhost/v1/chat/completions\n\n{}",
    destination: "Your notes are sent to http://localhost:11434/v1 on this device.",
    model: "tiny",
    kind: "log",
    hasText: true,
    http: true,
    send,
    ...over,
  });
  const modal = openedModals.at(-1) as Modal;
  const el = modal.contentEl;
  return { handle, send, modal, el };
}

beforeEach(() => {
  openedModals.length = 0;
});

describe("draft modal", () => {
  it("sends nothing until Send is pressed", async () => {
    const { send, el } = open();
    expect(send).not.toHaveBeenCalled();
    expect(el.find("bts-ai-preview")?.textContent).toContain("POST http://localhost");
    el.find("bts-ai-send")?.click();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("lets the keyboard reach the preview so all of it can be read", () => {
    const { el } = open();
    const pre = el.find("bts-ai-preview");
    expect(pre?.getAttribute("tabindex")).toBe("0");
    expect(pre?.getAttribute("aria-label")).toBe("What will be sent");
  });

  it("does not call the provider after Cancel", async () => {
    const { handle, send, el } = open();
    el.find("bts-ai-cancel")?.click();
    expect(await handle.result).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("aborts and ignores a late reply when closed while waiting", async () => {
    const d = deferred<Reply>();
    let signal!: AbortSignal;
    const { handle, modal, el } = open({
      send: (s) => {
        signal = s;
        return d.promise;
      },
    });
    el.find("bts-ai-send")?.click();
    expect(el.find("bts-ai-cancel")).toBeDefined();
    modal.close();
    expect(signal.aborted).toBe(true);
    d.resolve({ text: "late", truncated: false });
    await tick();
    expect(await handle.result).toBeNull();
    expect(el.find("bts-ai-draft")).toBeUndefined();
  });

  it("does not mention billing for a program", () => {
    const { el } = open({ http: false, send: () => new Promise(() => undefined) });
    el.find("bts-ai-send")?.click();
    expect(el.allText()).not.toContain("billed");
  });

  it("says a sent request may still be billed", () => {
    const { el } = open({ send: () => new Promise(() => undefined) });
    el.find("bts-ai-send")?.click();
    expect(el.allText()).toContain("A request already sent may still be billed.");
  });

  it("returns null on Discard and the cleaned text for Replace", async () => {
    const a = open();
    a.el.find("bts-ai-send")?.click();
    await tick();
    a.el.find("bts-ai-discard")?.click();
    expect(await a.handle.result).toBeNull();

    const b = open();
    b.el.find("bts-ai-send")?.click();
    await tick();
    b.el.find("bts-ai-replace")?.click();
    expect(await b.handle.result).toEqual({ use: "replace", text: "A calm draft." });
  });

  it("returns the add choice for Add below my text", async () => {
    const b = open();
    b.el.find("bts-ai-send")?.click();
    await tick();
    b.el.find("bts-ai-add")?.click();
    expect(await b.handle.result).toEqual({ use: "add", text: "A calm draft." });
  });

  it("offers only Use draft when the field is empty", async () => {
    const b = open({ hasText: false });
    b.el.find("bts-ai-send")?.click();
    await tick();
    expect(b.el.find("bts-ai-replace")).toBeUndefined();
    expect(b.el.find("bts-ai-add")).toBeUndefined();
    b.el.find("bts-ai-use")?.click();
    expect(await b.handle.result).toEqual({ use: "replace", text: "A calm draft." });
  });

  it("shows the cleaned draft and says what was removed", async () => {
    const b = open({
      send: () => Promise.resolve({ text: "Hello `code` <b>x</b>", truncated: true }),
    });
    b.el.find("bts-ai-send")?.click();
    await tick();
    const shown = b.el.find("bts-ai-draft")?.value ?? "";
    expect(shown).not.toContain("`");
    expect(shown).not.toContain("<");
    expect(b.el.allText()).toContain("Removed:");
    expect(b.el.allText()).toContain("The reply was cut off at the length limit.");
  });

  it("warns that a recap is player-visible", async () => {
    const b = open({ kind: "recap" });
    b.el.find("bts-ai-send")?.click();
    await tick();
    expect(b.el.allText()).toContain("Players can read a recap. Check it for secrets.");
    const c = open({ kind: "log" });
    c.el.find("bts-ai-send")?.click();
    await tick();
    expect(c.el.allText()).not.toContain("Players can read");
  });

  it("shows a plain message with Close when sending fails", async () => {
    const b = open({ send: () => Promise.reject(new DraftError("The server answered 500: down")) });
    b.el.find("bts-ai-send")?.click();
    await tick();
    expect(b.el.allText()).toContain("The server answered 500: down");
    expect(b.el.find("bts-ai-replace")).toBeUndefined();
    b.el.find("bts-ai-close")?.click();
    expect(await b.handle.result).toBeNull();
  });

  it("treats an empty cleaned draft as an error", async () => {
    const b = open({ send: () => Promise.resolve({ text: "```\n```", truncated: false }) });
    b.el.find("bts-ai-send")?.click();
    await tick();
    expect(b.el.find("bts-ai-replace")).toBeUndefined();
    expect(b.el.find("bts-ai-close")).toBeDefined();
  });

  it("does not leak an unknown error's text", async () => {
    const b = open({ send: () => Promise.reject(new Error("secret internals")) });
    b.el.find("bts-ai-send")?.click();
    await tick();
    expect(b.el.allText()).not.toContain("secret internals");
    expect(b.el.find("bts-ai-close")).toBeDefined();
  });

  it("can be cancelled from outside", async () => {
    const { handle } = open();
    handle.cancel();
    expect(await handle.result).toBeNull();
  });

  it("shows the destination and the model, and no emoji icons", () => {
    const { el } = open();
    expect(el.allText()).toContain("on this device");
    expect(el.allText()).toContain("tiny");
    expect(el.findAll("bts-ai-icon").every((i) => i.icon !== null)).toBe(true);
  });
});

describe("round 1 security fixes in the modal", () => {
  it.each(["npc-update", "thread-update"] as const)(
    "I3: warns that a %s is player-visible",
    async (kind) => {
      const b = open({ kind });
      b.el.find("bts-ai-send")?.click();
      await tick();
      expect(b.el.allText()).toContain(
        "This line goes in the open part of the note, where players may read it. Check it for secrets.",
      );
    },
  );
  it("I3: keeps the recap warning and gives other kinds none", async () => {
    const b = open({ kind: "recap" });
    b.el.find("bts-ai-send")?.click();
    await tick();
    expect(b.el.allText()).toContain("Players can read a recap. Check it for secrets.");
    const c = open({ kind: "scene-ideas" });
    c.el.find("bts-ai-send")?.click();
    await tick();
    expect(c.el.allText()).not.toContain("players may read it");
  });
  it("I4: says what a program adds, and keeps the HTTP hint", () => {
    const prog = open({ http: false });
    expect(prog.el.allText()).toContain(
      "This is everything the plugin hands to the program. Nothing leaves until you press Send.",
    );
    const http = open({ http: true });
    expect(http.el.allText()).toContain(
      "This is everything that will be sent. Nothing leaves until you press Send.",
    );
  });
});
