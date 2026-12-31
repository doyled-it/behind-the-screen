import { isCliProvider, type AiSettings, type ProviderId } from "./config";
import { parseBaseUrl } from "./endpoint";

export interface Destination {
  fingerprint: string;
  description: string;
  problem: string | null;
}

export type Readiness = { ready: true } | { ready: false; reason: string };

const OWN_SETTINGS =
  "The program's own settings and environment variables can change where it sends.";

const NEEDS_MODEL = new Set<ProviderId>(["anthropic", "openai", "local"]);

export function destinationOf(s: AiSettings, id: ProviderId): Destination {
  const p = s.providers[id];
  if (isCliProvider(id)) {
    const program = p.program.trim();
    const shown = program === "" ? (id === "pi" ? "pi" : "claude") : program;
    if (id === "claude-code") {
      return {
        fingerprint: `claude-code|${program}`,
        description: `Your notes are given to ${shown}, which sends them to the account Claude Code is signed in to. ${OWN_SETTINGS}`,
        problem: null,
      };
    }
    return {
      fingerprint: `pi|${program}|${p.model.trim()}`,
      description: `Your notes are given to ${shown}, which sends them to the model provider set up in Pi. ${OWN_SETTINGS}`,
      problem: null,
    };
  }

  const ep = parseBaseUrl(p.baseUrl);
  if (!ep.ok) {
    return { fingerprint: `${id}|invalid`, description: "", problem: ep.reason };
  }
  let description = `Your notes are sent to ${ep.url}.`;
  if (id === "local") {
    description = `Your notes are sent to ${ep.url} ${ep.loopback ? "on this device" : "on another machine"}.`;
  }
  let problem: string | null = null;
  if (ep.plain && !ep.loopback && !s.allowedHttp.includes(ep.origin)) {
    problem = "This address is unencrypted. Allow plain http for it first.";
  } else if (NEEDS_MODEL.has(id) && p.model.trim() === "") {
    problem = "A model name is needed.";
  }
  return { fingerprint: `${id}|${ep.url}`, description, problem };
}

export function hasConsent(s: AiSettings, id: ProviderId): boolean {
  const d = destinationOf(s, id);
  const stored = s.providers[id].consent;
  return d.problem === null && stored !== null && stored === d.fingerprint;
}

/** Returns a new object. Granting does nothing while the destination has a problem. */
export function withConsent(s: AiSettings, id: ProviderId, given: boolean): AiSettings {
  const d = destinationOf(s, id);
  let consent: string | null;
  if (!given) consent = null;
  else if (d.problem !== null) consent = s.providers[id].consent;
  else consent = d.fingerprint;
  return { ...s, providers: { ...s.providers, [id]: { ...s.providers[id], consent } } };
}

export function readiness(
  s: AiSettings,
  env: { desktop: boolean; secrets: boolean; hasKey: boolean },
): Readiness {
  const no = (reason: string): Readiness => ({ ready: false, reason });
  const id = s.provider;
  if (id === null) return no("No provider is chosen.");
  if (!env.secrets) return no("Update Obsidian to 1.11.4 or later.");
  if (isCliProvider(id) && !env.desktop) return no("This provider only works in the desktop app.");
  const d = destinationOf(s, id);
  if (d.problem !== null) return no(d.problem);
  if (!hasConsent(s, id)) return no("Give consent for this destination in the settings first.");
  if ((id === "anthropic" || id === "openai") && !env.hasKey)
    return no("Save a key in the settings first.");
  return { ready: true };
}
