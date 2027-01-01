# Homebrew challenge estimate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Estimate the challenge rating of a homebrew Fantasy Statblocks creature, with defensive, offensive, legendary and lair figures and the reasoning shown, and feed it to the encounter engine.

**Architecture:** Pure module `src/core/encounters/estimate/`. A reader turns frontmatter into features, a parser values actions over three rounds, per-CR tables fitted from SRD 5.2.1 stat blocks turn features into CRs, and `estimateHomebrewCr` assembles the result.

**Tech Stack:** TypeScript, Vitest, esbuild (to run the fit script), Python 3 and `pdftotext` (to extract the SRD, run once).

**Spec:** `docs/superpowers/specs/2026-12-31-homebrew-cr-design.md`

## Global Constraints

- Code in `src/core/` never imports `obsidian`. No em dashes anywhere. No DMG number or prose. SRD 5.2.1 attribution (`SRD_ATTRIBUTION` in `src/core/encounters/srd.ts`) wherever fitted numbers appear.
- Never throw on bad input. Do not change `src/main.ts`, `styles.css`, `manifest.json`, settings, `schemas/` or existing command ids.
- Conventional Commits, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Tests first.
- Run `npm run lint`, `typecheck`, `test`, `build`, `format:check` before claiming done.

## Review Focus

- A creature with only `name` and `statblock: true`: result has no CR, says why, never throws.
- `ac` written as `"15 (chain mail)"`, as `"15"`, as an array, or missing.
- Damage defenses written as `"bludgeoning, piercing, and slashing from nonmagical attacks"`, with semicolons, with capital letters, or as an array.
- Attack and save text in both the 2014 and the 2024 wording, and damage with no dice (`Hit: 1 piercing damage`).
- A recharge breath weapon and a multiattack that names an attack the stat block does not list.

## File structure

- `scripts/srd-fit/` (Task 1): `extract.py`, `structure.py` (PDF to `structured.json`), `fit.ts` (Task 3), `README.md`.
- `src/core/encounters/estimate/read.ts`: `parseAc`, `parseDefenses`, `readStatblock`. Task 2.
- `src/core/encounters/estimate/damage.ts`: `parseAction`, `planRounds`, `legendaryDamage`. Task 2.
- `src/core/encounters/estimate/tables.ts` (generated), `curves.ts`: `invert`, `hit`, tables access. Task 3.
- `src/core/encounters/estimate/estimate.ts`, `index.ts`: Task 4.
- `docs/research/2026-12-31-homebrew-cr-evidence.md`, `docs/encounter-rules.md`, `AGENTS.md`: Task 5.
- Tests in `tests/encounters/estimate/`.

### Task 1: SRD extraction scripts

**Files:** Create `scripts/srd-fit/extract.py`, `scripts/srd-fit/structure.py`, `scripts/srd-fit/README.md`.

**Interfaces:** Produces `structured.json`: a list of `{ name, cr, xp, xp_lair, pb, ac, hp, vulnerabilities, resistances, immunities, traits, actions, bonus_actions, reactions, legendary_actions }` (the last five are lists of `{ name, desc }`), one per SRD 5.2.1 stat block (330).

- [ ] Lead has done this in a scratch folder: copy the working scripts in, make paths arguments (`pdf`, `outdir`), and document the download URL and the commands.
- [ ] Run them against the SRD PDF, confirm 330 blocks, commit.

### Task 2: Reader and action parser

**Files:** Create `src/core/encounters/estimate/read.ts`, `damage.ts`; tests `tests/encounters/estimate/read.test.ts`, `damage.test.ts`.

**Interfaces (Produces):**

```ts
export interface ActionEntry { name: string; desc: string }
export type Usage =
  | { kind: "at-will" }
  | { kind: "recharge"; min: number }          // "Recharge 5-6" -> min 5; "Recharge 6" -> 6
  | { kind: "limited"; perDay: number };       // "1/Day", "3/Day", "2/Short Rest"
export interface ParsedAction {
  name: string;
  kind: "attack" | "save" | "other";
  toHit?: number;                // attack bonus
  dc?: number;                   // save DC
  damage: number;                // average damage on a hit, or on a failed save; 0 for "other"
  types: string[];               // lower case damage types found, in order
  usage: Usage;
  area: boolean;                 // save action hitting an area (Cone, Line, Sphere, Cube, Cylinder, Emanation, "each creature")
  cost?: number;                 // legendary cost from "(Costs 2 Actions)" or "(Costs 2 Legendary Actions)", default 1 where used as a legendary entry
}
export function parseAction(entry: ActionEntry): ParsedAction;
export interface RoundPlan {
  rounds: [number, number, number]; // damage each of 3 rounds, all hits assumed
  dpr: number;                      // mean of rounds
  attackDpr: number;                // damage-weighted part from attacks (mean over rounds)
  saveDpr: number;
  toHit?: number;                   // damage-weighted mean attack bonus
  dc?: number;                      // damage-weighted mean save DC
  assumptions: string[];
}
export function planRounds(actions: ActionEntry[]): RoundPlan;
export interface LegendaryDamage { uses: number; perRound: number; chosen: string[]; assumptions: string[] }
export function legendaryDamage(legendary: ActionEntry[], actions: ActionEntry[]): LegendaryDamage;
export interface Defenses { resist: string[]; immune: string[]; vulnerable: string[]; nonmagicalOnly: string[] }
export function parseAc(value: unknown): number | undefined;
export function parseDefenses(resist: unknown, immune: unknown, vulnerable: unknown): Defenses;
```

`planRounds` takes the `actions` list (including the entry named `Multiattack`), not the whole note. `legendaryDamage` reads uses from an entry without a name whose desc contains `Legendary Action Uses: N` or `can take N legendary actions` (default 3, with an assumption), and treats an entry whose desc says it "makes one X attack" or "uses X" as the named action X from `actions`.

- [ ] Write failing tests with these hand-checked cases, then implement until they pass:
  - `parseAction({name:"Bite",desc:"Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 3) piercing damage."})` gives kind attack, toHit 5, damage 9, types `["piercing"]`.
  - The 2024 wording `Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage.` gives toHit 14, damage 18, types `["slashing","fire"]`.
  - `Dexterity Saving Throw: DC 21, each creature in a 60-foot Cone. Failure: 59 (17d6) Fire damage. Success: Half damage.` gives kind save, dc 21, damage 59, area true. The 2014 wording `Each creature in a 60-foot cone must make a DC 21 Dexterity saving throw, taking 59 (17d6) fire damage on a failed save, or half as much damage on a successful one.` gives the same.
  - `Hit: 1 piercing damage` (no dice) gives damage 1. A conditional rider ("plus 2 (1d4) ... if the attack roll had Advantage", "if the target is ...") is not added.
  - Usage from names: `Fire Breath (Recharge 5-6)`, `Fire Breath (Recharge 5–6)` (en dash), `(1/Day)`, `(3/Day)`.
  - `planRounds`: Multiattack "makes two Claw attacks and one Bite attack" with Claw 7 and Bite 9 gives 23 each round; the word forms one to eight and digits are read; "makes three attacks" with no named attack uses the strongest attack and adds the assumption; a named attack the list lacks adds an assumption and is skipped.
  - `planRounds` with a Multiattack of 3 Rend at 18 each (54) and a recharge breath of 59: rounds are `[59, 59 / 3 + 54 * 2 / 3 = 55.67, same]`, so dpr is `(59 + 55.667 + 55.667) / 3 = 56.78` rounded in the test to 2 places. Recharge model: round 1 uses the breath; later rounds use it with probability `(7 - min) / 6`, and the multiattack otherwise. A `limited` action is used in round 1 only, when it beats the multiattack.
  - `legendaryDamage`: uses 3, options Tail Attack (cost 1, 10 damage), Wing Attack (cost 2, 14 damage) gives the best sum within 3 uses: Tail + Wing = 24, `chosen` names both. Costs read from "(Costs 2 Actions)".
  - `parseAc`: `15`, `"15"`, `"15 (chain mail)"`, `[{ac:17,from:"natural"}]`-style arrays (first number), `"fifteen"` and `undefined` give `15,15,15,17,undefined,undefined`.
  - `parseDefenses`: `"fire; bludgeoning, piercing, and slashing from nonmagical attacks"` gives resist `["fire","bludgeoning","piercing","slashing"]` and `nonmagicalOnly` the three physical types. Capital letters, arrays and `""` or non-strings are tolerated and give empty lists.
- [ ] Commit per test group.

### Task 3: Fit, tables, curves

**Files:** Create `scripts/srd-fit/fit.ts`, `src/core/encounters/estimate/curves.ts`, generated `src/core/encounters/estimate/tables.ts`, `docs/research/data/srd-5.2.1-numbers.json`; tests `curves.test.ts`, `tables.test.ts`.

**Interfaces:** Consumes Task 2. Produces:

```ts
export const CR_LADDER: readonly number[];   // 0, 0.125, 0.25, 0.5, 1..30
export interface CrTables { hp: number[]; ac: number[]; toHit: number[]; dc: number[]; dpr: number[] } // one value per CR_LADDER entry
export const TABLES: CrTables;
export const DAMAGE_TYPE_WEIGHTS: Record<string, number>;   // sums to 1
export function invert(table: readonly number[], value: number, log?: boolean): number;  // CR (numeric) whose expectation is value, clamped to the ladder ends
export function valueAt(table: readonly number[], cr: number, log?: boolean): number;
export function hit(bonus: number, ac: number): number;      // clamp((21 + bonus - ac) / 20, 0.05, 0.95)
export function snapToLadder(cr: number): number;
```

`fit.ts` reads `structured.json`, runs Task 2 on each block (DPR from `planRounds` and `legendaryDamage`), takes the median per CR, enforces monotone tables (pooled adjacent violators), interpolates missing CRs (log space for hp and dpr, linear for ac, toHit, dc), computes damage-type weights from the damage types across all SRD actions, and writes `tables.ts` and the numbers dataset. Run with `npx esbuild scripts/srd-fit/fit.ts --bundle --platform=node --format=esm --outfile=<scratch>/fit.mjs && node <scratch>/fit.mjs <structured.json>`.

- [ ] Tests: `invert(valueAt(t, c), ...)` round-trips for every ladder CR; `hit(10, 15)` is `0.8`; `hit(-5, 30)` is `0.05`; `snapToLadder(0.3)` is `0.25`, `(2.4)` is `2`, `(2.6)` is `3`, `(40)` is `30`; every table is non-decreasing (ac, toHit, dc, hp, dpr) and the weights sum to 1.
- [ ] Implement, generate, commit the generated file with the attribution in its header.

### Task 4: Estimator

**Files:** Create `src/core/encounters/estimate/estimate.ts`, `index.ts`; modify `src/core/encounters/index.ts` to export it; tests `estimate.test.ts`, `integration.test.ts`.

**Interfaces:** Consumes Tasks 2 and 3.

```ts
export interface ReasonItem { id: string; label: string; reason: string; numbers: Record<string, number | string> }
export interface HomebrewEstimate {
  cr?: number; defensiveCr?: number; offensiveCr?: number; lairCr?: number;
  reasoning: ReasonItem[]; assumptions: string[];
  estimate?: CrEstimate;          // from ./types; reasoning strings start "Estimated, not published:"
}
export function estimateHomebrewCr(frontmatter: Record<string, unknown>): HomebrewEstimate;
export function creatureWithEstimate(entry: NoteEntry): CreatureInput | undefined; // creatureFromEntry plus estimate when no cr and no xp
```

Reason item ids: `defense-hp`, `defense-ac`, `offense-dpr`, `offense-accuracy`, `legendary`, `lair`, `balance` (gap of 3 or more between halves), `not-counted`, `assumption`. Follow the Method section of the spec exactly.

- [ ] Tests: a hand-computed case with the arithmetic in comments (a creature with hp, ac and one attack, CRs read off `TABLES`); resistance doubling the cap; the empty note gives no CR and one assumption naming what is missing; only defense, only offense; legendary raises offense; lair figure separate; `creatureWithEstimate` leaves a creature with `cr: 3` untouched; through `rateEncounter` the `estimated-cr` driver text carries "Estimated, not published".
- [ ] Implement, commit.

### Task 5: Evidence, golden tests, docs

**Files:** Create `tests/encounters/estimate/golden.test.ts`, `docs/research/2026-12-31-homebrew-cr-evidence.md`; modify `docs/encounter-rules.md`, `AGENTS.md`, `README.md` (attribution line only if the README lists SRD use).

- [ ] Golden table: 20 or more SRD creatures across CR 0 to 20 (listed in the test with published CR, estimate and the accepted tolerance), leave-one-out summary pinned for the whole dataset (share within one ladder step, mean absolute ladder-step error, worst cases listed), lair check against the published XP in lair.
- [ ] Evidence doc: method, data source and extraction counts, fitted tables, in-sample and leave-one-out accuracy, limits (casters, high CR), the full check output.
- [ ] `AGENTS.md`: a short "Homebrew estimate" section. Run the full check once, then request review R.
