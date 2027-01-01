# Encounter rules

The encounter engine in `src/core/encounters/` rates an encounter against a party. It has no UI and does not import `obsidian`. The encounter builder (#22) and homebrew creature estimates (#21) build on it.

## Attribution

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The XP budget per character and the XP by challenge rating are factual tables from the SRD 5.2.1. The same statement sits in `src/core/encounters/srd.ts` and is returned as `attribution` on every rating. No text from the 2024 Dungeon Master's Guide is used.

## What it computes

`rateEncounter(input, options)` never throws. It returns the party budget per band, the encounter XP, the band, drivers, warnings and `complete`.

- **Budget.** Each character adds the SRD row for their level (Low, Moderate, High). Levels round down and cap at 20. The party budget is the sum, so a mixed-level party works.
- **Encounter XP.** Per creature: its `xp` when present, else the XP for its `cr`, times its count. CR 0 counts 10 XP unless `xp` says otherwise, with a warning. A creature with no readable CR counts 0 and makes the rating incomplete.
- **Band.** The lowest band whose party budget covers the XP (the SRD says to spend a budget "without going over"). Under half of Low is `trivial`, which is an engine rule and not in the SRD. Over High is `beyond-high`. No XP or no party is `unrated`.
- **Drivers.** What shapes the rating, each with a reason and its numbers: XP against the budget, more than two creatures per character, a creature whose CR is above the party level, more than three stat blocks, a crowd of CR 0 creatures, an encounter under budget, a wide party level spread, an estimated CR, and any extra XP. A driver says whether it comes from the SRD or from the engine.

`beyond-high` writes `high` to `bts-difficulty`, and `unrated` writes nothing, because the schema enum is `trivial`, `low`, `moderate`, `high`.

## Input from the vault

- `partyFromIndex(index, options)` reads `bts-type: pc` notes (`name`, `level`), skips retired and dead characters, and can filter by campaign or by name.
- `creatureFromEntry`, `findCreature` and `resolveCreatures` read creature notes (`statblock: true`, `"true"` or `"inline"`, or `bts-type: creature`) for `cr` and `xp`. A reference that matches no note, or more than one, rates as a creature with no CR and warns.

## Extension points

- #21: `CreatureInput.estimate` carries `{ cr, reasoning }` (a number and a list of reasons) for a homebrew creature. It is used only when the creature writes no `cr` and no `xp`, and raises an `estimated-cr` driver. `creatureWithEstimate(entry)` fills it from the note, using `estimateHomebrewCr` (see below).
- #22: `EncounterInput.extras` adds XP for things the SRD table does not cover, and `RateOptions.driverRules` adds drivers of its own.

## Homebrew estimate

`estimateHomebrewCr(frontmatter)` in `src/core/encounters/estimate/` estimates a challenge rating for a creature note with no published CR. It reads Fantasy Statblocks frontmatter (`hp`, `ac`, `damage_resistances`, `damage_immunities`, `damage_vulnerabilities`, `traits`, `actions`, `bonus_actions`, `legendary_actions`, `lair_actions`) and never throws. Missing fields are tolerated and listed as assumptions.

It returns `defensiveCr`, `offensiveCr`, the combined `cr` (their mean, snapped to the CR ladder), an optional `lairCr` and a `reasoning` list. Each item has an `id`, a plain-language `reason` and its `numbers`: effective hit points after resistances, effective armor class against the party, damage per round over three rounds (recharge and limited-use actions timed, legendary actions added), and the attack bonus and save DC against what is typical at that CR. Anything it cannot value (spellcasting, Legendary Resistance, regeneration, Magic Resistance) is listed as not counted. The text sent to the engine starts "Estimated, not published".

The numbers come from the SRD 5.2.1 and nowhere else. The SRD has no creation table, so the per-CR expectations are fitted from its 330 stat blocks (`scripts/srd-fit/`, `src/core/encounters/estimate/tables.ts`). Out of sample the estimate is within one CR step for 89% of them. Read [the evidence](research/2026-12-31-homebrew-cr-evidence.md) for the method, the golden table and the limits.

## Comparison with Initiative Tracker

See [the comparison](research/2026-12-25-encounter-rating-comparison.md).
