# Pre-session walkthrough Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guided pre-session prep modal that proposes from post-session leftovers and writes the next session note through the shared edit layer.

**Architecture:** Pure core in `src/core/pre-session/` (context loader, draft, planner, encounter writer, builder seam) on top of the post-session edit layer; a thin modal and per-step forms in `src/ui/pre-session/` reusing `form-kit.ts` and `review-view.ts`. Interfaces are already committed as typed stubs: `steps.ts`, `draft.ts`, `encounter-builder.ts` (complete), `context.ts` and `plan.ts` (declarations to implement).

**Tech Stack:** TypeScript, Obsidian API (UI only), `yaml`, Vitest, esbuild.

**Spec:** `docs/superpowers/specs/2026-12-31-pre-session-design.md`. Read it and `2026-12-25-post-session-design.md` first.

## Global Constraints

- Code in `src/core/` never imports `obsidian`. Read the vault through `VaultAdapter`; write through `WritableVault`.
- `schemas/` is the single source of truth; import enums, do not copy them.
- Write tests first (red, green, refactor). Conventional Commits. No em dashes anywhere. No emoji in UI (lucide icons via `setIcon`). Public repo: no private paths or content.
- Do not change the manifest id, existing settings keys, existing command ids or `schemas/`.
- Step ids are prefixed `pre-`. New session text goes only inside the `bts-gm` callout. Every write is idempotent.
- Mobile works: no desktop-only APIs, touch-sized controls (reuse `.bts-walk` styles).
- Run `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check` before reporting done.

## Review Focus

- The target session note has no callout, no `## Strong start`, no `## Scenes`, or no trailing newline, or uses CRLF: writes add what is missing and keep line endings.
- The note still has the template placeholders (`<The first scene...>`, `- <Scene or beat.>`, `- [ ] <A secret...> ^s-a1b2c3`): they are replaced, not kept beside real content.
- A creature name with a comma, colon or line break reaches the `encounter` block: the block still parses and IT would read one creature.
- Prep runs twice on the same answers: the second plan has no changes.
- A campaign with no sessions, no creatures, no threads or no previous session: every step shows an empty state and writes nothing.

---

## Task A1: Shared edit-layer changes (own commits, parent files)

**Files:** Create `src/core/edit/sheet.ts`. Modify `src/core/post-session/plan.ts`, `src/core/edit/callout.ts`. Tests: `tests/edit/callout.test.ts`, existing post-session tests as guard.

**Interfaces:**
- Produces from `sheet.ts`: `class Sheet` (unchanged API: `get`, `edit`, `create`, `changes`, `notes`, constructor `(vault: VaultAdapter)`), `appendLine(text, line)`, `hasKey(text, key)`, `defined(values)`. Moved verbatim from `post-session/plan.ts`, which now imports them.
- Produces from `callout.ts`: `readSection(text: string, heading: string): string[]` (unquoted, non-blank lines of that heading inside the first `bts-gm` callout, `[]` when missing), `readOpenSection(text: string, heading: string): string[]` (non-blank lines of a top-level `## heading`, `[]` when missing); `appendToSection(text, heading, lines, before?: string)` where `before` names a heading to insert a missing section ahead of (end of callout when absent); `isPlaceholder` also treats a line as a placeholder after stripping a list marker, a `[ ]` box and a trailing `^id`, so `- <Scene or beat.>` and `- [ ] <A secret...> ^s-a1b2c3` count.

- [ ] Move `Sheet`, `appendLine`, `hasKey`, `defined` into `sheet.ts`; `npm test` passes unchanged. Commit `refactor(edit): share Sheet with the pre-session walkthrough (#12)`.
- [ ] Tests (name them): `readSection returns the unquoted lines of a callout section`, `readSection is empty for a missing section or callout`, `readOpenSection reads Recap`, `appendToSection inserts a missing heading before the named one`, `appendToSection replaces a bullet placeholder`, `addSecrets replaces the template placeholder secret`. Implement; commit `feat(edit): read sections, ordered insert, bullet placeholders (#12)`.

## Task A2: Core pre-session logic

**Files:** Modify `src/core/pre-session/context.ts` (replace the declaration with an implementation), `src/core/pre-session/plan.ts` (same). Create `src/core/pre-session/encounter-block.ts`. Tests: `tests/pre-session/{context,plan,encounter-block}.test.ts`.

**Interfaces:**
- Consumes: A1 exports; `buildContext`, `NoteRef`, `SessionRef`, `CampaignContext` from `post-session/context`; `newNote`, `uniquePath` from `post-session/skeletons`; `linkFor`, `linkName` from `edit/links`; `patchFrontmatter`; `applyChangeSet`; `lineDiff`.
- Produces `encounter-block.ts`: `encounterBlock(name: string, creatures: {name: string; count: number}[]): string` (the fenced block, `name:` then `creatures:` with `  - N: Name` lines), `cleanCreatureName(name: string): string` (commas and line breaks to spaces, trimmed), `encounterNote(opts: { campaignLink: string; sessionLink: string; name: string; notes?: string; creatures: ...; difficulty?: string; xp?: number; partyLevel?: number }): string` using `newNote`-style frontmatter (`bts-type: encounter`, quoted links, no empty keys) and heading `# <name>`.
- Produces `context.ts` as declared. `lastNpcs` come from `previous.fm["bts-npcs"]` via `linkName` matched to `base.npcs` by note name or path. `creatures`: every indexed note with `statblock` true, `"true"` or `"inline"`, or `bts-type: creature`. `encounters`: indexed notes of the campaign with `bts-type: encounter` (use `resolveCampaign`); `sessionPath` resolved from `bts-session` link against `base.sessions`. `encounterFolder`: most common directory of the campaign's encounter notes, else `<campaign folder>/encounters`.
- Produces `plan.ts` as declared: `buildPrepChangeSet`. Per step: strong start via `appendToSection(t, "Strong start", lines, "Scenes")`; threads, npcs, places, encounters via `patchFrontmatter` `addToList` on `bts-threads`, `bts-npcs`, `bts-locations`, `bts-encounters`; scenes bullets under `Scenes` (before `Secrets and clues`); new secrets via `addSecrets` (id null so ids are generated); new NPC and location notes via `newNote` in `ctx.folders.npc` and `ctx.folders.location`; new encounter notes at `uniquePath(encounterFolder, name, taken)` with `bts-session` set; linked encounters get `bts-session` only when it is empty or points elsewhere (the draft listing the path is the DM's confirmation). Rating: if `opts.builder.rate` returns a rating, write `bts-difficulty`, `bts-xp`, `bts-party-level` it supplies and push its `warnings` onto `notes`; the DM's own `difficulty` is used when no rating. When any step is complete and the session status is `planned` (or the session is new), set `bts-status: prepped`; never touch a `played` session's status. Always add completed ids to `bts-steps-done`. When `draft.sessionPath` is null, create the session as post-session does (number `createSessionNumber ?? last + 1`, `fc-date` from the previous session's `fc-end` then `fc-date`).

- [ ] Write failing tests with `InMemoryVault` and the template vault's Session 2 text: strong start replaces the template placeholder and is inserted before Scenes when missing; scenes bullet placeholder replaced; second plan on the applied result is empty (idempotent); new secret gets `- [ ] text ^s-xxxxxx`; template placeholder secret replaced; CRLF note keeps CRLF; callout missing adds a foldable callout; npcs/places add links and notes with `bts-campaign`; `bts-status` becomes `prepped` for planned and stays `played`; new session path; `bts-steps-done` has only completed ids.
- [ ] Encounter tests: the written block parses with `yaml` (extract the fenced body) to `{name, creatures: [{ "4": "Road Bandit" }...]}`; a name `Goblin, Boss: "Skab"` yields one creature; the written note passes `validateNote` with no issues; link existing sets only `bts-session`; rating from a fake builder writes `bts-difficulty`, `bts-xp`, `bts-party-level` and surfaces warnings; manual builder writes no `bts-xp`.
- [ ] Context tests on the template vault tree (read `template-vault` with `NodeFsVault`, build the index with `buildNoteIndex`): previous is Session 1 for Session 2, `lastNpcs`, `threads` order, `seeds` from Session 2's Scenes (3 bullets), `carried` is empty for the template, `creatures` includes Road Bandit and Marsh Hound, `encounters` includes Ambush at the Ford with session path Session 1.
- [ ] Implement until green; commit in two or three Conventional Commits.

## Task B: UI, wiring, styles

**Files:** Create `src/ui/pre-session/prep-modal.ts`, `src/ui/pre-session/steps/{index,types,brief,strong-start,threads,scenes,secrets,npcs,places,encounters}.ts`. Modify `src/ui/post-session/steps/form-kit.ts` (additive), `src/main.ts` (minimal), `styles.css` (append a `.bts-prep` block, reuse `.bts-walk` classes). Tests: `tests/pre-session/{prep-modal,plugin-commands}.test.ts` using `tests/mocks/obsidian.ts` (extend the mock only if needed, additively).

**Interfaces:**
- Consumes the committed stubs and `loadPrepContext` / `buildPrepChangeSet` (mock them with `vi.mock` until task A2 lands; the real ones replace the mocks only if you choose, the tests must pass either way).
- `form-kit.ts`: `textArea(el, env, o)` takes `env: Pick<StepEnv, "ctx" | "provider" | "session">`, accepts `o.context?: DraftRequest["context"]`, passes it in the provider request, and returns `HTMLTextAreaElement`. Existing behaviour and tests unchanged.
- `PrepStepEnv` in `steps/types.ts`: `{ prep: PrepContext; ctx: CampaignContext; provider: DraftProvider; builder: EncounterBuilder; draft: PrepDraft; session: SessionRef | null; set<K extends PrepDraftKey>(key: K, value: PrepDraft[K] | undefined): void }`. `PrepStepRender = (el, env) => void`. `FORMS: Record<Exclude<PrepStepId, never>, PrepStepRender>` includes `pre-brief`.
- `PrepModal` options mirror `WalkthroughOptions` plus `index: () => NoteEntry[]`, `builder`, `savedDraft: { campaignId; draft: PrepDraft; savedAt }`, `onDraft`, `onApplied`. Entry: session dropdown (reuse `renderPicker` shape from `steps/session-picker.ts` only if its types fit; otherwise a small picker in `prep-modal.ts`), default = lowest-numbered session not `played`; none left or no sessions offers "Create Session N". Reload `PrepContext` when the session changes. The brief step has no Skip button. Review reuses `renderReview`; apply reuses `applyChangeSet`; stale rebuilds the review (copy the post-session behaviour and notices).
- `main.ts`: add settings `lastPreSession: Journal | null` and `preSessionDraft` (defaults null), plugin fields `encounterBuilder` (default `manualEncounterBuilder`) and `setEncounterBuilder`, commands `pre-session` ("Run pre-session walkthrough") and `pre-session-undo` ("Undo last pre-session walkthrough"), methods `runPreSession`, `savePrepDraft`, `undoLastPreSession`. Same notices as post-session. No other change.
- Step forms (each skippable; an untouched step writes nothing; copy is plain, no emoji): `pre-brief` shows previous recap (collapsed), seeds, carried secrets, open threads (touched-last-time marked), last NPCs with status, each with an empty state. `pre-strong-start`: textArea kind `strong-start` with seeds and recap lines as "Use" buttons that append to the box. `pre-threads`: checkbox per thread. `pre-scenes`: existing seeds read-only, one checkbox suggestion per thread picked (`Move on: <name>`), plus a textarea (kind `scene-ideas`), one beat per line. `pre-secrets`: carried secrets read-only, textarea (kind `secret-ideas`) one per line. `pre-npcs` and `pre-places`: checkbox list (last NPCs first) plus `listEditor` for new notes, using `NPC_STATUSES` from `options.ts`. `pre-encounters`: checklist of unlinked encounter notes, a `listEditor` for new encounters (name, notes, difficulty dropdown from the schema's enum with a blank, creature rows with a creature dropdown from `prep.creatures` plus a free-text name and a count), and a "Build with <id>" button shown only when `builder.isAvailable()` that fills a new row from the returned spec.

- [ ] Tests first: command registration and ids; `runPreSession` with no campaign shows the notice; modal opens at step 1 with default session, Back disabled, brief has no Skip; walking Next through to Review calls `buildPrepChangeSet`; Skip clears a step's draft key; strong start text lands in the draft; Apply calls `applyChangeSet` once and `onApplied` with the journal; stale rebuilds; `pre-session-undo` restores through `undoJournal` and keeps the journal for skipped files; builder button hidden for the manual builder and shown for a fake available one; provider button hidden for `noModelProvider`.
- [ ] Implement until green. Keep every file under about 250 lines. Commit per concern.

## Task C: Docs, AGENTS.md, final check (lead)

- [ ] `docs/pre-session.md` user guide (Diataxis how-to; mirror `docs/post-session.md`), an AGENTS.md section "Pre-session walkthrough", full check, gitleaks, review package, S screenshots, draft PR.
