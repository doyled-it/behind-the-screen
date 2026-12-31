import { defaultAiSettings, type AiSettings, type ProviderId } from "../../src/core/ai/config";
import { withConsent } from "../../src/core/ai/consent";
import type { DraftRequest } from "../../src/core/post-session/draft-provider";
import type { MockEl } from "../mocks/obsidian";

export function request(over: Partial<DraftRequest> = {}): DraftRequest {
  return {
    kind: "log",
    campaign: "Salt Road",
    session: { number: 2, name: "Ash on the wind" },
    input: "the party met a ferryman",
    context: [],
    ...over,
  };
}

/** Settings with a provider chosen, its model filled in and consent given. */
export function readySettings(id: ProviderId = "local"): AiSettings {
  let s = defaultAiSettings();
  s = {
    ...s,
    provider: id,
    providers: { ...s.providers, [id]: { ...s.providers[id], model: "tiny-model" } },
  };
  return withConsent(s, id, true);
}

export function settingNamed(root: MockEl, name: string): MockEl {
  const hit = root
    .findAll("setting-item")
    .find((s) => s.find("setting-item-name")?.textContent === name);
  if (!hit) throw new Error(`No setting named ${name}`);
  return hit;
}

export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const tick = () => new Promise((r) => setTimeout(r, 0));
