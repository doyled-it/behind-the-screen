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
