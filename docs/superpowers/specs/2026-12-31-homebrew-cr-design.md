# Homebrew challenge estimate: design

Issue: doyled-it/behind-the-screen#21 (`homebrew-cr`). Stacked on #20 (`encounter-rules`, draft PR #29). Feeds #22 (`encounter-builder`).

Status: gate D is **pending the owner**, who is away. Every open decision is settled on the lead's recommendation and marked "level 1 default, owner to confirm". Work continues on those defaults.

## Intent

A DM with a homebrew creature and no CR gets a number and the reasons for it. The estimate is flagged as an estimate, feeds the encounter engine through `CreatureInput.estimate`, and shows its arithmetic so the DM can disagree with it.

## Licensing route (hard rule): fitted from SRD stat blocks

I read SRD 5.2.1 (the CC-BY-4.0 PDF) for a "monster statistics by challenge rating" creation table. **It is not there.** The only per-CR data in the SRD is Experience Points by Challenge Rating and Proficiency Bonus by Challenge Rating (document pages 255 and 256). The classic creation table (expected AC, HP, attack bonus, damage per round, save DC by CR) lives in the Dungeon Master's Guide only, so nothing is copied from it and none of its numbers or thresholds are used.

The route is original work from CC-BY data, as the brief allows:

1. Extract the 330 stat blocks in SRD 5.2.1 (monsters and the animals appendix) with their published CR, AC, HP, damage defenses, attacks, saves and legendary actions (`scripts/srd-fit/`).
2. Compute the same features for each block with the estimator's own parser, so the fit and the estimate cannot drift apart.
3. Derive per-CR expectations (HP, AC, attack bonus, save DC, damage per round) as the median of each feature per CR, made monotone by pooled adjacent violators, with missing CRs interpolated in log space. The generated tables live in `src/core/encounters/estimate/tables.ts` with the SRD attribution.
4. Report accuracy honestly: in sample, and leave-one-out (each creature estimated from tables fitted without it). Both are recorded in the PR and in `docs/research/2026-12-31-homebrew-cr-evidence.md`.

The committed dataset holds numbers (name, CR, AC, HP, defenses, parsed damage figures) and our own short notes, and no SRD description text. The scripts regenerate it from the PDF. Attribution is the SRD 5.2.1 statement already used in `srd.ts`, repeated in `tables.ts`, the evidence doc and `docs/encounter-rules.md`.

Limits of this route, stated up front: the SRD is 330 creatures, thin above CR 17 (CR 18, 25 to 29 have no or one block, so those tables are interpolated), and its authors did not design by this method. So the estimate describes "what an SRD creature of this strength looks like", which is the bar a homebrew creature is usually held to, not a restatement of the DMG.

## Input

The frontmatter of a creature note as the vault standard and `fixtures/interop/fantasy-statblocks/` show it: `hp`, `ac` (number or text such as `"15 (chain mail)"`), `damage_resistances`, `damage_immunities`, `damage_vulnerabilities` (comma or semicolon text), `traits`, `actions`, `bonus_actions`, `reactions`, `legendary_actions`, `lair_actions` (lists of `{ name, desc }`) and `cr` (kept only to compare). Both stat block wordings are read: 2014 ("Melee Weapon Attack: +5 to hit ... Hit: 9 (2d6 + 3) piercing damage", "DC 13 Dexterity saving throw ... takes 28 (8d6) fire damage on a failed save, or half as much") and 2024 ("Melee Attack Roll: +5 ... Hit: 9 (2d6 + 3) Piercing damage", "Dexterity Saving Throw: DC 13 ... Failure: 28 (8d6) Fire damage. Success: Half damage").

Missing or malformed fields never throw. Each one adds an entry to `assumptions` saying what was assumed. No `hp` means no defensive estimate, no readable attack or save means no offensive estimate, and with neither the result has no CR and says why.

## Method

Notation: `T.hp(cr)`, `T.ac(cr)`, `T.toHit(cr)`, `T.dc(cr)`, `T.dpr(cr)` are the fitted per-CR expectations. `invert(T.x, v)` is the CR whose expectation is `v`, interpolated in log space (linear for AC).

**Hit chance.** `hit(bonus, ac) = clamp((21 + bonus - ac) / 20, 0.05, 0.95)`. The party proxy is the SRD's own premise that a CR matches a party of that level: the party's attack bonus against a creature at CR n is `T.toHit(n)`, and its AC against the creature's attacks is `T.ac(n)`.

**Defensive CR.**
1. Effective HP: `hp / (1 - R)`, where `R` is the share of the party's damage a resistance or immunity removes. Each damage type has a weight (the share of SRD damage entries of that type, computed in the fit; physical types are the bulk). Resistance removes half of that type's weight, immunity all of it, vulnerability adds the type's weight. Resistance written as "nonmagical attacks" counts half. `1 / (1 - R)` is capped at 2, so one quirk never doubles a creature twice.
2. `cr0 = invert(T.hp, effective HP)`.
3. Effective AC: the AC read, as written. Then `eHP2 = eHP * hit(T.toHit(cr0), T.ac(cr0)) / hit(T.toHit(cr0), AC)`, so each AC point above the table's AC for that CR is worth the damage it turns away (5 percentage points of hit chance).
4. `defensiveCr = invert(T.hp, eHP2)`.

**Offensive CR.**
1. Round actions. Multiattack is read ("makes two Rend attacks", "one with its bite and one with its claws", "three attacks"); with no readable plan the best single attack stands in and the assumption is noted. Damage is the average printed before the parentheses (`9 (2d6 + 3)` is 9), summed over every damage part of the hit.
2. Damage per round over three rounds (the brief fixes three rounds; the number is ours, not from any book): round by round the creature does its best available action. A `Recharge 5-6` action is used in round 1, then returns with probability 1/3 per round. A `N/Day` or `N/Short Rest` action is used once, in round 1. An area save action counts against one target (a lower bound; area targets are listed in the reasoning). The three-round average is the raw DPR.
3. Legendary actions: with `u` uses a round (read from the text, 3 if unstated), pick the highest-damage options whose costs sum to at most `u`, resolving "makes one Rend attack" to the named attack. That damage is added to every round. Lair actions: the best single lair action's damage is added once per round, but only into a separate `lair` figure, never the main estimate, since a lair is not always the battlefield. The SRD gives a published CR bump for fighting in the lair on every legendary stat block (the XP "or N in lair"); the lair adjustment is checked against it.
4. `cr1 = invert(T.dpr, DPR)`. Accuracy adjustment: `DPR2 = DPR * hit(bonus, T.ac(cr1)) / hit(T.toHit(cr1), T.ac(cr1))` for attacks, and for saves the same with the DC compared to `T.dc(cr1)` (each point of DC is 5 percentage points). With several kinds, each action is adjusted on its own bonus or DC. `offensiveCr = invert(T.dpr, DPR2)`.

**Combined.** The mean of the two, snapped to the nearest CR in the SRD ladder (0, 1/8, 1/4, 1/2, 1 to 30). If only one half exists, that half stands and the result says so.

**Output.** `estimateHomebrewCr(input)` returns `{ cr, defensiveCr, offensiveCr, lairCr?, reasoning: ReasonItem[], assumptions: string[], estimate?: CrEstimate }`. A `ReasonItem` is `{ id, label, reason, numbers }`: effective HP after defenses, effective AC, damage per round over three rounds, legendary and lair adjustments, and each assumption. `estimate` is the `CrEstimate` the engine takes, its `reasoning` strings opening with "Estimated, not published:" so the `estimated-cr` driver is plainly flagged. `creatureWithEstimate(entry)` builds a `CreatureInput` from a note and attaches the estimate only when the note has neither `cr` nor `xp`.

## Non-goals

No UI, command, setting, schema change or manifest change. `src/main.ts` and `styles.css` stay untouched. `CreatureInput.estimate` is used as it is. Spellcasting damage is not valued (the SRD writes it as spell lists; the result lists it as an assumption and warns that casters are under-estimated). Legendary Resistance, auras, regeneration, flight and speed are not valued; they are listed in the reasoning as "not counted" when present. No import of DMG text or numbers.

## Owner decisions (level 1 default, owner to confirm)

1. Route: statistical fit from SRD 5.2.1, since the SRD has no creation table.
2. Combined CR is the mean of defensive and offensive, snapped to the ladder.
3. Lair adjustments are a separate `lairCr`, never folded into the main CR.
4. An estimate only fills in for a creature with no `cr` and no `xp`. A published CR always wins.
5. Spellcasting is not valued; the estimate says so.
6. The accepted tolerance is set from the leave-one-out result and recorded in the evidence doc (see Testing).

## Testing

TDD with Vitest in `tests/encounters/estimate/`:

- Parsers: 2014 and 2024 attack and save wording, dice averages, multiple damage parts, multiattack plans, recharge and per-day handling, legendary costs, damage-defense text, AC text.
- Hand-checked arithmetic cases whose steps are written in comments and match the reasoning numbers.
- Golden cases: SRD creatures with published CRs, spanning CR 0 to 20, with the estimate, the published CR and the accepted tolerance in one table. In sample numbers are not offered as accuracy; the leave-one-out figures are.
- A whole-dataset test that pins the leave-one-out summary (share within one ladder step, mean error) so a change to the method must update it.
- Malformed input: missing, wrong-typed and empty fields, odd AC and defense text, an empty note.
- Integration: `creatureWithEstimate` through `rateEncounter`, with the `estimated-cr` driver text.

## Stress test

Review: Self-review by the proposer, because the owner is away and no fresh agent was launched for a design this small.

Strongest form: the SRD contains no creation table, so derive one from the SRD's own stat blocks and show its arithmetic, rather than reproduce a table from a book we may not copy.

Challenges:

1. The SRD creatures are not a calibrated sample, so the tables inherit its quirks (low HP at high CR). Answer: the output claims to match SRD creatures, accuracy is measured out of sample, and the tables are regenerable if the data changes.
2. Treating an area save as hitting one target understates breath weapons. Answer: it is stated in the reasoning; a party-size option is a #22 dial, not an estimate input.
3. The 1/3 recharge and three-round window are our own choices. Answer: both are constants named and cited in the reasoning, and the leave-one-out run covers dragons, which depend on them.
4. Averaging defense and offense can hide a glass cannon. Answer: both halves are always shown, and a gap of three or more CR adds a warning item.

Concessions: casters are under-valued, and CR above 17 rests on interpolation. Both are labelled. The recommendation stands.

## Results (gate G record)

Full record: [evidence](../../research/2026-12-31-homebrew-cr-evidence.md).

- Route: original fit from the SRD 5.2.1's 330 stat blocks. The SRD has no creation table, so no DMG number is used.
- Out of sample (leave one out): 58% exact, 91% within one CR step, 97% within two, 98% within three. Mean error 0.57 steps, bias +0.12.
- Golden table: 32 SRD creatures from CR 0 to 30, each within its stated tolerance (0 to 2 steps). Tolerances were set after seeing the result.
- Known misses (pinned in tests): Balor, Mummy Lord, Hydra, Kraken, all at least 3 steps low, because prose-only features are not valued.
- Lair figure: weak, shown as a separate `lairCr` only, floored at `cr`.
- Tests: 143 estimate tests in 8 files, 421 in the suite. Lint, typecheck, build and format check clean.
- Gate R (Opus 4.8): three important findings fixed (flat-table `invert`, flat-top clamp, cost-0 legendary recursion). See the evidence doc.
