import { Notice, Platform, requestUrl, type App } from "obsidian";
import {
  prepareCall,
  previewText,
  sendCall,
  type ProcessRunner,
  type Timers,
  type Transport,
} from "../../core/ai/call";
import { defaultProgram } from "../../core/ai/cli";
import { shapeOf } from "../../core/ai/clean";
import {
  PROVIDER_LABELS,
  isCliProvider,
  type AiSettings,
  type ProviderId,
} from "../../core/ai/config";
import { readiness } from "../../core/ai/consent";
import { parseBaseUrl } from "../../core/ai/endpoint";
import { DraftError } from "../../core/ai/errors";
import { readKey, type SecretStore } from "../../core/ai/keys";
import type { DraftProvider, DraftRequest } from "../../core/post-session/draft-provider";
import { loadAiSettings, secretStoreOf } from "./device-store";
import { openDraftModal } from "./draft-modal";
import { loadNode } from "./load-node";
import { createNodeRunner } from "./node-runner";

export interface AiDeps {
  transport: Transport;
  /** Built on first use, and only called on desktop. Returns null when no runner is possible. */
  runner: () => ProcessRunner | null;
  timers: Timers;
}

export function defaultDeps(): AiDeps {
  return {
    transport: async (req) => {
      const res = await requestUrl({
        url: req.url,
        method: req.method,
        headers: req.headers,
        body: req.body,
        throw: false,
      });
      return { status: res.status, text: res.text };
    },
    runner: () => (Platform.isDesktopApp ? createNodeRunner(loadNode()) : null),
    timers: {
      set: (fn, ms) => window.setTimeout(fn, ms),
      clear: (h) => window.clearTimeout(h as number),
    },
  };
}

function keyFor(
  store: SecretStore | null,
  s: AiSettings,
  id: ProviderId,
): { hasKey: boolean; origin: string | null } {
  if (isCliProvider(id)) return { hasKey: false, origin: null };
  const ep = parseBaseUrl(s.providers[id].baseUrl);
  if (!ep.ok) return { hasKey: false, origin: null };
  return { hasKey: store !== null && readKey(store, id, ep.origin) !== null, origin: ep.origin };
}

/** Whether a provider could be used right now, from the device settings and secret store. */
export function readinessOf(app: App, s: AiSettings) {
  const store = secretStoreOf(app);
  const hasKey = s.provider !== null && keyFor(store, s, s.provider).hasKey;
  return readiness(s, { desktop: Platform.isDesktopApp, secrets: store !== null, hasKey });
}

export class AiProvider implements DraftProvider {
  readonly reportsOwnOutcome = true as const;
  private readonly open = new Set<{ cancel(): void }>();
  private runner: ProcessRunner | null | undefined;

  constructor(
    private readonly app: App,
    private readonly deps: AiDeps = defaultDeps(),
  ) {}

  get id(): string {
    const id = loadAiSettings(this.app).provider;
    return id === null ? "AI" : PROVIDER_LABELS[id];
  }

  isAvailable(): boolean {
    return readinessOf(this.app, loadAiSettings(this.app)).ready;
  }

  cancelAll(): void {
    for (const h of [...this.open]) h.cancel();
  }

  /** For quit and unload: cancels sends, then kills any live program at once. */
  dispose(): void {
    this.cancelAll();
    this.runner?.dispose?.();
  }

  private getRunner(): ProcessRunner | null {
    if (this.runner === undefined) this.runner = this.deps.runner();
    return this.runner;
  }

  async draft(request: DraftRequest, signal?: AbortSignal): Promise<string | null> {
    const settings = loadAiSettings(this.app);
    const id = settings.provider;
    const ready = readinessOf(this.app, settings);
    if (id === null || !ready.ready) {
      new Notice(ready.ready ? "No provider is chosen." : ready.reason);
      return null;
    }
    const store = secretStoreOf(this.app);

    let runner: ProcessRunner | null = null;
    let program: string | undefined;
    if (isCliProvider(id)) {
      runner = this.getRunner();
      const wanted = settings.providers[id].program.trim() || defaultProgram(id);
      program = runner?.resolve(wanted) ?? undefined;
      if (!runner || program === undefined) {
        new Notice(`Could not find ${wanted}. Set its path in the AI drafting settings.`);
        return null;
      }
    }

    let call: ReturnType<typeof prepareCall>;
    try {
      call = prepareCall(settings, request, program);
    } catch (e) {
      new Notice(e instanceof DraftError ? e.message : "Could not prepare the request.");
      return null;
    }
    const hasKey =
      call.type === "http" && store !== null && readKey(store, call.provider, call.origin) !== null;

    const handle = openDraftModal(this.app, {
      label: PROVIDER_LABELS[id],
      preview: previewText(call, hasKey),
      destination: call.destination,
      model: call.model,
      kind: request.kind,
      hasText: request.input.trim() !== "",
      http: call.type === "http",
      send: (s) => {
        // The key is read here, when Send is pressed, and goes only into the Authorization header.
        const key =
          call.type === "http" && store ? readKey(store, call.provider, call.origin) : null;
        return sendCall(
          call,
          { transport: this.deps.transport, runner, key, timers: this.deps.timers },
          s,
        );
      },
    });
    this.open.add(handle);
    const onAbort = () => handle.cancel();
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) handle.cancel();
    try {
      const outcome = await handle.result;
      if (outcome === null) return null;
      if (outcome.use === "replace") return outcome.text;
      const glue = { prose: "\n\n", lines: "\n", "one-line": " " }[shapeOf(request.kind)];
      return request.input + glue + outcome.text;
    } finally {
      this.open.delete(handle);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
