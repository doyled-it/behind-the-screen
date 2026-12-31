# Encounter Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live encounter builder that reads difficulty, suggests dials and writes an Initiative Tracker encounter note, from its own command and from the pre-session walkthrough.

**Architecture:** Pure core in `src/core/encounter-builder/` over the existing engine, estimate and edit layer. A thin modal in `src/ui/encounter-builder/`. Small additive changes to the pre-session seam.

**Tech Stack:** TypeScript, Obsidian API, Vitest, the `tests/mocks/obsidian.ts` mock, `yaml`.

**Spec:** `docs/superpowers/specs/2026-12-31-encounter-builder-design.md`. Read it first.

## Global Constraints

- Code in `src/core/` never imports `obsidian`. Core functions never throw on bad input.
- Numbers come from the engine (`src/core/encounters/`) and its SRD 5.2.1 data only. Never write a DMG number or DMG prose. Do not edit the engine or the estimate.
- Do not change the manifest id, existing command ids, existing settings keys, or `schemas/`.
- New ids, exactly: commands `build-encounter` ("Build an encounter") and `encounter-builder-undo` ("Undo last encounter build"); settings `lastEncounterBuild: Journal | null` and `encounterDraft`.
- UI copy in sentence case, plain words. Icons through `setIcon` (Lucide names), never emoji. No em dashes anywhere (code, comments, copy, docs, commits).
- Public repo: no private paths, vault content or credentials.
- TDD: write the failing test, watch it fail, implement. Conventional Commits, each ending `(#22)`. Never push.
- Done for a task means `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run format:check` all pass.

## Review Focus

- A creature name with an apostrophe, parentheses, a colon, a `#` or a bracket must survive the written block as the same name (Task 1).
- No PCs, or PCs without a level: the read says it cannot rate, the dials do not crash, the note has no `bts-difficulty` or `bts-xp` (Tasks 2, 3).
- A blank, zero, negative or huge count stays within 1 to 99 (Task 2).
- A saved build naming a creature that has since been renamed or deleted resumes, warns and does not crash (Tasks 2, 5).
- The session note edited between review and apply: nothing is written over it, the review is rebuilt (Task 5).

---

### Task 1: Block writer and seam additions

**Files:**
- Modify: `src/core/pre-session/encounter-block.ts`, `src/core/pre-session/encounter-builder.ts`, `src/core/pre-session/draft.ts`, `src/core/pre-session/plan.ts`
- Test: `tests/pre-session/encounter-block.test.ts`, `tests/pre-session/plan.test.ts`

**Interfaces (Produces):**
- `BlockCreature { name: string; count: number; xp?: number; hp?: number }`. With `xp` or `hp` the line is `  - 4: {creature: Road Bandit, xp: 25, hp: 14}` (only the keys that are set); otherwise `  - 4: Road Bandit` as today. Same name cleaning and quoting.
- `EncounterNoteOptions.sessionLink` becomes optional; without it there is no `bts-session` line.
- `EncounterSpec.build?: unknown` (opaque to pre-session), `PrepEncounterAnswer.build?: unknown`.
- `EncounterRating` gains `creatures?: BlockCreature[]` and `body?: string`.
- `EncounterBuilder` gains `readonly label?: string`.
- `plan.ts` passes `build` to `rate`, writes `rating?.creatures ?? a.creatures`, `rating?.body ?? a.notes`, and `a.difficulty ?? rating?.difficulty`. Export its `encounterFolder(ctx: CampaignContext): string`.

- [ ] Failing tests: object-form line parsed with `yaml` gives `{ "4": { creature: "Road Bandit", xp: 25, hp: 14 } }`; names `"Bram's Lad (boss)"`, `"Rat: the Big #1 [x]"` round-trip through `yaml` in the object form; `xp: 0` is written; no `sessionLink` gives no `bts-session` and `validateNote` reports no issues; plan uses `rating.creatures` and `rating.body`; a DM difficulty beats the rating's; `rate` receives `build`.
- [ ] Implement, run, commit `feat(encounters): per-creature xp in the block and seam fields (#22)`.

### Task 2: State, catalog and read

**Files:**
- Create: `src/core/encounter-builder/{state,catalog,read}.ts`
- Test: `tests/encounter-builder/{catalog,read}.test.ts`

**Interfaces (Produces):**

```ts
// state.ts
export type Aim = "low" | "moderate" | "high";
export interface MonsterLine { name: string; count: number; cr?: string; hp?: number; inLair?: boolean; lairXp?: number }
export interface PartyPick { name: string; level: unknown; in: boolean; guest?: boolean }
export type Favours = "monsters" | "party" | "both";
export interface Condition { name: string; text?: string; favours: Favours; xp?: number }
export interface BuilderState { name: string; notes: string; sessionPath: string | null; aim: Aim; party: PartyPick[]; monsters: MonsterLine[]; conditions: Condition[] }
export function emptyState(party: PartyPick[], sessionPath: string | null): BuilderState; // aim "high"
export function partyPicks(members: PartyMemberInput[]): PartyPick[];                     // all in
export function clampCount(n: unknown): number;                                           // integer 1..99, else 1
export function addMonster(s: BuilderState, name: string, count?: number): BuilderState;  // same name (case-insensitive) adds to its count

// catalog.ts
export interface CatalogCreature { name: string; path: string; cr?: number; xp?: number; estimate?: HomebrewEstimate; statHp?: number; hpRange?: { min: number; max: number }; lairActions: string[] }
export function creatureCatalog(index: readonly NoteEntry[], campaign: Campaign, campaigns: readonly Campaign[]): CatalogCreature[];
export function findInCatalog(catalog: readonly CatalogCreature[], name: string): CatalogCreature | undefined;

// read.ts
export type XpFrom = "published" | "estimate" | "typed" | "lair" | "unknown";
export interface LineRead { name: string; count: number; cr?: number; xpEach?: number; xpTotal: number; from: XpFrom; statHp?: number; hpEach?: number; creature?: CatalogCreature }
export interface BuildRead { rating: EncounterRating /* engine */; lines: LineRead[]; enemyCount: number; totalHp?: number; target?: { above: number; upTo: number }; offTarget: number }
export function targetWindow(budget: Budget, aim: Aim): { above: number; upTo: number }; // high: (moderate, high]; moderate: (low, moderate]; low: (0, low]
export function readBuild(state: BuilderState, catalog: readonly CatalogCreature[]): BuildRead;
export const BAND_TEXT: Record<Band, { title: string; meaning: string }>;                // beyond-high title "Past High"
```

**Rules:**
- Catalog: notes `creatureFromEntry` accepts, not `bts-type: pc`, and either resolving (`resolveCampaign`) to this campaign or to none. Sorted by name. `estimate` only when the note has neither `cr` nor `xp` (use `estimateHomebrewCr`). `statHp` from a numeric `hp` or the leading number of a string. `hpRange` from `hit_dice` `NdM + K` (or the dice in parentheses in a text `hp`): min `N + K`, max `N*M + K`, min at least 1. `lairActions` are the `lair_actions` entry names (or the string entries).
- XP priority per line: `inLair` with `lairXp` (`from: "lair"`), else published `xp` or `cr`, else the DM's `cr` (`typed`), else the estimate, else `unknown`. A creature not in the catalog keeps its name.
- Rating: `rateEncounter` with party = picks that are `in`; extras from conditions (`kind: "environment"`, `xp` only when the DM typed it, `reasons` saying who it favours and either "Your number: N XP." or "No XP is counted: the SRD gives none."); driver rules `terrain-tilt` (info), `lair` (caution, for `inLair` without `lairXp`), `adjusted-hp` (info). These drivers use `source: "engine"`.
- `offTarget`: 0 inside the window, negative by the XP short of `above + 1`, positive by the XP over `upTo`; 0 and no `target` when there is no party.
- `totalHp` is absent when any line's HP is unknown.

- [ ] Failing tests with arithmetic in comments, party 4 x level 3 (Low 600, Moderate 900, High 1600): Captain 450 + 4 x bandit 25 = 550 gives `low`, `offTarget` -351 with aim high; published `cr` wins over a typed `cr`; a creature without cr or xp gets `from: "estimate"` and the `estimated-cr` driver; typed CR overrides the estimate; lair XP used only with `inLair`; hazard with xp 200 adds to `totalXp` and not `creatureXp`; unknown creature gives `complete: false`; empty party does not throw; catalog excludes another campaign's creature and PCs; `hpRange("2d8 + 2")` is 4 to 18.
- [ ] Implement, run, commit `feat(encounter-builder): state, creature catalog and live read (#22)`.

### Task 3: Dials, output, tracker sync, rating and advisor

**Files:**
- Create: `src/core/encounter-builder/{dials,output,builder-rating,tracker-sync,advisor}.ts`
- Test: `tests/encounter-builder/{dials,output,builder-rating,tracker-sync}.test.ts`

**Interfaces (Produces):**

```ts
// dials.ts
export type DialKind = "numbers" | "hp" | "terrain" | "lair";
export interface Snapshot { totalXp: number; band: Band; enemyCount: number; totalHp?: number }
export interface Dial { id: string; kind: DialKind; title: string; change: string; before: Snapshot; after: Snapshot; driversAdded: string[]; driversCleared: string[]; onTarget: boolean; next: BuilderState }
export function suggestDials(state: BuilderState, catalog: readonly CatalogCreature[], max?: number /* 6 */): Dial[];

// output.ts
export function noteBody(state: BuilderState, read: BuildRead): string;
export function blockCreatures(read: BuildRead): BlockCreature[];
export function noteKeys(read: BuildRead): { difficulty?: NoteDifficulty; xp?: number; partyLevel?: number };
export async function buildEncounterChangeSet(vault: VaultAdapter, ctx: CampaignContext, state: BuilderState, catalog: readonly CatalogCreature[], extraNotes?: string[]): Promise<ChangeSet>;

// builder-rating.ts
export interface BuildMeta { party: PartyPick[]; monsters: MonsterLine[]; conditions: Condition[] }
export function metaOf(state: BuilderState): BuildMeta;
export function specOf(state: BuilderState): EncounterSpec;   // name, notes, creatures {name,count}, build: metaOf(state)
export function stateFromSpec(spec: EncounterSpec, party: PartyPick[]): BuilderState; // unusable `build` is ignored
export function rateSpec(spec: EncounterSpec, party: PartyPick[], catalog: readonly CatalogCreature[]): EncounterRating /* seam */;

// tracker-sync.ts
export function trackerSyncWarning(installed: boolean, settingsText: string | null): string | undefined;

// advisor.ts
export interface EncounterAdvisor { readonly id: string; isAvailable(): boolean; suggest(request: { campaign: string; summary: string }, signal?: AbortSignal): Promise<string[]> }
export const noEncounterAdvisor: EncounterAdvisor; // id "none", unavailable, resolves []
```

**Rules:**
- Dials (spec table). Numbers: +1 and -1 per line with XP (never remove the last line); add up to two catalog creatures not yet in the fight. Under target: only changes that raise XP without passing `upTo`. Over: only changes that lower it. On target: only changes that stay on target. HP: halfway to max (under target), to min (over), both when on target, rounded; a line with an override offers "back to the stat block HP". Terrain: half cover for the monsters when under, for the characters when over, both on target, difficult terrain on target; skip one already present; half cover text says "+2 AC and Dexterity saving throws (SRD 5.2.1)". Lair: for a line with `lairActions`, set `inLair` and `lairXp` to the XP of the next CR up (`CR_LADDER` or `XP_BY_CR` keys), and the reverse when already in the lair; offered whatever the target. Order: on target first, then nearest; take the best of each kind before filling up to `max`. `next` is a copy; `state` is never mutated.
- `noteBody`: the DM's notes (or `<name>.`), then only the sections that apply: `## Estimated challenge` ("- Name: estimated CR n, not published."), `## Terrain and hazards`, `## Lair`. A typed XP reads "your number".
- `noteKeys`: `difficulty` and `xp` (`rating.creatureXp`) only when `rating.complete` and the party is not empty; `partyLevel` when known.
- Change set: new note in `encounterFolder(ctx)` through `uniquePath`; with a session, `bts-session` on the note and the link added to the session's `bts-encounters` with `patchFrontmatter`; `ChangeSet.notes` carries the rating warnings plus `extraNotes`. Label `Encounter: <name>`.
- `rateSpec` returns `difficulty`, `xp`, `partyLevel`, `creatures`, `body`, `warnings` (engine warnings, one line per estimated creature, "not published").
- `trackerSyncWarning`: not installed and no file: "Initiative Tracker is not installed in this vault. The note is still written."; installed with no file or `sync` not true: the message from `checkInitiativeTrackerSettings`; unreadable JSON: "Could not read Initiative Tracker's settings, so its sync setting is unknown."

- [ ] Failing tests: each dial kind's before and after XP and band by hand; no numbers dial passes High when under target; nothing mutates; block and note for a full build parsed with `yaml`, `validateNote` empty; incomplete rating omits `bts-xp` and `bts-difficulty`; session gets the link once (replanning is stable); `specOf` to `rateSpec` gives the same totals as `readBuild`; the four tracker cases.
- [ ] Implement, run, commit `feat(encounter-builder): dials, note output and builder rating (#22)`.

### Task 4: The builder screen and the EncounterBuilder

**Files:**
- Create: `src/ui/encounter-builder/{builder-modal,encounter-builder}.ts` and section files as needed (keep each under about 250 lines)
- Modify: `styles.css` (one `.bts-enc` block)
- Test: `tests/encounter-builder/modal.test.ts`

**Interfaces (Produces):**

```ts
export interface SavedBuild { campaignId: string; state: BuilderState; savedAt: string }
export type BuilderMode =
  | { kind: "write"; vault: WritableVault; savedDraft: SavedBuild | null; onDraft(s: BuilderState | null): Promise<void>; onApplied(j: Journal): Promise<void> }
  | { kind: "return"; onDone(spec: EncounterSpec | null): void };
export interface BuilderModalOptions { app: App; ctx: CampaignContext; index: NoteEntry[]; campaigns: Campaign[]; mode: BuilderMode; trackerWarning?: string; advisor: EncounterAdvisor }
export class EncounterBuilderModal extends Modal
export function createEncounterBuilder(deps: { app: App; index(): NoteEntry[]; campaigns(): Campaign[]; activeCampaign(): Campaign | null; trackerWarning(): Promise<string | undefined>; advisor(): EncounterAdvisor }): EncounterBuilder; // id "behind-the-screen", label "Open encounter builder"
```

**Screen (spec "The screen").** Modal classes `bts-walk bts-enc`; reuse `form-kit.ts` and `renderReview`. Edits re-render the read and dials only, so typing keeps focus; adding or removing a row re-renders that list and moves focus to a sensible control. One `role="status"` line such as "High, 1,100 of 1,600 XP" plus the party-less message "Add a character with a level to get a rating". Band shown in words (colour is never the only signal). Drivers, estimate reasons ("Why this estimate"), party and conditions use `<details>`. Count has minus and plus buttons with accessible names and a number field. Lair switch only for creatures with lair actions, with an XP field. Dial buttons are named "Apply: <title>". The SRD attribution sits in a `<details>`. Footer: Cancel and Review, then Back and Apply (write); Cancel and "Use this encounter" (return, disabled until there is a name and a creature). Return mode hides the session picker. Review and apply follow `PrepModal`: stale files rebuild the review; errors keep the input. Write mode saves the draft on close when it has a name or a monster, offers Resume or Discard, and clears it after apply. Layout: two columns from about 720px of modal width, one column below with the read pinned at the top; 44px targets under `.is-mobile`.

- [ ] Failing tests against the mock: adding two creatures updates the status line; applying a dial changes the count and the status; an estimated creature shows "Estimated" and its reasons; the tracker warning is shown; return mode resolves a spec with `build`, and `null` on close; write mode writes the note and session link through a fake vault and returns a journal; a stale session rebuilds the review without writing; a saved draft with a missing creature resumes with a warning.
- [ ] Implement, run, commit `feat(encounter-builder): builder screen and the pre-session builder (#22)`.

### Task 5: Commands, pre-session wiring and docs

**Files:**
- Modify: `src/main.ts`, `src/ui/pre-session/steps/encounters.ts`, `AGENTS.md`, `README.md` (one line if it lists features)
- Create: `docs/encounter-builder.md`
- Test: `tests/encounter-builder/plugin-commands.test.ts`, `tests/pre-session/{plugin-commands,prep-modal}.test.ts`

**Interfaces:** `plugin.encounterBuilder` is set in `onload` to `createEncounterBuilder(...)`; `plugin.encounterAdvisor` (default `noEncounterAdvisor`) and `setEncounterAdvisor()`. `undoLast` accepts `lastEncounterBuild`. The step button reads `env.builder.label ?? "Build with <id>"`, keeps `build` through `commit`, and the builder's spec keeps its notes.

- [ ] Failing tests: the two commands exist with the exact ids and names; `build-encounter` with no campaign shows the notice and opens the selector; undo removes the note and restores the session; tracker settings are read from `${configDir}/plugins/initiative-tracker/data.json` and never written; the step keeps `build` after editing a count; existing ids and keys unchanged.
- [ ] Implement. Write `docs/encounter-builder.md` (user guide: both entry points, the read, each dial, estimates, hazards and your numbers, lair, the tracker sync warning, that the block's `xp` stays as written if the creature note changes, limits from the spec, prior-art credit, SRD attribution) and a short AGENTS.md section. Run, commit `feat(encounter-builder): commands, pre-session wiring and guide (#22)`.
