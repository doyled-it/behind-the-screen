# Agent instructions

Behind the Screen is an Obsidian plugin for Dungeon Masters, plus the vault standard it relies on. The plugin lives at the repo root. See `docs/vault-standard.md` for the vault format and `docs/superpowers/plans/` for the current plan.

## Layout

```
manifest.json  versions.json  package.json  esbuild.config.mjs  tsconfig.json
eslint.config.mjs  vitest.config.ts  styles.css  .nvmrc
.github/workflows/ci.yml
src/main.ts                  plugin entry (thin, uses the Obsidian API)
src/core/                    pure code, no obsidian import
src/ui/                      campaign picker modal, status bar
tests/helpers/               InMemoryVault, NodeFsVault
tests/mocks/obsidian.ts      minimal stand-in for the obsidian module
tests/**/*.test.ts
schemas/                     JSON Schemas, the single source for note frontmatter
template-vault/  fixtures/   sample data read by tests
```

## Commands

- `npm ci` to install, `npm run dev` to watch-build, `npm run build` to typecheck and bundle.
- `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check`.

Run lint, typecheck, test and build before claiming work is done.

## Campaign selection

`src/core/campaigns.ts` finds campaign notes (`bts-type: campaign`) in a note index and resolves a note to its campaign by the standard's reader rule: `bts-campaign` link, else nearest ancestor folder, else the only campaign. `getActiveCampaign` picks the active one: the only campaign automatically, otherwise the stored `activeCampaignId`, and none when that id no longer exists (the stored id is kept, not cleared). The plugin indexes from `metadataCache` after `onLayoutReady` and refreshes on `resolved`, `changed`, `deleted` and rename (debounced). The command `select-campaign` and the status bar item share one `FuzzySuggestModal`. Keep logic in core; `src/ui/` only wires Obsidian.

## Post-session walkthrough

`docs/post-session.md` is the user guide; the design is `docs/superpowers/specs/2026-12-25-post-session-design.md`. Answers collect into a serialisable `Draft` (`src/core/post-session/draft.ts`); `buildChangeSet` (`plan.ts`) turns it into a `ChangeSet` of per-file diffs; `applyChangeSet` writes it once through a `WritableVault` and returns a `Journal` that `undoJournal` reverses. Generic helpers live in `src/core/edit/`: `patchFrontmatter` (keeps untouched YAML as written), `callout.ts` (`bts-gm` sections and secret tasks), `linkFor`, `changes.ts`. Step ids are `post-when`, `post-log`, `post-secrets`, `post-npcs`, `post-threads`, `post-loot`, `post-places`, `post-next`. The modal in `src/ui/post-session/` only collects answers and shows the review. Commands: `post-session`, `post-session-undo`. The optional AI seam is `DraftProvider` in `draft-provider.ts` (`plugin.draftProvider`, `setDraftProvider`); the issue `ai-optional` supplies a provider.

## Pre-session walkthrough

`docs/pre-session.md` is the user guide; the design is `docs/superpowers/specs/2026-12-31-pre-session-design.md`. It is stacked on the post-session walkthrough and reuses its edit layer. Answers collect into a `PrepDraft` (`src/core/pre-session/draft.ts`); `loadPrepContext` (`context.ts`) reads last session's recap, the seeds and carried secrets already in the target session, open threads and last session's NPCs; `buildPrepChangeSet` (`plan.ts`) returns a `ChangeSet` applied with `applyChangeSet`. Step ids are `pre-brief`, `pre-strong-start`, `pre-threads`, `pre-scenes`, `pre-secrets`, `pre-npcs`, `pre-places`, `pre-encounters`. `Sheet` lives in `src/core/edit/sheet.ts`. Encounter notes come from `encounter-block.ts`. The seam for the encounter builder (#22) is `EncounterBuilder` in `encounter-builder.ts` (`plugin.encounterBuilder`, `setEncounterBuilder`); the `DraftProvider` seam is shared with post-session. Commands: `pre-session`, `pre-session-undo`. Settings keys `lastPreSession` and `preSessionDraft` are separate from the post-session ones. The modal in `src/ui/pre-session/` only collects answers and shows the review.

## AI drafting

`docs/ai.md` is the user guide; the design is `docs/superpowers/specs/2026-12-31-ai-optional-design.md`. It is optional and off by default. Pure code is in `src/core/ai/` (no `obsidian`, no Node): `config.ts` (settings, `AiSettings`), `endpoint.ts` (base URL rules), `consent.ts` (destination fingerprints, `readiness`), `keys.ts` (one secret per provider, saved with its origin), `prompt.ts` and `clean.ts` (what is sent and how a reply is cleaned), `http.ts` and `cli.ts` (request and program formats), `call.ts` (`prepareCall` builds the one object that is previewed and sent, `sendCall` sends it). The Obsidian wiring is in `src/ui/ai/`: `register.ts` (called once from `main.ts`; swaps `plugin.draftProvider` between `noModelProvider` and `AiProvider`), `provider.ts`, `draft-modal.ts` (the send screen), `settings-tab.ts`, `device-store.ts` (settings in `app.loadLocalStorage("bts-ai")`, never `data.json`; keys in `app.secretStorage`, Obsidian 1.11.4 or later), `node-runner.ts` and `load-node.ts` (the only place Node modules load, desktop only). `scripts/ai-stub-server.mjs` is a local stand-in for a model server. `DraftProvider.reportsOwnOutcome` stops a cancelled send from also saying "returned no draft". `textArea` takes `context` as a value or a function read when Draft is pressed. Rules that must hold: a key appears only in the `Authorization` header, a harness program never gets a shell, a tool or the prompt in its arguments, nothing is sent before Send, and no test calls a real model, host or program.

## Rules

- Code in `src/core/` never imports `obsidian`. Read the vault through `VaultAdapter`.
- The files in `schemas/` are the single source of truth. Code imports them; it does not copy them.
- Write tests first (red, green, refactor).
- No em dashes in code, comments, docs or commit messages.
- The repo is public: no private paths, private vault content or credentials.
- Use Conventional Commits.
- Do not push or merge without explicit authorisation.

## Validator

`src/core/validator.ts` lints notes against the schemas in `schemas/` (loaded in `src/core/schemas.ts`). It never throws and never blocks reading.

- `validateNote(path, text): NoteReport` and `validateVault(vault): Promise<VaultReport>`. An `Issue` is `{ path, severity, code, message, pointer? }`.
- `checkStatblocksSettings(json)` and `checkInitiativeTrackerSettings(json)` are pure checks on the two plugin `data.json` files, which `validateVault` reads when present.
- Schema choice: `bts-type` names the schema, or `creature` when `statblock` is `true`, `"true"` or `"inline"`. A note with neither is skipped. A note that is both (an NPC with a statblock) also runs the creature schema, which owns only the creature fields.
- Skipped paths: non-`.md` files, any segment named `_templates`, any dot-directory.
- Error codes: `schema-violation`, `unknown-bts-key`, `unknown-bts-type`, `yaml-parse-error`.
- Warning codes: `layout-name-parentheses`, `tracker-sync-off`, `settings-parse-error`.
