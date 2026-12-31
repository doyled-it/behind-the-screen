# Homebrew CR estimate: evidence

Gate G record for issue #21. Method: [design spec](../superpowers/specs/2026-12-31-homebrew-cr-design.md).

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Data source and licensing route

The SRD 5.2.1 has no table of monster statistics by challenge rating. It has XP by CR, proficiency bonus by CR and 330 stat blocks. The classic creation table lives only in the Dungeon Master's Guide, so it is not used and no number in this change comes from it. The route is original work from CC-BY data: per-CR expectations are fitted from the SRD's own stat blocks.

- Extraction: `scripts/srd-fit/extract.py` and `structure.py` read the SRD PDF (pages 257 to 364) into structured stat blocks. The PDF is not committed.
- Numbers: `docs/research/data/srd-5.2.1-numbers.json` holds the numbers read from each stat block (hit points, armor class, damage per round, attack bonus, save DC, damage types) and no SRD prose.
- Fit: `scripts/srd-fit/fit.ts` writes `src/core/encounters/estimate/tables.ts`. Per CR it takes the median of each number, makes the medians non-decreasing by pool-adjacent-violators weighted by creature count, and interpolates CRs with no creature (log space for hit points and damage, linear for the rest).

## Fitted tables (330 SRD stat blocks)

| CR | HP | AC | Attack bonus | Save DC | Damage per round |
|---|---|---|---|---|---|
| 0 | 3 | 12 | +2 | 10.67 | 1 |
| 1/8 | 9 | 12 | +4 | 10.67 | 4 |
| 1/4 | 13 | 12 | +4 | 10.67 | 6 |
| 1/2 | 21 | 12 | +4 | 10.67 | 7 |
| 1 | 26 | 13 | +5 | 11.61 | 10 |
| 2 | 45 | 13 | +5 | 13.5 | 14 |
| 3 | 65 | 15 | +5 | 13.5 | 22 |
| 4 | 76 | 15 | +6 | 13.75 | 27 |
| 5 | 104 | 15 | +7 | 14 | 34 |
| 6 | 123 | 15 | +7 | 14.33 | 39 |
| 7 | 126.5 | 16.06 | +7 | 14.67 | 41 |
| 8 | 136 | 16.06 | +7 | 15 | 51 |
| 9 | 161.5 | 16.5 | +9.5 | 17 | 52.21 |
| 10 | 178 | 17.46 | +9.5 | 17.17 | 52.21 |
| 11 | 193.44 | 17.46 | +9.67 | 17.33 | 58 |
| 12 | 193.44 | 17.5 | +9.67 | 17.33 | 90 |
| 13 | 196.67 | 17.5 | +10.5 | 17.33 | 93.5 |
| 14 | 196.67 | 18 | +11 | 17.33 | 102.71 |
| 15 | 209.5 | 18 | +11.25 | 17.33 | 102.71 |
| 16 | 220 | 19 | +11.25 | 18.5 | 103.6 |
| 17 | 249.5 | 19 | +13.5 | 19.43 | 103.6 |
| 18 | 267.59 | 19 | +13.75 | 20.36 | 103.6 |
| 19 | 287 | 19 | +14 | 21.29 | 103.6 |
| 20 | 333 | 20 | +14 | 22.21 | 143.71 |
| 21 | 341 | 21 | +15 | 23.14 | 143.71 |
| 22 | 423 | 21.5 | +15.5 | 24.07 | 162 |
| 23 | 481 | 22 | +17 | 25 | 165 |
| 24 | 526.5 | 22 | +17 | 25 | 165 |
| 25 | 551.7 | 22.5 | +17.33 | 25 | 165 |
| 26 | 578.11 | 23 | +17.67 | 25 | 165 |
| 27 | 605.78 | 23.5 | +18 | 25 | 165 |
| 28 | 634.78 | 24 | +18.33 | 25 | 165 |
| 29 | 665.16 | 24.5 | +18.67 | 25 | 165 |
| 30 | 697 | 25 | +19 | 25 | 165 |

The damage column is nearly flat from CR 14 to 19 (about 103 a round) and flat from CR 23 up (165), where the SRD has few creatures per CR. Those rows are the weakest part of the method.

## Accuracy

Each of the 330 creatures is estimated with tables fitted without it (leave one out), so these figures are out of sample. In-sample accuracy is not offered as accuracy.

| Distance from published CR | Creatures | Share |
|---|---|---|
| Exact | 193 | 58% |
| Within 1 ladder step | 294 | 89% |
| Within 2 steps | 316 | 96% |
| Within 3 steps | 323 | 98% |

Mean error 0.59 ladder steps. Bias +0.20 steps, so the estimate runs slightly high. One step is the width between neighbouring CRs (0, 1/8, 1/4, 1/2, 1, 2 and so on). In sample the figures are 195 exact and 294 within one step, so the fit is not memorising.

The tolerances in the golden table were set after seeing the out-of-sample result. They record what the method does and are not an independent target. The full-dataset thresholds in `golden.test.ts` (at least 85% within one step, at least 95% within three, mean error under 0.75) sit a little under the measured values.

## Golden table

Published CR against the out-of-sample estimate for 32 SRD creatures from CR 0 to 30. "Accepted" is the tolerance in ladder steps that the test allows.

| Creature | Published CR | Estimate (out of sample) | Defensive | Offensive | Steps off | Accepted |
|---|---|---|---|---|---|---|
| Rat | 0 | 0 | 0.0 | 0.0 | 0 | 0 |
| Zombie | 1/4 | 1/4 | 0.2 | 0.2 | 0 | 0 |
| Goblin Warrior | 1/4 | 1/4 | 0.2 | 0.2 | 0 | 0 |
| Wolf | 1/4 | 1/4 | 0.2 | 0.2 | 0 | 0 |
| Bandit | 1/8 | 1/8 | 0.2 | 0.2 | 0 | 0 |
| Giant Spider | 1 | 2 | 1.2 | 2.0 | 1 | 1 |
| Ogre | 2 | 2 | 2.3 | 2.0 | 0 | 0 |
| Ankheg | 2 | 2 | 2.2 | 1.8 | 0 | 0 |
| Basilisk | 3 | 3 | 2.7 | 2.4 | 0 | 0 |
| Manticore | 3 | 3 | 3.0 | 2.9 | 0 | 0 |
| Owlbear | 3 | 3 | 2.4 | 4.4 | 0 | 0 |
| Troll | 5 | 5 | 4.7 | 4.9 | 0 | 0 |
| Gladiator | 5 | 5 | 5.9 | 4.9 | 0 | 0 |
| Hill Giant | 5 | 5 | 4.6 | 6.0 | 0 | 0 |
| Mage | 6 | 6 | 4.2 | 7.3 | 0 | 0 |
| Young White Dragon | 6 | 6 | 8.1 | 4.9 | 0 | 0 |
| Wyvern | 6 | 7 | 5.3 | 7.7 | 1 | 1 |
| Stone Giant | 7 | 8 | 8.2 | 8.3 | 1 | 1 |
| Frost Giant | 8 | 9 | 8.1 | 10.2 | 1 | 1 |
| Cloud Giant | 9 | 10 | 8.8 | 11.3 | 1 | 1 |
| Fire Giant | 9 | 11 | 10.5 | 11.4 | 2 | 2 |
| Aboleth | 10 | 10 | 8.9 | 10.7 | 0 | 0 |
| Roc | 11 | 13 | 14.3 | 11.2 | 2 | 2 |
| Archmage | 12 | 11 | 9.6 | 12.1 | 1 | 1 |
| Vampire | 13 | 11 | 9.8 | 11.8 | 2 | 2 |
| Storm Giant | 13 | 14 | 14.5 | 13.2 | 1 | 1 |
| Purple Worm | 15 | 15 | 16.4 | 13.3 | 0 | 0 |
| Adult Red Dragon | 17 | 19 | 18.4 | 19.2 | 2 | 2 |
| Pit Fiend | 20 | 20 | 21.6 | 19.2 | 0 | 0 |
| Lich | 21 | 20 | 20.3 | 19.1 | 1 | 1 |
| Ancient Red Dragon | 24 | 23 | 23.9 | 21.4 | 1 | 1 |
| Tarrasque | 30 | 30 | 30.0 | 30.0 | 0 | 0 |

## Largest misses

| Creature | Published | Estimate | Steps |
|---|---|---|---|
| Balor | 19 | 14 | 5 |
| Kraken | 23 | 18 | 5 |
| Ancient Bronze Dragon | 22 | 26 | 4 |
| Cloaker | 8 | 4 | 4 |
| Mummy Lord | 15 | 11 | 4 |
| Planetar | 16 | 12 | 4 |
| Stone Golem | 10 | 14 | 4 |
| Adult Green Dragon | 15 | 18 | 3 |
| Dragon Turtle | 17 | 20 | 3 |
| Horned Devil | 11 | 14 | 3 |
| Hydra | 8 | 5 | 3 |
| Marilith | 16 | 13 | 3 |

Four of these are pinned in `golden.test.ts` as known misses: Balor, Mummy Lord, Hydra and Kraken. The estimate counts the attacks and saves it can read. It does not value features that the stat block only describes in prose. Balor (death throes, teleport, fire aura), Mummy Lord and Kraken (spellcasting, legendary resistance) are low for that reason, and the Hydra attacks once per head, which the parser cannot read. Each of these shows up in the estimate's own `not-counted` and `assumption` items. The overshoots (Ancient Bronze Dragon, Stone Golem, Young Gold Dragon, Adult Green Dragon, Horned Devil, Dragon Turtle) have no single cause that this work established; the fitted damage table is flat or thin at those CRs.

## Lair

The SRD gives a lair XP for 27 creatures, and each is exactly one CR step above its normal CR. The estimate reports a separate `lairCr`, built from the extra legendary action use ("3 (4 in Lair)") and the best lair action, and never folds it into `cr`. A failing test on the Ancient Black Dragon showed the lair figure dipping below the normal CR through the accuracy adjustment, so `lairCr` is floored at `cr`.

The lair figure is weak. It adds one step for 3 of the 27, no step for 18, has no lair information for 3 (Kraken, Lich, Mummy Lord, whose lair text the SRD does not give) and jumps four or five steps for 3 (the Ancient Gold, Red and Silver Dragons, where the damage table is flat). Its distance from the published lair CR is 0 for 3, 1 for 14, 2 for 4 and 3 for 3 of 24. Treat it as a note beside the CR, not a rating.

## Hand-checked arithmetic

`model.test.ts` runs the estimator on a synthetic model (hit points 10 x 2^CR, damage 5 x 2^CR, armor class 12, attack bonus +4, DC 12) where every step is done by hand. `estimate.test.ts` checks effective hit points against the fitted tables: fire resistance with a 0.0607 damage share gives 1 / (1 - 0.03035) = 1.03, so 100 hit points count as 103. `damage.test.ts` checks damage per round by hand: Goblin Warrior 5, Owlbear 28, Troll 33, Mage 48, Giant Spider 14, Wolf 5, Ogre 13, Adult Red Dragon 56.78 before legendary actions.

## Tests and checks

Estimate tests: 133 in 8 files (curves 7, damage 30, estimate 13, features 7, fit 7, golden 44, model 21, read 4). Whole suite: 411 passed in 23 files.

```
npm run lint          exit 0
npm run typecheck     exit 0
npm test              23 files, 411 tests passed
npm run build         exit 0
npm run format:check  All matched files use Prettier code style!
```

## Limits

- Spellcasting, Legendary Resistance, regeneration, Magic Resistance, auras and other features described only in prose are listed as not counted and never valued. A caster is under-estimated.
- Armor class changes from bonus actions and reactions are not applied.
- CR 14 and above are fitted from few creatures per CR and the damage table is flat in stretches, so the estimate there is rougher.
- Every place the estimate appears says "Estimated, not published".
