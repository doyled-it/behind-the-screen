export type ProviderId = "anthropic" | "openai" | "local" | "claude-code" | "pi";
export type HttpProviderId = "anthropic" | "openai" | "local";
export type CliProviderId = "claude-code" | "pi";

export const PROVIDER_IDS: readonly ProviderId[] = [
  "anthropic",
  "openai",
  "local",
  "claude-code",
  "pi",
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI-compatible",
  local: "local model",
  "claude-code": "Claude Code",
  pi: "Pi",
};

export interface ProviderSettings {
  baseUrl: string;
  model: string;
  program: string;
  consent: string | null;
}

export interface AiSettings {
  provider: ProviderId | null;
  providers: Record<ProviderId, ProviderSettings>;
  /** Origins the DM allowed over plain http. */
  allowedHttp: string[];
  /** Default 180, clamped to 10..900. */
  timeoutSeconds: number;
}

const DEFAULT_TIMEOUT = 180;
const MIN_TIMEOUT = 10;
const MAX_TIMEOUT = 900;

const DEFAULT_BASE_URL: Record<ProviderId, string> = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
  local: "http://localhost:11434/v1",
  "claude-code": "",
  pi: "",
};

function defaultProvider(id: ProviderId): ProviderSettings {
  return {
    baseUrl: DEFAULT_BASE_URL[id],
    model: id === "anthropic" ? "claude-sonnet-5-6" : "",
    program: "",
    consent: null,
  };
}

export function defaultAiSettings(): AiSettings {
  const providers = {} as Record<ProviderId, ProviderSettings>;
  for (const id of PROVIDER_IDS) providers[id] = defaultProvider(id);
  return { provider: null, providers, allowedHttp: [], timeoutSeconds: DEFAULT_TIMEOUT };
}

export function isCliProvider(id: ProviderId): id is CliProviderId {
  return id === "claude-code" || id === "pi";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function own(o: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;
}

function str(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

/** Never throws. Bad or missing fields fall back to the defaults. */
export function parseAiSettings(raw: unknown): AiSettings {
  const out = defaultAiSettings();
  if (!isRecord(raw)) return out;

  const provider = own(raw, "provider");
  if (typeof provider === "string" && (PROVIDER_IDS as readonly string[]).includes(provider)) {
    out.provider = provider as ProviderId;
  }

  const providers = own(raw, "providers");
  if (isRecord(providers)) {
    for (const id of PROVIDER_IDS) {
      const p = own(providers, id);
      if (!isRecord(p)) continue;
      const d = out.providers[id];
      const consent = own(p, "consent");
      out.providers[id] = {
        baseUrl: str(own(p, "baseUrl"), d.baseUrl),
        model: str(own(p, "model"), d.model),
        program: str(own(p, "program"), d.program),
        consent: typeof consent === "string" ? consent : null,
      };
    }
  }

  const allowed = own(raw, "allowedHttp");
  if (Array.isArray(allowed)) {
    out.allowedHttp = [...new Set(allowed.filter((x): x is string => typeof x === "string"))];
  }

  const t = own(raw, "timeoutSeconds");
  if (typeof t === "number" && Number.isFinite(t)) {
    out.timeoutSeconds = Math.min(MAX_TIMEOUT, Math.max(MIN_TIMEOUT, Math.round(t)));
  }
  return out;
}
