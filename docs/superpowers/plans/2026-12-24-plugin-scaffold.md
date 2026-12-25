# Plugin scaffold plan (#10)

Goal: a TypeScript Obsidian plugin at the repo root with Vitest tests, a vault validator, campaign selection, lint and CI. No UI beyond one command and one status bar item.

Decision: the plugin lives at the repo root, not under `plugin/`. The Obsidian community list and release flow expect `manifest.json` at the repo root, and the root already holds `schemas/`, `template-vault/` and `fixtures/` that the code and tests read.

## Layout

```
manifest.json  versions.json  package.json  esbuild.config.mjs  tsconfig.json
eslint.config.mjs  vitest.config.ts  styles.css  .nvmrc  AGENTS.md  CLAUDE.md
.github/workflows/ci.yml
src/main.ts                  plugin entry (thin, uses Obsidian API)
src/core/                    pure code, no obsidian import
  vault-adapter.ts           VaultAdapter interface (listFiles, read)
  frontmatter.ts             parseNote(text)
  validator.ts               validateNote, validateVault, trap checks
  campaigns.ts               findCampaigns, resolveCampaign
src/ui/                      campaign picker modal, status bar
tests/helpers/               InMemoryVault, NodeFsVault (reads repo dirs)
tests/**/*.test.ts
```

Core code never imports `obsidian`, so Vitest runs it without Obsidian. `src/main.ts` and `src/ui/` wrap core with the real API and are covered by a small Obsidian mock.

## Tasks

1. Scaffold, lint, CI, docs (one implementer). package.json, manifest, esbuild build like the official sample, strict tsconfig, ESLint with `eslint-plugin-obsidianmd`, Vitest with one smoke test, `.nvmrc`, CI workflow that uploads `main.js`, `manifest.json`, `styles.css`, README build and test section, AGENTS.md and CLAUDE.md import. Evidence: `npm ci && npm run lint && npm run typecheck && npm test && npm run build` all exit 0.
2. Validator (one implementer, TDD). Frontmatter parse as YAML 1.1, schema choice by `bts-type` or creature flag, Ajv draft-07 with `common.schema.json` registered, skip `_templates`, skip notes with neither. Template vault, `fixtures/interop` valid and `fixtures/vaults/multi-campaign` pass. Each invalid fixture fails for its stated reason. Two trap checks as warnings.
3. Campaign resolution and selection (same implementer as task 2 or a second one, TDD). `findCampaigns`, `resolveCampaign` with the reader rule. Command "Select active campaign", status bar item, choice saved in plugin data. Works with one campaign (auto-selected) and several.
4. Full check, gitleaks, gate R review (Opus 4.8 medium, then Sonnet scoped re-review), PR, CI green, merge commit.

## Rules for every worker

Sub-sessions are nested Orca workers. No em dashes. Icons from Obsidian's built-in `setIcon`, never emoji. No private paths or private vault content. Pre-authorised dependencies only; ask the lead for anything else.
