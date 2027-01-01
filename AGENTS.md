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

## Strong Start import

`src/core/import/strong-start/` is the one-time importer for Strong Start `lazyCampaign` notes (design: `docs/superpowers/specs/2026-12-25-strong-start-import-design.md`). `planStrongStartImport(vault)` returns an `ImportPlan` (a dry run); `formatImportReport` renders it; `applyImportPlan` writes it through a `WritableVault` with a per-note guard and rollback. The command `import-strong-start` shows the report in `StrongStartImportModal` and writes only on Apply. The importer only adds lines: it inserts `bts-` frontmatter before the closing `---` and appends body sections, never deleting or rewriting anything, and a note with `bts-type` is left alone, so a second run changes nothing. Every planned note is re-parsed and run through `validateNote`; one that fails is skipped. Fixtures are in `fixtures/strong-start/` (`before/` and `after/`, invented content). `applyImportPlan` is a minimal writer; it should move to the shared edit layer when that is on main.

## Post-session walkthrough

`docs/post-session.md` is the user guide; the design is `docs/superpowers/specs/2026-12-25-post-session-design.md`. Answers collect into a serialisable `Draft` (`src/core/post-session/draft.ts`); `buildChangeSet` (`plan.ts`) turns it into a `ChangeSet` of per-file diffs; `applyChangeSet` writes it once through a `WritableVault` and returns a `Journal` that `undoJournal` reverses. Generic helpers live in `src/core/edit/`: `patchFrontmatter` (keeps untouched YAML as written), `callout.ts` (`bts-gm` sections and secret tasks), `linkFor`, `changes.ts`. Step ids are `post-when`, `post-log`, `post-secrets`, `post-npcs`, `post-threads`, `post-loot`, `post-places`, `post-next`. The modal in `src/ui/post-session/` only collects answers and shows the review. Commands: `post-session`, `post-session-undo`. The optional AI seam is `DraftProvider` in `draft-provider.ts` (`plugin.draftProvider`, `setDraftProvider`); the issue `ai-optional` supplies a provider.

## Pre-session walkthrough

`docs/pre-session.md` is the user guide; the design is `docs/superpowers/specs/2026-12-31-pre-session-design.md`. It is stacked on the post-session walkthrough and reuses its edit layer. Answers collect into a `PrepDraft` (`src/core/pre-session/draft.ts`); `loadPrepContext` (`context.ts`) reads last session's recap, the seeds and carried secrets already in the target session, open threads and last session's NPCs; `buildPrepChangeSet` (`plan.ts`) returns a `ChangeSet` applied with `applyChangeSet`. Step ids are `pre-brief`, `pre-strong-start`, `pre-threads`, `pre-scenes`, `pre-secrets`, `pre-npcs`, `pre-places`, `pre-encounters`. `Sheet` lives in `src/core/edit/sheet.ts`. Encounter notes come from `encounter-block.ts`. The seam for the encounter builder (#22) is `EncounterBuilder` in `encounter-builder.ts` (`plugin.encounterBuilder`, `setEncounterBuilder`); the `DraftProvider` seam is shared with post-session. Commands: `pre-session`, `pre-session-undo`. Settings keys `lastPreSession` and `preSessionDraft` are separate from the post-session ones. The modal in `src/ui/pre-session/` only collects answers and shows the review.

## Encounter builder

`docs/encounter-builder.md` is the user guide; the design is `docs/superpowers/specs/2026-12-31-encounter-builder-design.md`. The pure core is `src/core/encounter-builder/` (`state`, `catalog`, `read`, `dials`, `output`, `builder-rating`, `tracker-sync`, `advisor`). The screen is `src/ui/encounter-builder/`: `EncounterBuilderModal` has a write mode (own command, review, `applyChangeSet`) and a return mode (resolves an `EncounterSpec` for the pre-session step). `createEncounterBuilder` is the `EncounterBuilder` the plugin sets in `onload`. Commands: `build-encounter`, `encounter-builder-undo`. Settings keys `lastEncounterBuild` and `encounterDrafts` (one unfinished build per campaign id). The AI seam is `EncounterAdvisor` (`plugin.encounterAdvisor`, `setEncounterAdvisor`). Initiative Tracker's `data.json` is read through the vault adapter and never written. Styles live in one `.bts-enc` block in `styles.css`.

## Intake

`src/core/intake/` collects characters from the intake site (design: `docs/superpowers/specs/2026-12-25-intake-sync-design.md`, user doc: `docs/intake.md`). The contract with the site is the signed record: `{id, campaign, created, payload, sig}`, the signing string `bts-intake/1\n<campaign>\n<id>\n<created>\n<payload>`, a base64url ECDSA P-256 / SHA-256 signature, and `POST <site>/<campaign>/intake/api/pull` and `/ack` with a bearer token. `fixtures/intake/signed-record.json` is a test vector shared byte for byte with the site repo; do not edit it. `parseConnection` reads the `bts-intake1.` string, `verifyRecord` checks campaign, signature and payload shape, `buildPcNote` and `pcNotePath` build an injection-safe note and a safe `pcs/` path, `planIntakeImport` is the dry run, `applyIntakePlan` writes through a `CreatableVault` with a per-note guard, an explicit replace choice and rollback, and `pullRecords` and `ackRecords` use an injected `Http`. Only ids that were written or found identical are acknowledged. The UI is `intake-connection-modal.ts` and `intake-pull-modal.ts`; token storage is in `src/ui/intake-connection.ts` (SecretStorage when `requireApiVersion("1.11.4")`, else `intakeToken` in `data.json`). Commands: `set-up-intake`, `pull-intake`. Settings: `intakeSite`, `intakeCampaign`, `intakeKey`, `intakeToken`.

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

## Encounter rules

`src/core/encounters/` rates an encounter: `rateEncounter(input, options)` returns budget, XP, band, drivers and warnings and never throws. Numbers come only from the SRD 5.2.1 (CC-BY-4.0, attribution in `srd.ts`); never copy DMG numbers or prose. The band is a ceiling reading. See `docs/encounter-rules.md`.

## Homebrew estimate

`src/core/encounters/estimate/` estimates a CR for a creature note without one: `estimateHomebrewCr(frontmatter)` and `creatureWithEstimate(entry)`. The SRD has no creation table, so `tables.ts` is generated by `scripts/srd-fit/fit.ts` from the numbers in `docs/research/data/srd-5.2.1-numbers.json`. Never paste a DMG table into it. Change the parser or the fit, then regenerate (`scripts/srd-fit/README.md`) and update `docs/research/2026-12-31-homebrew-cr-evidence.md`. The estimate is always flagged "Estimated, not published". See `docs/encounter-rules.md`.

## Validator

`src/core/validator.ts` lints notes against the schemas in `schemas/` (loaded in `src/core/schemas.ts`). It never throws and never blocks reading.

- `validateNote(path, text): NoteReport` and `validateVault(vault): Promise<VaultReport>`. An `Issue` is `{ path, severity, code, message, pointer? }`.
- `checkStatblocksSettings(json)` and `checkInitiativeTrackerSettings(json)` are pure checks on the two plugin `data.json` files, which `validateVault` reads when present.
- Schema choice: `bts-type` names the schema, or `creature` when `statblock` is `true`, `"true"` or `"inline"`. A note with neither is skipped. A note that is both (an NPC with a statblock) also runs the creature schema, which owns only the creature fields.
- Skipped paths: non-`.md` files, any segment named `_templates`, any dot-directory.
- Error codes: `schema-violation`, `unknown-bts-key`, `unknown-bts-type`, `yaml-parse-error`.
- Warning codes: `layout-name-parentheses`, `tracker-sync-off`, `settings-parse-error`.

## Publisher

`src/core/publish/` turns one campaign into a sanitised JSON bundle for the static site. Pure code, no `obsidian` import.

- `strip.ts`: `sanitizeBody` removes `bts-` callouts, `%%` comments, HTML comments, code fences and Dataview, DataviewJS and Templater text. `links.ts`: `rewriteLinks`, `cleanup`, `selfCheck`. `allowlist.ts`: frontmatter keys per type. `export.ts`: `buildExport(vault, campaignPath)`, `serializeBundle`, `bundleFileName`. `report.ts`: `formatReport`. `types.ts`: bundle types. The bundle schema is `schemas/publish-bundle.schema.json`.
- `%%` is read under every combination of switches (code handling, backslash escapes, HTML comment, Templater tag and callout opener shielding, odd runs of `%`, indented code strict and loose, math with three pairing rules, the third pandoc style). A switch the note cannot use is held at one value, and each reading walks only the offsets it acts on and the sanitiser removes the union. `tests/publish/comment-oracle.test.ts` checks it against an independent oracle. `hasSpoofingCharacter` in `allowlist.ts` is the invisible character rule (ZWJ and ZWNJ allowed); it also excludes a note whose body fails it. The site repo applies the same list.
- `sanitizeBody` must never throw, and never uses `push(...list)` on a list that grows with the note. `render` in `export.ts` also catches a throw and leaves that note out as `failed-self-check`.
- Nothing leaves unless the campaign note says `bts-publish: true` (the literal boolean) and a note says `bts-visibility: players` exactly. Membership is `bts-campaign` or the campaign folder, never the "only campaign" fallback. `session-zero` never leaves. Links to private notes are dropped. No attachments. When unsure, remove the text.
- `commentMarkersClean(text)` in `strip.ts` runs on the raw body before sanitising. A `players` note whose `%%` markers are not in clean closed pairs under every reading (any shielded, unpaired, escaped or `%%%` run `%%`) is excluded whole with reason `unclean-comment-markers` (the campaign note too, so `home` is null). A body with `%%` is also unclean when a backslash precedes a backtick, `<`, `$` or `%`, or an inline span crosses a fence opener line (the sanitiser fails closed on both). Clean notes still go through the full sanitiser. Residual: a literal-`%%` context outside the enumerated readings still leaks only if the note also looks clean.
- The report names left-out notes by path and counts removals. It never repeats removed text.
- Command: `export-publish-bundle` ("Export active campaign for the site", no hotkey) calls `runPublishExport` in `src/ui/publish-command.ts`. It reads through `ObsidianVaultAdapter` for `plugin.activeCampaign`, shows a one-line Notice for each refusal (no modal, no save), and otherwise opens `PublishConfirmModal` (`src/ui/publish-modal.ts`) with the report. Export calls `saveTextFile` (`src/ui/download.ts`, Blob download) with `bundleFileName` and `serializeBundle`, then a Notice. Nothing is written into the vault.
- Golden file: `fixtures/publish/lantern-coast.bundle.json` is built from `fixtures/vaults/publish/` (an invented adversarial vault; every private body string starts with `SECRET-`). Regenerate it with `UPDATE_GOLDEN=1 npx vitest run tests/publish/export.test.ts`, then read the whole file and check that no `SECRET-` text is in it before committing. The site repo keeps a copy.
