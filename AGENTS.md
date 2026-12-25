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

## Intake

`src/core/intake/` collects characters from the intake site (design: `docs/superpowers/specs/2026-12-25-intake-sync-design.md`, user doc: `docs/intake.md`). The contract with the site is the signed record: `{id, campaign, created, payload, sig}`, the signing string `bts-intake/1\n<campaign>\n<id>\n<created>\n<payload>`, a base64url ECDSA P-256 / SHA-256 signature, and `POST <site>/<campaign>/intake/api/pull` and `/ack` with a bearer token. `fixtures/intake/signed-record.json` is a test vector shared byte for byte with the site repo; do not edit it. `parseConnection` reads the `bts-intake1.` string, `verifyRecord` checks campaign, signature and payload shape, `buildPcNote` and `pcNotePath` build an injection-safe note and a safe `pcs/` path, `planIntakeImport` is the dry run, `applyIntakePlan` writes through a `CreatableVault` with a per-note guard, an explicit replace choice and rollback, and `pullRecords` and `ackRecords` use an injected `Http`. Only ids that were written or found identical are acknowledged. The UI is `intake-connection-modal.ts` and `intake-pull-modal.ts`; token storage is in `src/ui/intake-connection.ts` (SecretStorage when `requireApiVersion("1.11.4")`, else `intakeToken` in `data.json`). Commands: `set-up-intake`, `pull-intake`. Settings: `intakeSite`, `intakeCampaign`, `intakeKey`, `intakeToken`.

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
