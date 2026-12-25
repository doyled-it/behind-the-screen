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

## Rules

- Code in `src/core/` never imports `obsidian`. Read the vault through `VaultAdapter`.
- The files in `schemas/` are the single source of truth. Code imports them; it does not copy them.
- Write tests first (red, green, refactor).
- No em dashes in code, comments, docs or commit messages.
- The repo is public: no private paths, private vault content or credentials.
- Use Conventional Commits.
- Do not push or merge without explicit authorisation.
