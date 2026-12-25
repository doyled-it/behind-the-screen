# Encounter rating: this plugin against Initiative Tracker

Issue #20. This note records where the encounter difficulty engine in `src/core/encounters/` gives a different answer from Initiative Tracker (IT), and why.

## Method

IT was read and run at its pinned version, 13.2.1 (commit `e3b7e08`). Its source was read to document its behaviour, and its two D&D calculators were run on each case below in a scratch directory with a throwaway harness. Nothing from IT was copied into this repository, and nothing here reimplements its code. The IT results are recorded as constants in `tests/encounters/it-comparison.test.ts`, one test per case, next to our own result.

IT has two D&D calculators:

- `dnd5e-55` (`src/utils/rpg-system/dnd5e-55.ts`) uses the 2024 budget. It is the fair comparison.
- `dnd5e` (`src/utils/rpg-system/dnd5e.ts`) uses the 2014 Dungeon Master's Guide method and is IT's default (`rpgSystem: "dnd5e"`, `src/utils/constants.ts:74`). A user who has not changed the setting sees this one.

Our rules and numbers come from the SRD 5.2.1 (CC-BY-4.0). See [docs/encounter-rules.md](../encounter-rules.md) for the attribution and the rules.

## The headline difference: floor against ceiling

Both tools use the same XP budget per character. They read it differently.

IT shows the highest band whose budget is at or below the encounter XP (`findLast(totalXp >= threshold)`, `dnd5e-55.ts:93`). Anything under the Low budget is Trivial. That is a floor reading: you must reach a budget to earn the label.

The SRD says to spend "as much of your XP budget as you can without going over". That is a ceiling reading: an encounter whose XP is up to a budget belongs to that band. Its own Example 2 settles which reading the SRD means. The party is five level 3 characters (Low 750, Moderate 1,125, High 2,000 XP). The encounter is a wight, a warhorse skeleton and six skeletons, worth 1,100 XP. The SRD calls it a Moderate encounter. IT calls it Low, because 1,100 is under 1,125.

We use the ceiling reading. The band is the lowest one whose party budget covers the XP.

## Cases

IT 2024 is `dnd5e-55`. IT 2014 is its default `dnd5e`. "Differs" compares our band with IT 2024, treating our `beyond-high` as High because IT has nothing above High.

| Case | Party | Encounter | XP | IT 2024 | IT 2014 | Ours | Differs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| srd-ex1-rats | 4 x L1 | 6 giant rats (CR 1/8) | 150 | Trivial | Hard | Low | yes |
| srd-ex1-bugbear | 4 x L1 | 1 bugbear warrior (CR 1) | 200 | Low | Medium | Low | no |
| srd-ex2-druids-stirges | 5 x L3 | 2 druids (CR 2), 9 stirges (CR 1/8) | 1,125 | Moderate | Deadly | Moderate | no |
| srd-ex2-wight | 5 x L3 | wight, warhorse skeleton, 6 skeletons | 1,100 | Low | Deadly | Moderate | yes |
| srd-ex3-dragons | 6 x L15 | 2 adult red dragons, 2 fire giants | 46,000 | Moderate | Deadly | High | yes |
| exactly-low | 4 x L3 | 600 XP | 600 | Low | Medium | Low | no |
| over-low-by-one | 4 x L3 | 601 XP | 601 | Low | Medium | Moderate | yes |
| report-twelve-quarter | L3, L3, L4 | 12 CR 1/4 creatures | 600 | Low | Deadly | Moderate | yes |
| report-two-quarter | L3, L3, L4 | 2 CR 1/4 creatures | 100 | Trivial | Trivial | Trivial | no |
| under-low-over-half | 4 x L3 | 400 XP | 400 | Trivial | Easy | Low | yes |
| far-over-high | 4 x L1 | 12 goblins (CR 1/4) | 600 | High | Deadly | Beyond high | no |
| powerful-creature | 4 x L1 | 1 ogre (CR 2) | 450 | High | Deadly | Beyond high | no |
| cr-zero | 4 x L3 | 3 CR 0 creatures | IT 0, ours 30 | Trivial | Trivial | Trivial | no |
| missing-cr | 4 x L3 | 1 creature, no CR | 0 | Trivial | Trivial | Unrated | yes |
| unreadable-cr | 4 x L3 | CR 0.3 | 0 | Trivial | Trivial | Unrated | yes |
| text-cr | 4 x L3 | CR written `2 (450 XP)` | IT 0, ours 450 | Trivial | Trivial | Low | yes |
| fractional-level | 1 x L3.5 | 1 CR 1 creature | 200 | error | Deadly | Moderate | yes |
| level-over-20 | 1 x L25 | 1 CR 10 creature | 5,900 | Trivial | Hard | Low | yes |
| no-party | none | 2 CR 1 creatures | 400 | Trivial | Deadly | Unrated | yes |
| mixed-levels | L1, L5, L20 | 6,950 XP | 6,950 | Low | Medium | Low | no |
| xp-over-cr | 4 x L3 | CR 5 with `xp: 7` | 7 | Trivial | Trivial | Trivial | no |

Where the bands agree on a case, both tools use the same budget numbers. The mixed-level case sums per character in both tools (50 + 500 + 6,400 = 6,950 for Low).

## Differences, grouped

1. **Floor against ceiling.** Six cases above (the three SRD examples, the 601 XP edge, the 12-creature case and the 400 XP case). IT under-rates an encounter by one band whenever the XP falls between two budgets. Of the five SRD worked examples we reproduce, IT matches the SRD in two and contradicts it in three.
2. **No Trivial threshold in the SRD.** Both tools call anything under Low "Trivial". We split it: under half of the Low budget is Trivial and between half and Low is Low. The half-Low line is not in the SRD. It is a labelled engine heuristic, kept in one constant (`TRIVIAL_BELOW_RATIO`) so it is easy to change.
3. **Nothing above High.** IT shows High for any XP over the High budget. We keep the same label for the note field but also report `beyond-high`, so the builder can say the encounter is past the top of the guidance. The two far-over cases show it.
4. **CR 0.** IT's table has CR 0 as 0 XP, so a crowd of CR 0 creatures costs nothing. The SRD's XP table lists "0 or 10". We count 10 when the creature has no `xp` of its own and add a `cr-zero-xp-assumed` warning. A creature with an explicit `xp: 0` counts 0.
5. **Missing, unreadable or text CR.** IT reads `cr.toString()` against a table (`dnd5e-55.ts:64`) and counts 0 for anything it does not recognise, with no message. A CR of `2 (450 XP)` is silently free. We parse that form, count a missing or unreadable CR as 0 XP, warn, and mark the rating `complete: false` so a caller can show that the number is a floor.
6. **Party level.** IT drops a level that is zero or missing, clamps to 1 to 20, and throws on a fractional level such as 3.5 (the threshold table has no entry, so `XP_THRESHOLDS_PER_LEVEL[3.5].low` raises a TypeError in the 2024 calculator). We round down, cap at 20 with a `level-adjusted` warning, and warn on a PC with no level.
7. **No party.** IT shows Trivial. We say the rating is `unrated` and warn.
8. **Reasons.** IT returns a label and a summary of totals. It reports nothing about creature count, a CR above the party level, or a crowd of low-CR creatures. The engine returns drivers with a reason and the numbers behind it, so the builder can show why. The comparison test shows the `many-creatures` and `powerful-creature` drivers on the same input where IT is silent.
9. **IT's default rules.** The 2014 method multiplies XP by a count ladder (the table `[0.5, 1, 1.5, 2, 2.5, 3, 4, 5]`, shifted by party size) and compares against four named levels. It rates the SRD's own Moderate example Deadly (11 creatures for five characters gives x3: 3,375 against 2,000). Users on the default see this, which is one reason to compute our own rating and never read IT's setting.
10. **Friendly creatures.** IT drops a creature marked `friendly` or `player` before rating (`src/encounter/encounter-creatures.ts:10`). Our input has no such flag yet; the builder (#22) will decide what an ally is.

## What this means for the plugin

- Compute difficulty ourselves from the party and creature notes. Do not read IT's difficulty setting or its result.
- Write the per-creature `xp` key the SRD value supports, as the prior-art report recommends. IT reads `xp` first and the CR second, so an explicit value agrees in both tools.
- Expect a user with IT open to see a different band for borderline encounters. The note field can carry ours, and the drivers explain the choice.

## Evidence

Gate G, run on branch `doyled-it/encounter-rules`.

- **Tests.** 278 pass in 15 files (99 existed before this work, 179 are new in `tests/encounters/`): cr 31, creatures 6, drivers 28, golden 26, it-comparison 28, levels 14, party 6, rate 33, srd 5, vault 2.
- **Golden cases.** SRD 5.2.1 Combat Encounters, Worked Examples 1 to 3 (document p.202): four level 1 characters against 6 giant rats (150 XP, Low 200) and a bugbear warrior (200 XP, Low); five level 3 characters against 2 druids and 9 stirges (1,125 XP, Moderate exactly) and a wight, a warhorse skeleton and 6 skeletons (1,100 XP, Moderate); six level 15 characters against 2 adult red dragons and 2 fire giants (46,000 XP, High). Both tables are checked cell by cell against the SRD text (budget p.202, XP by CR p.256). The SRD guideline that one monster of CR equal to level is Low for four characters is tested per level: it holds at level 1 and levels 5 to 20, and fails at levels 2, 3 and 4, so those are asserted as failing.
- **Hand cases.** `rate.test.ts` records the arithmetic beside each case, for example a mixed party of levels 1, 5 and 20 with a budget of 6,950, 14,025 and 23,200, and the band edges at 300, 600, 601, 900, 901, 1,600 and 1,601 XP for four level 3 characters.
- **Initiative Tracker.** The table above, with one test per row in `it-comparison.test.ts`. IT 13.2.1 results were produced by running both of its calculators on every case, in a scratch directory.
- **Review (gate R).** One Opus 4.8 review at medium effort checked every table cell, recomputed every golden and hand case, and checked licensing, attribution, totality and em dashes. One minor finding (the level 3 High budget written as 1,875 here instead of 2,000), fixed in the next commit. No other findings.
- **Checks.** `npm run lint`, `typecheck`, `test`, `build` and `format:check` all exit 0. gitleaks found no leaks across the branch commits.
