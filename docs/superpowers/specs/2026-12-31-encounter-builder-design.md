# Encounter builder: design

Issue: doyled-it/behind-the-screen#22 (`encounter-builder`). Stacked on `doyled-it/stack-0.1` (homebrew CR, draft PR #38, plus pre-session, draft PR #37).

Status: gate D is **pending the owner**, who is away. Every open decision is settled on the lead's recommendation and marked "level 1 default, owner to confirm". Work continues on those defaults.

## Intent

A DM wants encounters that are **hard but not overwhelming**. The builder shows, while the DM edits, how hard the fight reads, what drives that, and which small changes would move it. It then writes a standard encounter note that Initiative Tracker runs.

## Goals

- One screen: party, monsters (including homebrew), environment and hazards, the read, and dials.
- The read updates on every edit: band, XP against the three budgets, drivers, warnings.
- Each dial says what it changes and shows the new result before the DM takes it.
- Homebrew without a CR uses the estimate, labelled as one, with its reasoning one tap away. A published CR always wins.
- Output is an encounter note with per-creature `xp` in its `encounter` block, previewed and undoable.
- Works from its own command and from the pre-session encounters step. Works on a phone.
- Warns when Initiative Tracker's sync with Fantasy Statblocks is off.

## Non-goals

- Running the fight, rolling dice, changing any other plugin's settings.
- Reopening an existing encounter note in the builder (follow-up).
- Reading the Fantasy Statblocks bestiary. A creature that is not a vault note is typed in with a CR.
- Reading stats out of a `statblock` code block (`statblock: inline` notes without a `cr` key). The DM types a CR (follow-up).
- AI suggestions. Only the seam ships.

## Anti-goals

- A number that looks official and is not. Every figure is SRD 5.2.1 arithmetic, an estimate that says so, or the DM's own number that says so.
- Writing without a preview, or over a note edited since the preview.
- Changing the manifest id, existing command ids, existing settings keys or `schemas/`.

## Licensing

Only SRD 5.2.1 (CC-BY-4.0) numbers, through the engine's `srd.ts`, `cr.ts` and the estimate tables. The two extra SRD facts used are the cover bonuses (half cover: +2 AC and Dexterity saving throws) and that every SRD stat block with a lair XP counts one CR step higher in its lair (27 creatures, recorded in the homebrew evidence). The builder shows the SRD attribution. Nothing comes from the Dungeon Master's Guide.

## Approaches

1. **One screen with a live read (chosen).** Edit on one side, read and dials on the other; on a phone, one column with the read pinned at the top. Every change is visible at once.
2. A step-by-step wizard like the walkthroughs. Familiar, but the DM would not see the effect of a change while making it, which is the point of the issue.
3. A live `encounter-builder` code block inside the note (the Wicked Creative plugins' shape). Editable later, but it adds a block of our own beside Initiative Tracker's and breaks the "plain notes" rule of the vault standard.

## The screen

| Section | Holds |
|---|---|
| Read | band in words, XP against Low, Moderate and High, the DM's target and how far off it is, enemy count and total HP, drivers (summary, reason on tap), warnings |
| Monsters | one row per creature: count stepper, CR or estimate, XP each, "why this estimate", lair switch when it has lair actions, remove. Add from the vault, or type a name and CR |
| Dials | up to six suggested changes, each with before and after |
| Party | the campaign's PCs with a box each and their level; add a guest by level |
| Environment and hazards | name, what it does, who it favours, optional XP (the DM's number) |
| Details | name, notes, session, "Aim for" (Low, Moderate, High) |

Footer: Cancel and Review (own command), or Cancel and Use this encounter (from pre-session).

## The read

`rateEncounter` from the engine, unchanged. Hazards enter through `EncounterInput.extras`; the builder adds drivers through `RateOptions.driverRules`:

- `terrain-tilt` (info): how many of the DM's entries favour each side, saying the number does not count the ones without XP.
- `lair` (caution): a creature fights in its lair and is still counted at its normal XP.
- `adjusted-hp` (info): HP differs from the stat block; XP does not change.

The band is the SRD ceiling reading. Over the High budget reads "past High" and is the one state shown as a warning colour.

## Target

"Aim for" defaults to **High**: the target window is above the Moderate budget, up to the High budget. That is "hard but not overwhelming": nothing past the top of the SRD guidance. The DM can aim for Low or Moderate instead.

## Dials

All computed by applying the change to a copy and rating it again. A dial never applies itself.

| Kind | Change | Effect shown |
|---|---|---|
| Numbers | one more or one fewer of a creature; add one vault creature that fits the gap | XP, band, creature count, new or cleared drivers |
| HP | tougher or frailer: halfway from the stat block's HP to the hit dice maximum or minimum | total enemy HP; XP and band unchanged, and it says so |
| Terrain | half cover for the monsters (to make it harder) or for the characters (to make it easier); difficult terrain | adds an entry; XP unchanged |
| Lair | fight in the lair, counting XP one CR step higher, as SRD lair stat blocks do | XP, band |

Ranking: changes that land in the target window first, then the ones nearest to it. A change that moves away from the target is offered only when already on target (as "still on target" variations).

## Homebrew estimate

A creature with neither `cr` nor `xp` uses `estimateHomebrewCr`. The row says "Estimated CR n, not published" and opens to the estimate's reasons and assumptions. The separate lair figure is shown there as "weak, a note beside the CR". When no estimate is possible the row says why and asks for a CR. A CR the DM types applies only to a creature with no published `cr` or `xp`.

## Environment and hazards

The SRD gives no XP for them, so none is invented. Each entry is a stated judgment: who it favours, and optionally an XP number the DM types, labelled "your number". A typed number counts toward the band. It does not go into `bts-xp`, which the vault standard defines as the creatures' total.

## Output

```
---
bts-type: encounter
bts-campaign: "[[Campaign]]"
bts-session: "[[Session 3]]"      # when the DM picks one
bts-difficulty: high              # only when every creature's XP is known
bts-xp: 800                       # creature XP
bts-party-level: 3
---

# Name

Notes, then "Estimated challenge", "Terrain and hazards" and "Lair" lists when they apply.

```encounter
name: Name
creatures:
  - 1: {creature: Captain Bram Dowd, xp: 450}
  - 4: {creature: Road Bandit, xp: 25, hp: 14}
```
```

The object form sets only the keys it names, so HP and AC still come from the bestiary (read from Initiative Tracker 13.2.1's parser; to be run at gate S). A creature with unknown XP and no HP change stays `- 4: Name`. When the DM picks a session, its `bts-encounters` gains the link. A name already taken gets a number.

Own command: the last screen is the review (diffs with include boxes), then Apply, and `encounter-builder-undo` reverses it. An unfinished build is kept and offered again.

## Initiative Tracker warning

Core function over `checkInitiativeTrackerSettings`. The plugin reads `plugins/initiative-tracker/data.json` under the vault's config folder: sync off or no settings file with the plugin installed warns; plugin not installed says the note is still written. Read only.

## Pre-session seam

The plugin's `encounterBuilder` becomes this builder. `build` opens the screen and resolves to an `EncounterSpec`; `rate` rates any spec, including ones typed by hand in the step. Additive changes to the parent's seam:

- `EncounterSpec` gains optional `build` (party, per-creature settings and hazards, so the rating matches what the DM saw).
- `EncounterRating` gains optional `creatures` (with per-creature `xp` and `hp`) and `body`, so hand-typed encounters get per-creature `xp` too.
- `EncounterBuilder` gains optional `label` for the button.
- A difficulty the DM picked in the step wins over the rating.
- The step keeps `build` through edits. Per-creature settings follow the creature's name, so a renamed creature does not inherit them.

## AI seam

```ts
interface EncounterAdvisor {
  readonly id: string;
  isAvailable(): boolean;
  suggest(request: { campaign: string; summary: string }, signal?: AbortSignal): Promise<string[]>;
}
```

`plugin.encounterAdvisor` (default `noEncounterAdvisor`) and `setEncounterAdvisor()`. The button appears only when available. Suggestions are shown as text and change nothing. `ai-optional` (#13) supplies an advisor.

## Modules

```
src/core/encounter-builder/   state, catalog, read, dials, output, tracker-sync, advisor, builder-rating
src/ui/encounter-builder/     modal, sections, the EncounterBuilder implementation
```

Shared files touched: `src/main.ts` (two commands `build-encounter` and `encounter-builder-undo`, settings `lastEncounterBuild` and `encounterDrafts`, two plugin fields), `styles.css` (one `.bts-enc` block), and the pre-session files named above.

## Level 1 defaults, owner to confirm

1. "Aim for" defaults to High, never past the High budget.
2. HP dials move halfway to the hit dice maximum or minimum. HP never changes XP or band.
3. Hazards and environment add no XP unless the DM types a number; a typed number counts toward the band and not toward `bts-xp`.
4. Lair counts only when the DM switches it on: one CR step higher, as SRD lair stat blocks do. Only a lair XP the DM typed is stored; the default follows the CR in use and is never lower than the XP in use. The line keeps its CR and its origin (published, typed or estimate), which the badge, driver, note section and pre-session warning follow. The lair dial is offered only when it raises the XP, and passes the same XP direction filter as the numbers dials.
5. With any creature's XP unknown, `bts-xp` and `bts-difficulty` are not written.
6. In pre-session, hand-typed encounters are rated too, and a difficulty the DM picked wins.
7. One screen, not a wizard.
8. New command ids `build-encounter` and `encounter-builder-undo`; new settings keys `lastEncounterBuild` and `encounterDrafts`, which keeps one unfinished build per campaign.
9. The party leaves out characters with `bts-status` dead or retired, by the rule `partyFromIndex` uses.
10. F6: while a saved build waits, the screen shows only the header, notices and the banner with Resume and "Discard and start new". No form until the DM picks, so nothing overwrites the saved build, and closing leaves it untouched.
11. F7: `createEncounterBuilder` keeps a closed or cancelled build in memory, keyed by campaign and session, and offers it in the same banner on the next open. Using the build clears it.
12. F10: when the rating is incomplete the read says "At least N XP, cannot tell yet" in place of "On target", and no dial carries "Lands on target". "XP over" stays when already over.
13. Resume takes PC levels from the current context, adds new PCs ticked, drops PCs that are gone, dead or retired, and keeps the DM's ticks and added guests.
14. The cap of 99 applies only to the builder's own count field. Hand-typed pre-session counts are written as typed.
15. Unticking the new encounter note in the review also leaves out the session link change.

## Testing

Vitest: core functions with hand-computed arithmetic in comments; the written block parsed with `yaml` and the note run through `validateNote`; modal flows and both entry points against the obsidian mock. Gate S runs both entry points in a sandboxed Obsidian and launches one written encounter in Initiative Tracker 13.2.1 with Fantasy Statblocks 4.10.3.

## Credit

Wicked Creative Systems' Encounter Builder (MIT) is prior art for a budget read inside Obsidian. No code is copied.

## Stress test

Review: Self-review by the proposer, because the owner is away, the brief rules out the Agent tool for sub-sessions, and a second worker is not worth its memory for a design.

Strongest form: one screen that always answers "how hard, why, and what would change it", built only from the engine already reviewed, writing a note Initiative Tracker runs and whose numbers agree with ours.

Challenges:

1. **An `xp` written in the block freezes it.** If the creature note's CR changes later, the block still says the old XP. The brief and the vault standard ask for per-creature `xp`, and it is what makes Initiative Tracker agree on estimated creatures. Kept; the guide says so.
2. **The object form may not survive contact with the real tracker.** Read from source only. Gate S launches it and records HP, AC and XP; if it fails, fall back to the string form.
3. **Dials can mislead by ignoring action economy.** Adding a creature changes more than XP. Each dial shows the drivers it adds or clears, so "many creatures" appears before the DM takes it.
4. **Too much for a phone.** Read first and pinned, dials capped at six, party, hazards and reasons collapsed. Check at gate S.
5. **A typed hazard XP makes `bts-difficulty` disagree with `bts-xp`.** True and intended; the note body records the DM's number.

Concession: the HP step ("halfway") and the lair rule are our own choices; both are labelled in the interface. Recommendation stands.
