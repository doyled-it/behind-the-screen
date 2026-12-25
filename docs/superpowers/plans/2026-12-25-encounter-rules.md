# Encounter difficulty engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pure `src/core/encounters/` module that rates a D&D 2024 encounter (Low, Moderate, High) from party and creature notes and explains what drives the rating.

**Architecture:** Typed data tables from the SRD 5.2.1, a rating function that returns band, budgets, XP and drivers, and two readers that turn indexed vault notes into inputs. No `obsidian` import. Extension points for #21 (`CrEstimate`) and #22 (`extras`, `driverRules`).

**Tech Stack:** TypeScript, Vitest, the existing `NoteEntry` index, `InMemoryVault`, `NodeFsVault`.

**Spec:** `docs/superpowers/specs/2026-12-25-encounter-rules-design.md`

## Global Constraints

- Code in `src/core/` never imports `obsidian`. Read the vault through `NoteEntry` and `VaultAdapter`.
- Numbers come only from SRD 5.2.1 (CC-BY-4.0). The data file carries the SRD's attribution statement verbatim. No DMG or SRD prose is copied beyond the two short tables.
- Do not change the manifest id, settings keys, command ids, `schemas/` or shared files (`src/main.ts`, `styles.css`, `manifest.json`).
- No em dashes in code, comments, docs or commit messages. No private paths or private vault content.
- Write tests first. Conventional Commits. End commit messages with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run format:check` before the review gate.

## Review Focus

- A fractional character level (`3.5`) must not throw; it rounds down with a warning (Task 1, `levels.test.ts`).
- A creature with no CR and no `xp` must not rate silently as 0; the rating is incomplete and warns (Task 2, `rate.test.ts`).
- A party with no usable level gives `unrated`, never a band (Task 2).
- An encounter exactly at a budget edge belongs to that band, not the next one (Task 2).
- A count of `0`, a negative count or `NaN` count must not corrupt the totals (Task 2).

---

### Task 1: SRD data, CR parsing, level normalising

**Files:**
- Create: `src/core/encounters/srd.ts`, `src/core/encounters/cr.ts`, `src/core/encounters/levels.ts`, `src/core/encounters/types.ts`
- Test: `tests/encounters/srd.test.ts`, `tests/encounters/cr.test.ts`, `tests/encounters/levels.test.ts`

**Interfaces:**
- Produces (`srd.ts`): `SRD_ATTRIBUTION: string` (the required statement, verbatim); `XP_BUDGET_PER_CHARACTER: readonly Budget[]` (index 0 is level 1); `XP_BY_CR: ReadonlyArray<readonly [cr: number, xp: number]>`; `CR_ZERO_XP_DEFAULT = 10`; `TRIVIAL_BELOW_RATIO = 0.5`; `budgetForLevel(level: number): Budget`.
- Produces (`cr.ts`): `parseCr(value: unknown): number | undefined` (accepts numbers and strings: `"1/4"`, `"0.25"`, `".5"`, `" 2 "`, `"CR 2"`, `"2 (450 XP)"`; returns a CR present in the XP table, else undefined); `formatCr(cr: number): string` (`0.125` to `"1/8"`); `xpForCr(cr: number): number | undefined`.
- Produces (`levels.ts`): `normalizeLevel(raw: unknown): { level: number; adjusted?: "rounded" | "capped" } | undefined` (numbers and numeric strings; floor; level above 20 is 20, `adjusted: "capped"`; level below 1, NaN or text is undefined).
- Produces (`types.ts`): every exported type in the spec, as named below.

```ts
export interface Budget { low: number; moderate: number; high: number }
export type Band = "unrated" | "trivial" | "low" | "moderate" | "high" | "beyond-high";
export type NoteDifficulty = "trivial" | "low" | "moderate" | "high";
export interface CrEstimate { cr: number; reasoning: string[] }
export interface CreatureInput { name: string; count?: number; cr?: unknown; xp?: unknown; estimate?: CrEstimate; path?: string }
export interface PartyMemberInput { name?: string; level: unknown }
export interface EncounterExtra { id: string; label: string; kind: "hazard" | "environment" | "lair" | "other"; xp?: number; reasons?: string[] }
export interface EncounterInput { party: PartyMemberInput[]; creatures: CreatureInput[]; extras?: EncounterExtra[] }
export type XpSource = "xp" | "cr" | "cr-zero-assumed" | "estimate" | "unknown";
export interface RatedCreature { name: string; count: number; cr?: number; xpEach?: number; xpTotal: number; xpSource: XpSource; path?: string; estimateReasoning?: string[] }
export interface PartyCharacter { name?: string; level: number; budget: Budget }
export interface PartySummary { size: number; levels: number[]; partyLevel?: number; minLevel?: number; maxLevel?: number; budget: Budget; characters: PartyCharacter[] }
export type Severity = "info" | "caution" | "warning";
export type Dial = "creature-count" | "creature-cr" | "stat-blocks" | "xp";
export interface Driver { id: string; severity: Severity; summary: string; reason: string; numbers: Record<string, number | string>; source: "srd" | "engine"; section?: string; creatures?: string[]; dial?: Dial }
export type WarningCode = "no-party" | "pc-no-level" | "level-adjusted" | "missing-cr" | "unreadable-cr" | "cr-zero-xp-assumed" | "bad-count" | "unresolved-creature" | "bad-extra";
export interface RatingWarning { code: WarningCode; message: string; subject?: string }
export interface RatingContext { party: PartySummary; creatures: RatedCreature[]; extras: EncounterExtra[]; creatureXp: number; extraXp: number; totalXp: number; band: Band }
export type DriverRule = (context: RatingContext) => Driver[];
export interface RateOptions { driverRules?: DriverRule[] }
export interface EncounterRating { band: Band; noteDifficulty?: NoteDifficulty; totalXp: number; creatureXp: number; extraXp: number; party: PartySummary; creatures: RatedCreature[]; extras: EncounterExtra[]; nextBand?: Band; xpToNextBand?: number; drivers: Driver[]; warnings: RatingWarning[]; complete: boolean; attribution: string }
```

- [ ] **Step 1: Write failing tests.** `srd.test.ts` holds the SRD budget table as a literal copied from the SRD page 202 (20 rows of Low, Moderate, High) and the XP table from page 256 (CR 0 to 30 plus 1/8, 1/4, 1/2), and asserts the module equals them cell by cell, plus that `SRD_ATTRIBUTION` contains `"System Reference Document 5.2.1"` and `"https://creativecommons.org/licenses/by/4.0/legalcode"`. `cr.test.ts`: `parseCr` of `"1/8"`, `0.125`, `".25"`, `"CR 2"`, `"2 (450 XP)"`, `0`, `"0"`, `30` give the table CRs; `0.3`, `-1`, `31`, `"abc"`, `""`, `undefined`, `null`, `NaN`, `"1/3"` give undefined; `formatCr(0.125)` is `"1/8"`, `formatCr(0)` is `"0"`. `levels.test.ts`: `3` gives `{level:3}`, `"3"` gives `{level:3}`, `3.5` gives `{level:3, adjusted:"rounded"}`, `25` gives `{level:20, adjusted:"capped"}`, and `0`, `-1`, `"x"`, `null`, `NaN` give undefined.
- [ ] **Step 2: Run** `npx vitest run tests/encounters` and confirm they fail (modules missing).
- [ ] **Step 3: Implement** the four files. `parseCr` strips an optional `cr` prefix and any trailing parenthetical, then reads a fraction, decimal or integer, and looks the value up in `XP_BY_CR` with an exact match on the three fractions.
- [ ] **Step 4: Run tests, expect PASS. Commit** `feat(encounters): SRD tables, CR and level parsing (#20)`.

### Task 2: Rating function

**Files:**
- Create: `src/core/encounters/rate.ts`, `src/core/encounters/drivers.ts` (stub: `export function buildDrivers(context: RatingContext): Driver[] { return []; }`), `src/core/encounters/index.ts`
- Test: `tests/encounters/rate.test.ts`, `tests/encounters/golden.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `rateEncounter(input: EncounterInput, options?: RateOptions): EncounterRating`; `bandFor(totalXp: number, budget: Budget, hasParty: boolean): Band`; `noteDifficultyFor(band: Band): NoteDifficulty | undefined` (`beyond-high` to `high`, `unrated` to undefined); `buildDrivers` (filled in Task 3); `index.ts` re-exports the public names.

Rules to implement (each is in the spec): per-character budget summed; levels via `normalizeLevel` with `pc-no-level` and `level-adjusted` warnings; party level is mean of counted levels rounded down; creature XP order is `xp` (finite, at least 0), `cr` via `parseCr`, `estimate.cr`, else unknown; `cr` of 0 with no `xp` is 10 XP with `cr-zero-xp-assumed`; a `cr` present but unreadable is `unreadable-cr`, and absent is `missing-cr`, each unknown and contributing 0; count undefined is 1, a non-negative number is floored, anything else is 1 with `bad-count`; extras add `xp` when finite and at least 0, otherwise `bad-extra` and 0; `complete` is false when any creature is unknown; `bandFor` is `unrated` for zero XP or no party, `trivial` when XP is below `TRIVIAL_BELOW_RATIO` times Low, then `low`, `moderate`, `high` by `totalXp <= budget`, else `beyond-high`; `nextBand` and `xpToNextBand` give the distance to the first budget above the current band (for `beyond-high`, none); drivers are `buildDrivers(context)` followed by each `driverRules` result; `attribution` is `SRD_ATTRIBUTION`.

- [ ] **Step 1: Write failing tests.**
  - `golden.test.ts`, from SRD page 202:
    - Example 1: four level 1 characters, budget Low 200. Bugbear Warrior (CR 1) x1 is 200 XP; Giant Wasp (CR 1/2) x2 is 200; Giant Rat (CR 1/8) x6 is 150. First two are `low` with budget 200; the third is `low` (150 is over half of 200).
    - Example 2: five level 3 characters, Moderate 225 x 5 is 1,125. Druid (CR 2) x2 plus Stirge (CR 1/8) x9 is 900 + 225 = 1,125, `moderate`, `xpToNextBand` is High 2,000 minus 1,125 = 875. Wight (CR 3) + Warhorse Skeleton (CR 1/2) + Skeleton (CR 1/4) x6 is 700 + 100 + 300 = 1,100, `moderate` (low budget is 750).
    - Example 3: six level 15 characters, High 7,800 x 6 is 46,800. Adult Red Dragon (CR 17) x2 plus Fire Giant (CR 9) x2 is 36,000 + 10,000 = 46,000, `high`.
    - Guideline "one monster at CR equal to level is Low for four characters": for levels 1 to 20, one creature of CR = level against four of that level is `low` exactly when its XP is at most 4 x the Low budget. Assert the expected set by hand: it holds for level 1 and for levels 5 to 20 (levels 17, 18 and 19 are exact ties, which count as `low`) and fails for levels 2, 3 and 4 (CR 2 is 450 against 4 x 100 = 400, CR 3 is 700 against 600, CR 4 is 1,100 against 1,000), so those three are `moderate`. Verify each against the SRD tables before writing the literal, and put the arithmetic for the failing levels in comments.
  - `rate.test.ts`: mixed party levels 1, 5, 20 sums to Low 50+500+6,400 = 6,950; exact edge (XP equal to the Moderate budget is `moderate`, one more is `high`); zero XP `unrated`; no party `unrated` with `no-party`; level 3.5 does not throw; CR 0 creature (xp 10, warning); explicit `xp` beats `cr`; unreadable `cr: 0.3` and missing `cr` are incomplete with their codes; counts `0`, `-2`, `NaN`; `estimate` used when no cr or xp, with `xpSource: "estimate"`; extras add XP and `bad-extra` for a negative; `driverRules` output is appended; `noteDifficultyFor` mapping; `beyond-high` has no `nextBand`.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement. Step 4: Run, expect PASS. Commit** `feat(encounters): rate an encounter against the SRD budget (#20)`.

### Task 3: Drivers

**Files:**
- Modify: `src/core/encounters/drivers.ts` (replace the stub)
- Test: `tests/encounters/drivers.test.ts`

**Interfaces:**
- Consumes: `RatingContext`, `Driver`, `formatCr` from Tasks 1 and 2.
- Produces: `buildDrivers(context: RatingContext): Driver[]` in the order listed in the spec table, plus exported constants `CR_ZERO_CROWD_NOTE`, `MANY_CREATURES_PER_CHARACTER = 2`, `MAX_STAT_BLOCKS = 3`.

Behaviour per spec: `xp-vs-budget` (info; numbers `totalXp`, `low`, `moderate`, `high`, shares as whole percent strings, `xpToNextBand` when present); `many-creatures` when creature count (sum of counts) is more than 2 times party size (caution; warning when any character is level 1 or 2; numbers `creatures`, `partySize`, `limit`, `lowCr` for creatures at CR 1/4 or below); `powerful-creature` for each creature with CR above `partyLevel` (warning), and an info version when CR is at or below `partyLevel` but above `minLevel`, with `belowCr` as the count of characters under that CR; `stat-block-count` when distinct names (case-insensitive, trimmed) exceed 3 (caution); `cr-zero-crowd` when count of CR 0 creatures exceeds party size, source `engine` (caution); `under-budget` for band `trivial` (info, `engine`); `party-spread` when min and max level differ (info); `estimated-cr` for creatures with `xpSource: "estimate"` (info, reasoning joined verbatim in `reason`); `extra` for each extra (info). No drivers fire without a party except `estimated-cr` and `extra`. Reasons are plain sentences with the numbers inside them, and no em dashes.

- [ ] **Step 1: Write failing tests** with a small `context(...)` helper built through `rateEncounter` input, one test per driver at its threshold and one just under it: 8 creatures for 4 characters does not fire, 9 does; 3 stat blocks does not fire, 4 does; 4 CR 0 for 4 characters does not fire, 5 does; CR equal to party level does not fire `powerful-creature` as a warning; a level 1 party raises `many-creatures` to `warning`; mixed party (2, 2, 6) with a CR 3 creature gives the info `powerful-creature` with `belowCr` 2.
- [ ] **Step 2: Run, FAIL. Step 3: Implement. Step 4: PASS. Commit** `feat(encounters): rating drivers with reasons (#20)`.

### Task 4: Vault input

**Files:**
- Create: `src/core/encounters/party.ts`, `src/core/encounters/creatures.ts`
- Modify: `src/core/encounters/index.ts` (export them)
- Test: `tests/encounters/party.test.ts`, `tests/encounters/creatures.test.ts`, `tests/encounters/vault.test.ts`

**Interfaces:**
- Consumes: `NoteEntry`, `Campaign`, `resolveCampaign` from `src/core/campaigns.ts`; `buildNoteIndex`; types from Task 1.
- Produces: `partyFromIndex(index: readonly NoteEntry[], options?: { campaign?: Campaign; campaigns?: readonly Campaign[]; names?: readonly string[] }): PartyMemberInput[]` (notes with `bts-type: pc`; skips `bts-status` of `retired` or `dead`; with `campaign` given, keeps notes that `resolveCampaign` (using `campaigns`, or `[campaign]` when absent) maps to it; `names` filters case-insensitively; `name` is the `name` key else the file name without `.md`; `level` is passed through raw so the engine can warn). `creatureFromEntry(entry: NoteEntry): CreatureInput | undefined` (a note whose `statblock` is `true`, `"true"` or `"inline"`, or whose `bts-type` is `creature`; `name` key else file name; passes `cr`, `xp`, `path`). `findCreature(index: readonly NoteEntry[], reference: string): NoteEntry | undefined` (`reference` is a name, a wikilink, or a path; matches the `name` key or file name case-insensitively, then the path tail; returns undefined when zero or more than one match). `resolveCreatures(index, lines: { reference: string; count?: number }[]): { creatures: CreatureInput[]; warnings: RatingWarning[] }` (unresolved references become a creature with no `cr` named as written, plus an `unresolved-creature` warning).

- [ ] **Step 1: Write failing tests**: template-vault Orrin Hask (level 3) and Tamsin Vale are read as the party through `NodeFsVault` and `buildNoteIndex`; Marsh Hound (`cr: 0.25`) resolves and rates 50 XP; a retired PC is skipped; a two-campaign `InMemoryVault` keeps each campaign's party apart; a numeric-string `level: "4"` passes through; wikilink `[[Marsh Hound|hound]]` resolves; an ambiguous name resolves to nothing with a warning; an NPC with `statblock: true` is a creature; a PC with no level reaches the engine and warns `pc-no-level`.
- [ ] **Step 2: Run, FAIL. Step 3: Implement. Step 4: PASS. Commit** `feat(encounters): read party and creatures from vault notes (#20)`.

### Task 5: Initiative Tracker comparison and docs

**Files:**
- Create: `tests/encounters/it-comparison.test.ts`, `docs/research/2026-12-25-encounter-rating-comparison.md`, `docs/encounter-rules.md`
- Modify: `README.md` (attribution paragraph), `AGENTS.md` (an "Encounter rules" section)

- [ ] **Step 1:** Run Initiative Tracker 13.2.1's `dnd5e-55` and `dnd5e` calculators from a scratch checkout (never copied into this repo) on each case, and record the outputs.
- [ ] **Step 2:** One test per difference in `it-comparison.test.ts`: our result asserted, IT's recorded result as a named constant with a comment giving its source line. Differences: floor against ceiling reading (SRD example 2); trivial; CR 0 XP; missing CR silent 0; unreadable CR; fractional level crash; per-character mixed levels (same); level above 20; no party; creature count and CR drivers (IT has none); 2014 multiplier default.
- [ ] **Step 3:** Write the comparison doc (table of cases, IT result, our result, why) and the reference doc with the SRD attribution statement. Run `npm run format:check`.
- [ ] **Step 4: Commit** `docs(encounters): rating comparison and reference (#20)`.

### Task 6: Gates

- [ ] Run lint, typecheck, test, build, format:check; record the output and test counts in the comparison doc's evidence section.
- [ ] Gate R: one Opus 4.8 medium reviewer (nested Orca worker) on a prepared diff package, checking arithmetic and licensing; fix; one Sonnet scoped re-review.
- [ ] Gitleaks, push the branch, open a draft PR with the evidence.
