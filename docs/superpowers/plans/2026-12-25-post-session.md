# Post-session walkthrough Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A skippable step-by-step modal that captures a played session, shows every change as a diff, applies it once, and can undo it.

**Architecture:** Pure `src/core/edit/` helpers (frontmatter patch, callout sections, links, ChangeSet) and `src/core/post-session/` logic (context, draft, planner). A thin `src/ui/post-session/` modal collects a serialisable `Draft`, asks the planner for a `ChangeSet`, and applies it through a `WritableVault`.

**Tech Stack:** TypeScript, Obsidian API, `yaml` (already a dependency), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-post-session-design.md`

## Global Constraints

- `src/core/**` never imports `obsidian`. Read through `VaultAdapter`; write through `WritableVault` (task 3).
- Write tests first (red, green, refactor). No em dashes anywhere. Conventional Commits. Do not push.
- Do not change the manifest id, `activeCampaignId`, the `select-campaign` command id, or anything in `schemas/`. Never hard-code the config folder.
- Writes follow the vault standard: links `"[[Name]]"`, dates `"YYYY-MM-DD"` quoted, omit empty keys, GM text only inside a `bts-gm` callout, recap in the open.
- Every note the planner writes must pass `validateNote` with no `error` issues (tests assert it).
- Tests use `InMemoryVault`, `NodeFsVault`, and `tests/mocks/obsidian.ts` (extend it, do not replace it).
- Step ids: `post-when`, `post-log`, `post-secrets`, `post-npcs`, `post-threads`, `post-loot`, `post-places`, `post-next`.

## Review Focus

- A no-op frontmatter or body edit of every `template-vault` note must return the text byte-identical (task 1, 2).
- CRLF notes, and notes with no trailing newline, keep their line endings (task 1, 2).
- A session with no `bts-gm` callout, or a callout missing `## Log` / `## Secrets and clues`: sections are added, nothing else moves (task 2).
- A secret task with no block id: shown, tickable by line, given a new `^s-xxxxxx` id when carried forward (task 2, 5).
- Two campaigns in one vault with same-named `Session 1`: links use the path form, and the planner touches only the chosen campaign's notes (task 1, 5).
- A note edited between preview and apply: nothing is written, the stale paths are returned (task 3).
- Campaign with no sessions, no PCs, no NPCs: planner and modal give clear empty states (tasks 4, 5, 6).

---

### Task 1: Frontmatter patch and links

**Files:**

- Create: `src/core/edit/frontmatter-edit.ts`, `src/core/edit/links.ts`
- Test: `tests/edit/frontmatter-edit.test.ts`, `tests/edit/links.test.ts`

**Interfaces:**

- Produces:
  - `type FmValue = string | number | boolean`
  - `interface FmPatch { set?: Record<string, FmValue>; addToList?: Record<string, string[]>; remove?: string[] }`
  - `patchFrontmatter(text: string, patch: FmPatch): string`. Edits the YAML through `yaml`'s `parseDocument` (version 1.1) so untouched lines stay as written. Strings that start with `[[` or match `^\d{4}-\d{2}-\d{2}$` are written double-quoted; other strings plain unless YAML needs quotes. `addToList` appends items not already present (compare after stripping quotes and `[[ ]]`, case-insensitive), creates the key if missing, turns a scalar into a list. A key set to `""` or `[]` is removed. A note with no frontmatter gets a new block. CRLF input gives CRLF output. Never throws; on an unparseable block returns the text unchanged.
  - `linkFor(path: string, allPaths: readonly string[]): string`: returns `[[Name]]` when the file name (without `.md`) is unique among `allPaths`, else `[[folder/Name]]` (path without `.md`).
  - `quoteLink(link: string): string`: `"[[Name]]"` for frontmatter.
  - `linkName(value: unknown): string | null`: the target text of a link value (`"[[A|b]]"` gives `A`; nested-array form from unquoted YAML handled as in `src/core/campaigns.ts`).

- [ ] **Step 1: Write failing tests** for: set a key on `template-vault/campaigns/salt-road/sessions/Session 2.md` text and read it back with `parseNote`; `set` of `"bts-played": "2026-12-25"` emits `bts-played: "2026-12-25"`; `addToList` dedupes `"[[Maro Pell]]"` and appends `"[[Hedda Crane]]"`, leaving all other lines identical (compare line by line); creating a missing list key; `remove`; CRLF preserved; no-frontmatter note; no-op patch (`{}`) returns every `template-vault` note byte-identical (read the files with `node:fs`); `linkFor` unique vs duplicate names (two `Session 1.md` in different campaigns); `linkName` cases.
- [ ] **Step 2: Run** `npx vitest run tests/edit` and confirm the failures.
- [ ] **Step 3: Implement** both files to the signatures above. Reuse `parseNote`'s `BLOCK` regex idea but export nothing from `frontmatter.ts` unless needed; if you must share it, export it without changing behaviour.
- [ ] **Step 4: Run** `npx vitest run tests/edit` until green, then `npm run lint && npm run typecheck`.
- [ ] **Step 5: Commit** `feat(edit): frontmatter patch and link helpers (#11)`.

### Task 2: Callout sections and secrets

**Files:**

- Create: `src/core/edit/callout.ts`
- Test: `tests/edit/callout.test.ts`

**Interfaces:**

- Consumes: nothing.
- Produces (all operate on the full note text, keep EOLs and everything not named):
  - `appendToSection(text: string, heading: string, lines: string[]): string`: appends `lines` under `## <heading>` inside the first `bts-gm` callout (each line prefixed `> `, a blank `>` line before a new paragraph). Creates the heading, and the callout (`> [!bts-gm]- GM notes`, at the end of the note), if missing. Replaces the section's content when it is only a placeholder (`<...>` or `Not yet played.`). Skips a line already present in that section (exact, trimmed), which makes a repeat run idempotent.
  - `setOpenSection(text: string, heading: string, body: string): string`: same for a top-level `## <heading>` section (used for `Recap`): replaces a placeholder, else appends a paragraph (idempotent on exact repeat).
  - `interface Secret { id: string | null; text: string; done: boolean; line: number }`
  - `listSecrets(text: string): Secret[]`: tasks under `## Secrets and clues` in the callout, parsing `> - [ ] text ^s-1a2b3c`.
  - `tickSecrets(text: string, ids: string[], lines?: number[]): string`: sets `[x]` by block id (or by line number for id-less tasks).
  - `addSecrets(text: string, secrets: { id: string | null; text: string }[]): string`: adds unchecked tasks to the section, skipping ids already present, assigning `newSecretId` to id-less ones.
  - `newSecretId(taken: ReadonlySet<string>, seed: string): string`: `s-` plus 6 hex chars derived from `seed` (deterministic, no `Math.random`), not in `taken`.

- [ ] **Step 1: Write failing tests** against the real `Session 1.md` and `Session 2.md` texts from `template-vault`: `listSecrets` returns ids `s-a1b2c3` (done) and `s-d4e5f6`; `tickSecrets` flips only the named line; `addSecrets` into Session 2 text skips existing id `s-7a8b9c` and appends a new one; `appendToSection(text, "Log", ["x"])` replaces `Not yet played.` in Session 2; a second identical call changes nothing; a note with no callout gets one; CRLF kept; `setOpenSection(text, "Recap", ...)` replaces `Not yet played.`; a secret without an id is listed with `id: null`.
- [ ] **Step 2: Run** `npx vitest run tests/edit/callout.test.ts`, confirm failures.
- [ ] **Step 3: Implement** `callout.ts` line-based: find the callout as the run of lines starting `>` after a `> [!bts-gm]` line; sections are `> ## Heading` lines inside it.
- [ ] **Step 4: Run** the tests green, plus lint and typecheck.
- [ ] **Step 5: Commit** `feat(edit): bts-gm callout sections and secret tasks (#11)`.

### Task 3: ChangeSet, apply, undo, WritableVault

**Files:**

- Create: `src/core/edit/writable-vault.ts`, `src/core/edit/changes.ts`, `tests/helpers/in-memory-writable-vault.ts`
- Test: `tests/edit/changes.test.ts`

**Interfaces:**

- Produces:
  - `interface WritableVault extends VaultAdapter { create(path: string, text: string): Promise<void>; modify(path: string, expectedBefore: string, after: string): Promise<void>; remove(path: string): Promise<void> }`. `create` rejects when the path exists. `modify` rejects when the current text differs from `expectedBefore`.
  - `interface FileChange { path: string; kind: "create" | "modify"; before?: string; after: string }`
  - `interface ChangeSet { label: string; changes: FileChange[]; notes: string[] }` (`notes` are plain-language warnings for the review screen).
  - `type DiffLine = { op: "same" | "add" | "del"; text: string }`; `lineDiff(before: string, after: string): DiffLine[]` (line LCS; `before` empty for a create).
  - `summarise(set: ChangeSet): { created: number; modified: number }`
  - `interface JournalFile { path: string; kind: "create" | "modify"; before?: string; after: string }`; `interface Journal { at: string; label: string; files: JournalFile[] }`
  - `findStale(vault: WritableVault, set: ChangeSet): Promise<string[]>`: paths whose current text is not `before`, or that exist when `kind` is `create`.
  - `applyChangeSet(vault: WritableVault, set: ChangeSet, now?: () => Date): Promise<{ ok: true; journal: Journal } | { ok: false; stale: string[] }>`: nothing is written when any path is stale.
  - `undoJournal(vault: WritableVault, journal: Journal): Promise<{ restored: string[]; skipped: string[] }>`: restores `before` or removes created files, only where the current text equals the journal's `after`.
  - Test helper `InMemoryWritableVault` in `tests/helpers/` extending the `InMemoryVault` behaviour with the three write methods, and a `snapshot(): Record<string, string>`.

- [ ] **Step 1: Write failing tests**: `lineDiff` for add, delete, replace, identical; apply writes creates and modifies and returns a journal; apply with one stale file writes nothing and lists it; apply with a create onto an existing path is stale; undo restores a modified file and removes a created one; undo skips a file edited after apply and reports it; apply then undo leaves `snapshot()` equal to the start.
- [ ] **Step 2: Run** `npx vitest run tests/edit/changes.test.ts`, confirm failures.
- [ ] **Step 3: Implement** the three files to the signatures. `lineDiff`: plain LCS table, fine for note-sized text.
- [ ] **Step 4: Run** green, lint, typecheck.
- [ ] **Step 5: Commit** `feat(edit): change sets with checked apply and undo (#11)`.

### Task 4: Campaign context, draft, steps, AI seam

**Files:**

- Create: `src/core/post-session/context.ts`, `pick-session.ts`, `draft.ts`, `steps.ts`, `draft-provider.ts`
- Test: `tests/post-session/context.test.ts`, `pick-session.test.ts`, `steps.test.ts`, `draft-provider.test.ts`

**Interfaces:**

- Consumes: `NoteEntry`, `buildNoteIndex` (`src/core/note-index.ts`), `Campaign`, `resolveCampaign`, `findCampaigns` (`src/core/campaigns.ts`), `VaultAdapter`.
- Produces:
  - `interface NoteRef { path: string; name: string; fm: Record<string, unknown> }`
  - `interface SessionRef extends NoteRef { number: number; status: "planned" | "prepped" | "played" | undefined }`
  - `interface CampaignContext { campaign: Campaign; allPaths: string[]; sessions: SessionRef[]; pcs: NoteRef[]; npcs: NoteRef[]; threads: NoteRef[]; loot: NoteRef[]; locations: NoteRef[]; folders: Record<"session" | "npc" | "thread" | "loot" | "location" | "event", string> }`. `sessions` sorted by `number`. `folders` is the most common directory of existing notes of that type in the campaign, else `<campaign.folder>/sessions|npcs|threads|loot|locations|events`.
  - `buildContext(index: readonly NoteEntry[], campaign: Campaign, campaigns: readonly Campaign[]): CampaignContext` (pure; uses `resolveCampaign` so another campaign's notes are excluded).
  - `defaultSession(ctx): SessionRef | null`: lowest-numbered session not `played`, else the latest played, else null. `nextSession(ctx, current): SessionRef | null`: the lowest number above `current.number`.
  - `type StepId = "post-when" | "post-log" | "post-secrets" | "post-npcs" | "post-threads" | "post-loot" | "post-places" | "post-next"`; `STEPS: { id: StepId; title: string; help: string; icon: string }[]` in spec order (`help` is the one-line "what this writes" text; `icon` is a lucide name).
  - `interface Draft` exactly as: `{ sessionPath: string | null; createSessionNumber?: number; when?: { played: string; attendees: string[]; fcDate?: string; fcEnd?: string; events: { name: string; date: string; description?: string }[] }; log?: { gm: string; recap: string }; secrets?: { revealed: string[]; carry: string[] }; npcs?: { updates: { path: string; status?: string; location?: string; note?: string }[]; added: { name: string; role?: string; status?: string }[] }; threads?: { updates: { path: string; action: "advance" | "resolve" | "dormant" | "reopen"; note?: string }[]; added: { name: string; kind: string }[] }; loot?: { added: { name: string; holder?: string; value?: string; rarity?: string; description?: string }[]; updates: { path: string; holder?: string; status?: string }[] }; places?: { visited: string[]; added: { name: string; parent?: string; kind?: string }[] }; next?: { seeds: string[]; createNext: boolean } }`. Paths are vault paths. A key is present only when the DM entered something in that step.
  - `emptyDraft(sessionPath: string | null): Draft`; `completedSteps(d: Draft): StepId[]` (present keys, spec order).
  - AI seam exactly as in the spec: `DraftKind`, `DraftRequest`, `DraftProvider`, `noModelProvider`.

- [ ] **Step 1: Write failing tests**: `buildContext` on `template-vault` files (read via `NodeFsVault` and `buildNoteIndex`) gives 2 sessions, 2 PCs, 3 NPCs, 3 threads, 2 loot, 3 locations, folders ending `/sessions`, etc.; on `fixtures/vaults/multi-campaign` each campaign sees only its own sessions; `defaultSession` and `nextSession` for planned/prepped/played mixes, none, and all played; `STEPS` ids and order; `completedSteps`; `noModelProvider` has id `none`, `isAvailable()` false, `draft` resolves null.
- [ ] **Step 2: Run** `npx vitest run tests/post-session`, confirm failures.
- [ ] **Step 3: Implement** the five files.
- [ ] **Step 4: Run** green, lint, typecheck.
- [ ] **Step 5: Commit** `feat(post-session): campaign context, draft model and AI seam (#11)`.

### Task 5: Planner

**Files:**

- Create: `src/core/post-session/plan.ts`, `src/core/post-session/skeletons.ts`
- Test: `tests/post-session/plan.test.ts`

**Interfaces:**

- Consumes: everything from tasks 1 to 4.
- Produces:
  - `buildChangeSet(vault: VaultAdapter, ctx: CampaignContext, draft: Draft): Promise<ChangeSet>`. Reads the notes it must edit through `vault`, applies each present step in spec order, merges edits to the same file into one `FileChange` (so a file appears once), and finishes with `bts-steps-done` (`addToList`) from `completedSteps(draft)`. Label: `Post-session: <session name>`. Returns an empty `changes` list when the draft is empty.
  - `skeletons.ts`: `newNote(type: "npc" | "thread" | "loot" | "location" | "event" | "session", fields: Record<string, string>, campaignLink: string): string`, matching `template-vault/_templates/*.md` (frontmatter keys, `# Name` heading, a one-line body) and `uniquePath(folder: string, name: string, taken: ReadonlySet<string>): string` (adds ` 2`, ` 3` on collision).
  - What each step writes: exactly the table in the spec. Selections by path become `linkFor(path, ctx.allPaths)` quoted in frontmatter. Existing list entries are never removed. `post-secrets` carries into `nextSession(ctx, session)` (or the session created by `post-next`); with no next session it adds a note to `ChangeSet.notes`. Dated NPC and thread lines read `Session <n>: <text>`. `post-next` with `createNext` creates the next session from the `session` skeleton (`bts-session` is current plus one, `bts-status: planned`, `fc-date` from this session's `fc-end` else `fc-date`) only when none exists.

- [ ] **Step 1: Write failing tests**, each over an `InMemoryVault` built from `template-vault` files read from disk, planning against Session 2 unless noted: (a) empty draft gives no changes; (b) `when` sets status played, `bts-played`, `bts-pcs-present`, `fc-date`, `fc-end` and creates an event note with `fc-date`; (c) `log` replaces the `Not yet played.` placeholders; (d) `secrets` ticks `s-7a8b9c` and carries `s-0d1e2f` into a created Session 3; (e) `npcs` update on `Maro Pell` sets `bts-status`, appends `Session 2: ...` and sets nothing twice on a rerun (apply the change set to an `InMemoryWritableVault`, plan again, expect zero changes); (f) `threads` resolve adds `bts-closed`; (g) `loot` new item creates a note with `bts-found`; (h) `places` adds to `bts-locations` and creates a location note; (i) every created and modified note passes `validateNote` with no errors; (j) a multi-campaign fixture: planning in one campaign never touches the other's paths and links use the path form; (k) `bts-steps-done` lists exactly the present steps; (l) a session with no callout; (m) unrevealed secret with no id gets an id when carried.
- [ ] **Step 2: Run** `npx vitest run tests/post-session/plan.test.ts`, confirm failures.
- [ ] **Step 3: Implement** one small function per step inside `plan.ts`, each returning edits keyed by path; a single `merge` combines them. If `plan.ts` passes about 400 lines, split the NPC, thread and loot planners into `plan-notes.ts`.
- [ ] **Step 4: Run** green, lint, typecheck.
- [ ] **Step 5: Commit** `feat(post-session): planner that turns answers into a change set (#11)`.

### Task 6: Modal, review view, commands, styles

**Files:**

- Create: `src/ui/post-session/walkthrough-modal.ts`, `src/ui/post-session/review-view.ts`, `src/ui/post-session/obsidian-writable-vault.ts`
- Modify: `src/main.ts` (two commands, `draftProvider`, two settings fields: `lastPostSession: Journal | null`, `postSessionDraft: { campaignId: string; draft: Draft; savedAt: string } | null`), `styles.css` (append a `.bts-walk` block), `tests/mocks/obsidian.ts` (extend as needed: `Setting`, `Platform`, `TFile` write methods)
- Test: `tests/post-session/walkthrough.test.ts`, `tests/post-session/plugin-commands.test.ts`

**Interfaces:**

- Consumes: `buildContext`, `defaultSession`, `STEPS`, `Draft`, `buildChangeSet`, `applyChangeSet`, `undoJournal`, `lineDiff`, `summarise`, `DraftProvider`, `noModelProvider`.
- Produces:
  - Commands `post-session` ("Run post-session walkthrough") and `post-session-undo` ("Undo last post-session walkthrough"). With no active campaign, `post-session` shows a notice and opens the campaign picker.
  - `ObsidianWritableVault implements WritableVault`: `create` via `vault.create` (creating missing folders), `modify` via `vault.process` with the expected-before check inside the callback, `remove` via `fileManager.trashFile`.
  - `class WalkthroughModal extends Modal` taking `{ app, ctx, vault, provider, savedDraft, onDraft(d): Promise<void>, onApplied(journal): Promise<void> }`. UI per the spec's screens: header with step title, "Step n of 9" text and a `<progress>`, body form, footer with Back / Skip / Next, session picker as step 0, review as step 9. Forms use Obsidian `Setting` rows and native checkboxes; icons via `setIcon`; classes under `.bts-walk`; CSS variables only. Untouched step plus Next behaves as Skip. Closing keeps the draft through `onDraft`. "Draft with <provider>" appears on the log, recap, NPC note, thread note and seeds fields only when `provider.isAvailable()`.
  - Styles: footer sticky and always visible, body scrolls, `.is-mobile .bts-walk` raises targets to `var(--input-height)` at least 44px, diff lines have `+`/`-` markers and use `--background-modifier-success` and `--background-modifier-error`.

- [ ] **Step 1: Write failing tests** with the mock: the commands are registered with those ids; `post-session` with no campaign opens the picker and writes nothing; the modal renders step 1 of 9 with Back disabled; Skip moves on and leaves the draft key absent; Next on an untouched step equals Skip; typing into the log field and reaching review calls `buildChangeSet` and renders one diff block per changed file with an include box; unticking a file removes it from what Apply writes; Apply calls `applyChangeSet` and `onApplied` with the journal; a stale result shows a notice and rebuilds the review; the AI button is absent with `noModelProvider` and present with a stub provider; the undo command restores from `lastPostSession`.
- [ ] **Step 2: Run** `npx vitest run tests/post-session`, confirm failures.
- [ ] **Step 3: Implement** the three UI files and the `main.ts` and `styles.css` edits. Keep every decision in core; the modal only wires. Keep `main.ts` changes to the two commands, the provider, and the two settings fields.
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check`.
- [ ] **Step 5: Commit** `feat(post-session): walkthrough modal, review and commands (#11)`.

### Task 7: Docs

**Files:**

- Create: `docs/post-session.md` (user guide: what each step writes, undo, mobile, the AI seam in two lines)
- Modify: `AGENTS.md` (a short "Post-session walkthrough" section: modules, the two commands, step ids, the AI seam, how to test)

- [ ] **Step 1: Write both**, no em dashes, short.
- [ ] **Step 2: Run** `npm run format:check`, commit `docs: post-session guide and agent notes (#11)`.

## Execution order

Tasks 1 to 3 (one worker, edit layer) and task 4 (one worker) run in parallel. Tasks 5 and 6 then run in parallel (task 6 codes against the task 5 signature). Task 7 and the full check are the lead's. R, S, and the draft PR follow.
