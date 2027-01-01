import { beforeEach, describe, expect, it } from "vitest";
import BehindTheScreenPlugin from "../../src/main";
import type { Http } from "../../src/core/intake/client";
import { formatConnection } from "../../src/core/intake/connection";
import { buildPcNote } from "../../src/core/intake/pc-note";
import { parsePayload } from "../../src/core/intake/payload";
import { MockApp, MockEl, notices, openedModals, type Modal } from "../mocks/obsidian";
import { conn, TOKEN, vector } from "./helpers";

const CAMPAIGN_PATH = "campaigns/dungeon/The Dungeon Games.md";
const WREN = "campaigns/dungeon/pcs/Wren Ash.md";

function app(
  extra: ConstructorParameters<typeof MockApp>[0] = {},
  id = "the-dungeon-games",
): MockApp {
  const mockApp = new MockApp({
    [CAMPAIGN_PATH]: {
      text: "---\nbts-type: campaign\n---\n",
      frontmatter: { "bts-type": "campaign", "bts-id": id },
    },
    ...extra,
  });
  // An older Obsidian without SecretStorage. Tests that need it set their own.
  Object.assign(mockApp, { secretStorage: undefined });
  return mockApp;
}

interface Fake {
  http: Http;
  calls: { url: string; body: string }[];
}

function fakeHttp(): Fake {
  const calls: Fake["calls"] = [];
  const http: Http = {
    post(url, _headers, body) {
      calls.push({ url, body });
      if (url.endsWith("/pull")) {
        return Promise.resolve({
          status: 200,
          text: JSON.stringify({ ok: true, records: [vector.record] }),
        });
      }
      const ids = (JSON.parse(body) as { ids: string[] }).ids;
      return Promise.resolve({
        status: 200,
        text: JSON.stringify({ ok: true, deleted: ids.length }),
      });
    },
  };
  return { http, calls };
}

async function load(mockApp: MockApp, stored: unknown = null) {
  const plugin = new BehindTheScreenPlugin(mockApp as never, {} as never);
  await plugin.saveData(stored);
  await plugin.onload();
  const commands = (plugin as unknown as { commands: { id: string; name: string }[] }).commands;
  return { plugin, commands };
}

const connected = {
  intakeSite: conn.site,
  intakeCampaign: conn.campaign,
  intakeKey: conn.key,
  intakeToken: TOKEN,
};

const flush = () => new Promise((r) => setTimeout(r, 0));
const lastModal = (): Modal => {
  const m = openedModals[openedModals.length - 1];
  if (!m) throw new Error("no modal open");
  return m;
};
const click = (el: MockEl | undefined) => {
  if (!el) throw new Error("missing element");
  el.dispatch("click");
};

const parsed = parsePayload(vector.record.payload);
if (!parsed.ok) throw new Error("fixture");
const wrenNote = buildPcNote(parsed.value, "[[The Dungeon Games]]");

beforeEach(() => {
  notices.length = 0;
  openedModals.length = 0;
});

describe("intake commands", () => {
  it("registers set-up-intake and pull-intake and keeps the older command ids", async () => {
    const { commands } = await load(app());
    expect(commands.find((c) => c.id === "set-up-intake")?.name).toBe("Set up intake connection");
    expect(commands.find((c) => c.id === "pull-intake")?.name).toBe(
      "Pull new characters from the intake site",
    );
    expect(commands.map((c) => c.id)).toEqual(
      expect.arrayContaining(["select-campaign", "import-strong-start"]),
    );
  });
});

describe("pull-intake guards", () => {
  it("stops with a notice and no request when there is no connection", async () => {
    const { plugin } = await load(app());
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    expect(notices.join("\n")).toMatch(/Set up the intake connection/);
    expect(f.calls).toHaveLength(0);
    expect(openedModals).toHaveLength(0);
  });

  it("stops when there is no active campaign", async () => {
    const two = app({
      "campaigns/b/B.md": { frontmatter: { "bts-type": "campaign", "bts-id": "b" } },
    });
    const { plugin } = await load(two, connected);
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    expect(notices.join("\n")).toMatch(/active campaign/i);
    expect(f.calls).toHaveLength(0);
  });

  it("stops when the active campaign is not the connection's campaign", async () => {
    const { plugin } = await load(app({}, "some-other-campaign"), connected);
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    expect(notices.join("\n")).toMatch(/does not match/);
    expect(f.calls).toHaveLength(0);
  });

  it("stops when the token is missing", async () => {
    const { plugin } = await load(app(), { ...connected, intakeToken: "" });
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    expect(notices.join("\n")).toMatch(/Set up the intake connection/);
    expect(f.calls).toHaveLength(0);
  });
});

describe("pull-intake", () => {
  it("writes the note on Apply, acknowledges the written id and shows the result", async () => {
    const mockApp = app();
    const { plugin } = await load(mockApp, connected);
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    const modal = lastModal();
    expect(modal.contentEl.allText()).toContain("Wren Ash");
    expect(mockApp.files[WREN]).toBeUndefined();
    click(modal.contentEl.find("bts-intake-apply"));
    await flush();
    expect(mockApp.files[WREN]?.text).toBe(wrenNote);
    expect(mockApp.folders.has("campaigns/dungeon/pcs")).toBe(true);
    const ack = f.calls.find((c) => c.url.endsWith("/ack"));
    expect(JSON.parse(ack?.body ?? "{}")).toEqual({
      campaign: "the-dungeon-games",
      ids: [vector.record.id],
    });
    expect(modal.contentEl.find("bts-intake-result")?.allText()).toMatch(/Wrote 1/);
  });

  it("writes nothing and does not acknowledge on Cancel", async () => {
    const mockApp = app();
    const { plugin } = await load(mockApp, connected);
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    click(lastModal().contentEl.find("bts-intake-cancel"));
    await flush();
    expect(mockApp.files[WREN]).toBeUndefined();
    expect(f.calls.map((c) => c.url.split("/").pop())).toEqual(["pull"]);
  });

  it("says so and opens no modal when nothing is waiting", async () => {
    const { plugin } = await load(app(), connected);
    plugin.intakeHttp = {
      post: () => Promise.resolve({ status: 200, text: JSON.stringify({ ok: true, records: [] }) }),
    };
    await plugin.pullIntake();
    expect(openedModals).toHaveLength(0);
    expect(notices.join("\n")).toMatch(/No new characters/);
  });

  it("shows a failed pull as a notice", async () => {
    const { plugin } = await load(app(), connected);
    plugin.intakeHttp = { post: () => Promise.resolve({ status: 401, text: "{}" }) };
    await plugin.pullIntake();
    expect(notices.join("\n")).toContain("The site did not accept the token");
    expect(openedModals).toHaveLength(0);
  });

  it("replaces a conflicting note only after its box is ticked", async () => {
    const edited = wrenNote.replace("Bread for all", "Cake");
    for (const tick of [false, true]) {
      openedModals.length = 0;
      const mockApp = app({ [WREN]: { text: edited } });
      const { plugin } = await load(mockApp, connected);
      const f = fakeHttp();
      plugin.intakeHttp = f.http;
      await plugin.pullIntake();
      const modal = lastModal();
      const boxes = modal.contentEl.findAll("bts-intake-replace");
      expect(boxes).toHaveLength(1);
      expect(boxes[0]?.checked).toBe(false);
      if (tick && boxes[0]) boxes[0].checked = true;
      click(modal.contentEl.find("bts-intake-apply"));
      await flush();
      expect(mockApp.files[WREN]?.text).toBe(tick ? wrenNote : edited);
      expect(f.calls.some((c) => c.url.endsWith("/ack"))).toBe(tick);
    }
  });

  it("acknowledges an identical note without writing", async () => {
    const mockApp = app({ [WREN]: { text: wrenNote } });
    const { plugin } = await load(mockApp, connected);
    const f = fakeHttp();
    plugin.intakeHttp = f.http;
    await plugin.pullIntake();
    click(lastModal().contentEl.find("bts-intake-apply"));
    await flush();
    expect(f.calls.some((c) => c.url.endsWith("/ack"))).toBe(true);
  });

  it("reports an ack failure after the notes were written", async () => {
    const mockApp = app();
    const { plugin } = await load(mockApp, connected);
    plugin.intakeHttp = {
      post: (url) =>
        Promise.resolve(
          url.endsWith("/pull")
            ? { status: 200, text: JSON.stringify({ ok: true, records: [vector.record] }) }
            : { status: 503, text: "{}" },
        ),
    };
    await plugin.pullIntake();
    const modal = lastModal();
    click(modal.contentEl.find("bts-intake-apply"));
    await flush();
    expect(mockApp.files[WREN]?.text).toBe(wrenNote);
    expect(modal.contentEl.find("bts-intake-result")?.allText()).toMatch(/not set up on the site/);
  });
});

describe("set-up-intake", () => {
  const open = async (mockApp: MockApp, stored: unknown = null) => {
    const loaded = await load(mockApp, stored);
    loaded.plugin.setUpIntake();
    const modal = lastModal();
    const input = modal.contentEl.find("bts-intake-input");
    return { ...loaded, modal, input };
  };
  const string = formatConnection(conn);

  it("shows a password field and the plain text warning", async () => {
    const { modal, input } = await open(app());
    expect(input?.getAttribute("type")).toBe("password");
    expect(modal.contentEl.allText()).toMatch(/data\.json/);
    expect(modal.contentEl.allText()).toMatch(/revoke/i);
  });

  it("stores the token in SecretStorage when it exists and says so", async () => {
    const mockApp = app();
    const secrets = new Map<string, string>();
    mockApp.secretStorage = {
      setSecret: (id, v) => void secrets.set(id, v),
      getSecret: (id) => secrets.get(id) ?? null,
    };
    const { plugin, modal, input } = await open(mockApp);
    if (input) input.value = string;
    click(modal.contentEl.find("bts-intake-save"));
    await flush();
    expect(secrets.get("bts-intake-the-dungeon-games")).toBe(TOKEN);
    expect(plugin.settings.intakeToken).toBe("");
    expect(plugin.settings).toMatchObject({
      intakeSite: conn.site,
      intakeCampaign: conn.campaign,
      intakeKey: conn.key,
    });
    expect(JSON.stringify(await plugin.loadData())).not.toContain(TOKEN);
    expect(notices.join("\n")).toMatch(/secret storage/i);
  });

  it("falls back to data.json without SecretStorage and says so", async () => {
    const { plugin, modal, input } = await open(app());
    if (input) input.value = string;
    click(modal.contentEl.find("bts-intake-save"));
    await flush();
    expect(plugin.settings.intakeToken).toBe(TOKEN);
    expect(notices.join("\n")).toMatch(/data\.json/);
  });

  it("rejects a bad string without storing anything or echoing the token", async () => {
    const { plugin, modal, input } = await open(app());
    if (input) input.value = `bts-intake1.${Buffer.from("{}").toString("base64url")}`;
    click(modal.contentEl.find("bts-intake-save"));
    await flush();
    expect(plugin.settings.intakeKey).toBeNull();
    expect(plugin.settings.intakeToken).toBe("");
    expect(modal.contentEl.find("bts-intake-error")?.allText()).not.toBe("");
    expect(modal.contentEl.allText()).not.toContain(TOKEN);
  });

  it("Remove clears the settings and the secret", async () => {
    const mockApp = app();
    const secrets = new Map<string, string>([["bts-intake-the-dungeon-games", TOKEN]]);
    mockApp.secretStorage = {
      setSecret: (id, v) => void secrets.set(id, v),
      getSecret: (id) => secrets.get(id) ?? null,
    };
    const { plugin, modal } = await open(mockApp, { ...connected, intakeToken: "" });
    click(modal.contentEl.find("bts-intake-remove"));
    await flush();
    expect(plugin.settings).toMatchObject({
      intakeSite: "",
      intakeCampaign: "",
      intakeKey: null,
      intakeToken: "",
    });
    expect(secrets.get("bts-intake-the-dungeon-games")).toBe("");
  });
});
