import { requireApiVersion, type App, type SecretStorage } from "obsidian";
import type { Connection } from "../core/intake/types";

/** The four plugin settings that hold the intake connection. */
export interface IntakeSettings {
  intakeSite: string;
  intakeCampaign: string;
  intakeKey: JsonWebKey | null;
  intakeToken: string;
}

const SECRETS_API = "1.11.4";

/** Obsidian's SecretStorage, or undefined on an app version that does not have it. */
export function hasSecretStorage(app: App): boolean {
  return (
    requireApiVersion(SECRETS_API) &&
    (app as { secretStorage?: SecretStorage }).secretStorage !== undefined
  );
}

export const secretId = (campaign: string): string => `bts-intake-${campaign}`;

function readSecret(app: App, id: string): string | null {
  if (requireApiVersion(SECRETS_API)) return app.secretStorage.getSecret(id);
  return null;
}

function writeSecret(app: App, id: string, value: string): void {
  if (requireApiVersion(SECRETS_API)) app.secretStorage.setSecret(id, value);
}

/** The saved connection, or null when any part is missing. */
export function loadConnection(app: App, s: IntakeSettings): Connection | null {
  if (s.intakeSite === "" || s.intakeCampaign === "" || s.intakeKey === null) return null;
  let token = s.intakeToken;
  if (token === "") {
    try {
      token = hasSecretStorage(app) ? (readSecret(app, secretId(s.intakeCampaign)) ?? "") : "";
    } catch {
      token = "";
    }
  }
  if (token === "") return null;
  return { site: s.intakeSite, campaign: s.intakeCampaign, key: s.intakeKey, token };
}

function blankSecret(app: App, campaign: string): void {
  if (campaign === "") return;
  try {
    // SecretStorage has no delete, so an empty value stands for none.
    if (hasSecretStorage(app)) writeSecret(app, secretId(campaign), "");
  } catch {
    // Nothing more to do: the secret was never stored under this id.
  }
}

/**
 * Save a connection into the settings object (the caller persists it). The token goes to
 * SecretStorage when the app has it, otherwise to `intakeToken` in plain text. Returns where it went.
 */
export function saveConnection(app: App, s: IntakeSettings, c: Connection): "secret" | "data" {
  if (s.intakeCampaign !== "" && s.intakeCampaign !== c.campaign)
    blankSecret(app, s.intakeCampaign);
  s.intakeSite = c.site;
  s.intakeCampaign = c.campaign;
  s.intakeKey = c.key;
  if (hasSecretStorage(app)) {
    try {
      writeSecret(app, secretId(c.campaign), c.token);
      if (readSecret(app, secretId(c.campaign)) === c.token) {
        s.intakeToken = "";
        return "secret";
      }
    } catch {
      // Fall through to the plain text setting.
    }
  }
  s.intakeToken = c.token;
  return "data";
}

/** Forget the connection: clear the four settings and blank the secret. */
export function clearConnection(app: App, s: IntakeSettings): void {
  blankSecret(app, s.intakeCampaign);
  s.intakeSite = "";
  s.intakeCampaign = "";
  s.intakeKey = null;
  s.intakeToken = "";
}
