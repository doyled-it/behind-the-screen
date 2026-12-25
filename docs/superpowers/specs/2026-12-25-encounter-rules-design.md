# Encounter difficulty engine: design

Issue: doyled-it/behind-the-screen#20 (`encounter-rules`). Builds on the "Encounter balance" goal in `2026-12-24-behind-the-screen-design.md`. Later issues #21 (`homebrew-cr`) and #22 (`encounter-builder`) build on this module.

Status: gate D is **pending the owner**. The owner is away, so each open decision below was settled on the lead's recommendation and is marked "level 1 default, owner to confirm". Work continues on those defaults.

## Intent

A DM wants to know whether an encounter is hard but not overwhelming, and why. Initiative Tracker shows a rating but not its reasons, ignores party shape and creature mix, and reads CR 0 and missing CR as 0 XP without saying so. This module computes the rating ourselves from the 2024 encounter-building guidance and returns the reasons next to the number, so the builder (#22) can show them and suggest dials.

## Goals

- Pure module `src/core/encounters/`: no `obsidian` import, read through the existing note index and `VaultAdapter`.
- Input: a party (from PC notes, or given directly) and creatures (from Fantasy Statblocks creature notes, or given directly).
- Output (`EncounterRating`): the party budget per band, the encounter XP, the band, and a list of drivers. Each driver has a plain-language reason and the numbers behind it.
- Handle fractional CRs, CR 0, missing or unreadable CR, per-creature `xp`, and parties with mixed levels.
- Tested against the SRD's own worked examples (golden tests) and hand-computed cases with their arithmetic recorded.
- A comparison with Initiative Tracker 13.2.1's rating, with a test case for each difference (`docs/research/2026-12-25-encounter-rating-comparison.md`).
- Clean extension points for #21 and #22.

## Non-goals

- No UI, no command, no settings, no writes to notes. `src/main.ts`, settings, `styles.css`, `manifest.json` and `schemas/` are untouched.
- No reading of Initiative Tracker's settings or code. Reimplement nothing from its source (GPL-3.0); the comparison reads it only to document differences.
- No parsing of Initiative Tracker `encounter` blocks. #22 owns that, since it also writes them.
- No CR estimation for homebrew (#21), and no hazard, environment or lair XP model (#22).
- No count multiplier. The 2024 rules have none.

## Licensing (hard rule)

Every rule and number comes from the System Reference Document 5.2.1 (CC-BY-4.0), checked against the SRD PDF itself on 2026-12-25 and not against a third-party port:

- XP Budget per Character table, "Gameplay Toolbox", "Combat Encounters" (document page 202).
- Experience Points by Challenge Rating table, "Monsters" (page 256).
- Worked examples 1 to 3 (page 202) and the "Troubleshooting" guidance (page 203).

Nothing needed is missing from the SRD, so no DMG-only number is used. Prose is not copied. Only the short factual tables and the three example builds are used, and the guidance is paraphrased. The data file carries the SRD's required attribution statement verbatim, and so do `docs/encounter-rules.md` and the README. Per the SRD's legal text, no other attribution to Wizards is added, and the work is described as "compatible with fifth edition" only.

## Rules

**Budget.** Each character adds the table row for their level: Low, Moderate and High XP. The party budget per band is the sum, so mixed levels work by summing each character's own row. Levels are whole numbers 1 to 20. A fractional level is rounded down with a warning, a level above 20 counts as 20 with a warning, and a character with no usable level is left out with a warning.

**Encounter XP.** The sum of each creature's XP times its count, plus any explicit extra XP (#22). A creature's XP comes from, in order: its `xp` (a non-negative number), the XP for its `cr`, the XP for an estimated CR (#21). A CR with no creature XP in the table (for example `0.3`, `-1`, `31`, text) is unreadable and counts as unknown.

**Band (SRD reading).** The SRD treats the budget as a ceiling: "spend as much of your XP budget as you can without going over". So the band is the lowest band whose party budget is at least the encounter XP:

| Encounter XP | Band |
|---|---|
| 0, or no party | `unrated` |
| under half the Low budget | `trivial` |
| up to the Low budget | `low` |
| up to the Moderate budget | `moderate` |
| up to the High budget | `high` |
| over the High budget | `beyond-high` |

The note key `bts-difficulty` takes `trivial`, `low`, `moderate`, `high` (schema unchanged). `beyond-high` maps to `high` and `unrated` to no key (`noteDifficulty` on the result).

Golden check: SRD example 2 builds a Moderate encounter of 1,100 XP against a budget of 1,125. Taking the ceiling as the SRD does gives Moderate. A floor reading (the highest band whose budget is at or below the XP) gives Low, which contradicts the example. That is the main difference from Initiative Tracker (see the comparison note).

**Drivers.** All come from the SRD "Troubleshooting" and "Combat Encounter Difficulty" text unless marked `engine`.

| Id | Fires when | Reasoning and numbers |
|---|---|---|
| `xp-vs-budget` | always, with a party | total XP, the three budgets, share of each, XP to the next band |
| `many-creatures` | more than two creatures per character | creature count, party size, limit; sharper when any character is level 1 or 2; number of creatures at CR 1/4 or below |
| `powerful-creature` | a creature's CR is above the party level | which creatures, their CR, the party level, how many characters sit below that CR; shown as info when only a lower-level character is below it |
| `stat-block-count` | more than three distinct stat blocks | the count and names |
| `cr-zero-crowd` (`engine`) | more CR 0 creatures than characters | count, party size; the SRD says CR 0 should be used sparingly and suggests swarms |
| `under-budget` (`engine`) | in the `trivial` band | XP as a share of the Low budget |
| `party-spread` | characters differ in level | lowest, highest, mean and the party level used |
| `estimated-cr` | a creature uses an estimate (#21) | which creatures, their CR, the estimate's own reasoning verbatim |
| `extra` | an extra is supplied (#22) | its label, kind, XP and reasons |

The party level for CR comparison is the mean level rounded down. Each driver has `id`, `severity` (`info`, `caution`, `warning`), `summary`, `reason`, `numbers`, `source` (`srd` with a section name, or `engine`), optional `creatures` (names) and a `dial` hint (`creature-count`, `creature-cr`, `stat-blocks`, `xp`) for #22.

Data problems are `warnings` with codes (`missing-cr`, `unreadable-cr`, `no-party`, `pc-no-level`, `level-adjusted`, `cr-zero-xp-assumed`, `unresolved-creature`), not drivers. `complete` is false when any creature's XP is unknown, and the band is then a lower bound.

## Vault input

- `partyFromIndex(index, options)`: notes with `bts-type: pc`, optionally limited to one campaign by the existing `resolveCampaign` rule, excluding `bts-status` of `retired` or `dead`, optionally limited to named characters. Reads `level` (a number, or a numeric string). Initiative Tracker's `name` key names the character, with the note title as fallback.
- `creatureFromEntry(entry)`: a note with `statblock` of `true`, `"true"` or `"inline"` (or `bts-type: creature`). Reads `name`, `cr` (number or string such as `"1/4"`) and `xp`. `findCreature(index, name)` resolves a name or link to an entry, with an `unresolved-creature` warning when it cannot.

## Extension points (named in the note to level 1)

- **#21:** `CrEstimate { cr; reasoning: string[] }` on a creature input. When a creature has no `cr` or `xp`, the engine uses the estimate's CR and surfaces its reasoning in the `estimated-cr` driver.
- **#22:** `extras: EncounterExtra[]` (`{ id, label, kind: hazard | environment | lair | other, xp?, reasons? }`) adds explicit XP and a driver, and `options.driverRules: DriverRule[]` (`(context) => Driver[]`) lets the builder add its own drivers over the same context (party, rated creatures, total, band). The SRD gives no XP for hazards, so none is invented.

## Approaches considered

1. **Ceiling band with an engine-defined `trivial` floor (chosen).** Follows the SRD's own examples. Costs one non-SRD heuristic (half the Low budget), labelled as ours.
2. **Floor band, as Initiative Tracker does.** Simple and familiar, but contradicts SRD example 2 and rates a built Low encounter as Trivial.
3. **Ceiling band with no trivial band.** Pure SRD, but a single CR 0 creature against a level 20 party would read "Low".

## Owner decisions (level 1 default, owner to confirm)

1. Band meaning: ceiling, as above, with `trivial` under half the Low budget. Recommended because it matches the SRD examples.
2. CR 0 with no `xp`: 10 XP, with a `cr-zero-xp-assumed` warning. The SRD table says "0 or 10"; 27 of the 30 CR 0 stat blocks in the SRD say 10. Initiative Tracker uses 0. An explicit `xp` always wins.
3. Party level for CR comparison and mixed parties: mean rounded down; the budget sums each character.
4. Missing or unreadable CR counts 0 XP, sets `complete: false`, and warns. It is never silent.
5. `beyond-high` maps to `high` in `bts-difficulty`.
6. Retired and dead characters are not in the party.
7. Non-SRD heuristics are `engine` drivers: the half-Low `trivial` line and the CR 0 crowd limit (more than the party size).

## Testing

TDD with Vitest in `tests/encounters/`: the two SRD tables checked cell by cell against the SRD text; SRD examples 1 to 3 as golden tests; hand-computed cases with arithmetic in comments; the SRD "single monster at CR equal to level" guideline recorded level by level (it holds for most levels and the test states which); driver thresholds at the boundary; CR parsing edge cases; vault input through `InMemoryVault` and `NodeFsVault` on `template-vault/`; one test per Initiative Tracker difference. Full check before the review gate: lint, typecheck, test, build, format check.

## Stress test

Review: Self-review by the proposer, because the owner is away and no fresh agent was launched for a design this small.

Strongest form: rate by the SRD's ceiling reading so the engine agrees with the SRD's own examples, and explain every rating through drivers that each carry numbers.

Challenges:

1. The `trivial` line at half the Low budget is not in the SRD. It stays because without it a CR 0 creature against a level 20 party reads "Low". It is an exported constant, labelled `engine`, and the band underneath is still the SRD ceiling.
2. A mean-rounded-down party level can hide a weak character. The `powerful-creature` driver counts the characters below each creature's CR, so a level 2 character in a level 5 party still shows up.
3. CR 0 at 10 XP overstates the 3 of 30 SRD CR 0 stat blocks that are worth 0. The warning says so, and an explicit `xp` wins.
4. Initiative Tracker users may compare ratings and see a different band. The comparison note exists to explain that, with the SRD example that shows which reading is the SRD's.

Concessions: the CR 0 crowd limit and the `trivial` line are judgment calls. Both are listed for the owner. The recommendation stands.
