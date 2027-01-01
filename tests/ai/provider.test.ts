import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiProvider } from "../../src/ui/ai/provider";
import { saveAiSettings } from "../../src/ui/ai/device-store";
import { defaultAiSettings } from "../../src/core/ai/config";
import { withConsent } from "../../src/core/ai/consent";
import { writeKey } from "../../src/core/ai/keys";
import type { Transport } from "../../src/core/ai/call";
import {
  MockApp,
  Platform,
  apiVersion,
  notices,
  openedModals,
  type MockEl,
  type Modal,
} from "../mocks/obsidian";
import { readySettings, request, tick } from "./helpers";

let app: MockApp;
let transport: ReturnType<typeof vi.fn<Transport>>;

const REPLY = JSON.stringify({
  choices: [{ message: { content: "A tidy draft." }, finish_reason: "stop" }],
});
const timers = { set: () => 0, clear: () => undefined };

function make() {
  return new AiProvider(app as never, { transport, timers, runner: () => null });
}
function modalEl(): MockEl {
  return (openedModals.at(-1) as Modal).contentEl;
}

beforeEach(() => {
  app = new MockApp({});
  openedModals.length = 0;
  notices.length = 0;
  apiVersion.supported = true;
  Platform.isDesktopApp = true;
  transport = vi.fn<Transport>(() => Promise.resolve({ status: 200, text: REPLY }));
});

describe("AiProvider", () => {
  it("is unavailable with no provider set, and with consent missing", () => {
    expect(make().isAvailable()).toBe(false);
    const s = readySettings("local");
    saveAiSettings(app as never, {
      ...s,
      providers: { ...s.providers, local: { ...s.providers.local, consent: null } },
    });
    expect(make().isAvailable()).toBe(false);
  });

  it("is available for a consented local model, labelled by provider", () => {
    saveAiSettings(app as never, readySettings("local"));
    const p = make();
    expect(p.isAvailable()).toBe(true);
    expect(p.id).toBe("local model");
    expect(p.reportsOwnOutcome).toBe(true);
  });

  it("needs a saved key for Anthropic, and only for the saved address", () => {
    saveAiSettings(app as never, readySettings("anthropic"));
    expect(make().isAvailable()).toBe(false);
    writeKey(app.secretStorage, "anthropic", "https://api.anthropic.com", "sk-test-abc");
    expect(make().isAvailable()).toBe(true);
    writeKey(app.secretStorage, "anthropic", "https://other.example", "sk-test-abc");
    expect(make().isAvailable()).toBe(false);
  });

  it("is unavailable below Obsidian 1.11.4", () => {
    saveAiSettings(app as never, readySettings("local"));
    apiVersion.supported = false;
    expect(make().isAvailable()).toBe(false);
  });

  it("is unavailable for a CLI provider on mobile", () => {
    saveAiSettings(app as never, readySettings("pi"));
    Platform.isDesktopApp = false;
    expect(make().isAvailable()).toBe(false);
  });

  it("sends only after Send, with the key in the header, and returns the text", async () => {
    saveAiSettings(app as never, readySettings("anthropic"));
    writeKey(app.secretStorage, "anthropic", "https://api.anthropic.com", "sk-test-abc");
    transport.mockResolvedValue({
      status: 200,
      text: JSON.stringify({
        content: [{ type: "text", text: "A tidy draft." }],
        stop_reason: "end_turn",
      }),
    });
    const p = make();
    const done = p.draft(request());
    await tick();
    expect(transport).not.toHaveBeenCalled();
    expect(modalEl().allText()).not.toContain("sk-test-abc");
    expect(modalEl().allText()).toContain("your saved key, not shown");
    modalEl().find("bts-ai-send")?.click();
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[0].headers.Authorization).toBe("Bearer sk-test-abc");
    modalEl().find("bts-ai-replace")?.click();
    expect(await done).toBe("A tidy draft.");
  });

  it("reads the key at send time, not before", async () => {
    saveAiSettings(app as never, readySettings("anthropic"));
    writeKey(app.secretStorage, "anthropic", "https://api.anthropic.com", "sk-test-old");
    transport.mockResolvedValue({
      status: 200,
      text: JSON.stringify({ content: [{ type: "text", text: "x" }], stop_reason: "end_turn" }),
    });
    const done = make().draft(request());
    await tick();
    writeKey(app.secretStorage, "anthropic", "https://api.anthropic.com", "sk-test-new");
    modalEl().find("bts-ai-send")?.click();
    await tick();
    expect(transport.mock.calls[0]?.[0].headers.Authorization).toBe("Bearer sk-test-new");
    modalEl().find("bts-ai-discard")?.click();
    await done;
  });

  it("joins an add choice by shape", async () => {
    saveAiSettings(app as never, readySettings("local"));
    const cases: [Parameters<typeof request>[0], string][] = [
      [{ kind: "log", input: "mine" }, "mine\n\nA tidy draft."],
      [{ kind: "next-seeds", input: "mine" }, "mine\nA tidy draft."],
      [{ kind: "npc-update", input: "mine" }, "mine A tidy draft."],
    ];
    for (const [over, expected] of cases) {
      const done = make().draft(request(over));
      await tick();
      modalEl().find("bts-ai-send")?.click();
      await tick();
      modalEl().find("bts-ai-add")?.click();
      expect(await done).toBe(expected);
    }
  });

  it("returns null on Discard and on Cancel, without sending on Cancel", async () => {
    saveAiSettings(app as never, readySettings("local"));
    const done = make().draft(request());
    await tick();
    modalEl().find("bts-ai-cancel")?.click();
    expect(await done).toBeNull();
    expect(transport).not.toHaveBeenCalled();
  });

  it("shows a notice and returns null when preparing fails", async () => {
    const s = readySettings("local");
    saveAiSettings(app as never, {
      ...s,
      providers: { ...s.providers, local: { ...s.providers.local, consent: null } },
    });
    expect(await make().draft(request())).toBeNull();
    expect(notices.at(-1)).toContain("consent");
    expect(openedModals).toHaveLength(0);
  });

  it("cancels open modals on unload", async () => {
    saveAiSettings(app as never, readySettings("local"));
    const p = make();
    const done = p.draft(request());
    await tick();
    p.cancelAll();
    expect(await done).toBeNull();
  });

  it("says when a program cannot be found", async () => {
    const s = withConsent({ ...defaultAiSettings(), provider: "pi" }, "pi", true);
    saveAiSettings(app as never, s);
    const p = new AiProvider(app as never, {
      transport,
      timers,
      runner: () => ({ resolve: () => null, run: () => Promise.reject(new Error("no")) }),
    });
    expect(await p.draft(request())).toBeNull();
    expect(notices.at(-1)).toContain("Could not find");
    expect(openedModals).toHaveLength(0);
  });

  it("previews a program call from the resolved path", async () => {
    saveAiSettings(
      app as never,
      withConsent({ ...defaultAiSettings(), provider: "pi" }, "pi", true),
    );
    const p = new AiProvider(app as never, {
      transport,
      timers,
      runner: () => ({
        resolve: () => "/opt/tools/pi",
        run: () => Promise.reject(new Error("no")),
      }),
    });
    const done = p.draft(request());
    await tick();
    expect(modalEl().find("bts-ai-preview")?.textContent.startsWith("/opt/tools/pi")).toBe(true);
    modalEl().find("bts-ai-cancel")?.click();
    await done;
  });
});
