<!-- diataxis: how-to -->
# Build an encounter

The encounter builder shows how hard a fight reads while you edit it, what drives that, and which small changes would move it. It then writes a standard encounter note that Initiative Tracker can run. It needs no AI model and writes nothing until you review the result.

The aim is an encounter that is hard but not overwhelming. By default the builder aims for the High band: above the Moderate budget, up to the High budget, and never past it.

## Open it

There are two ways in.

- **Its own command.** Run **Behind the Screen: Build an encounter**. If no campaign is selected you are asked to pick one first. When you finish, the last screen shows each file as a diff. Untick any you do not want, then press **Apply**. **Behind the Screen: Undo last encounter build** reverses it.
- **From the pre-session walkthrough.** On the Encounters step, press **Open encounter builder**. When you press **Use this encounter**, the encounter is added to the step and reviewed with the rest of the walkthrough. The builder keeps its party and settings with the encounter, so the rating matches what you saw.

Closing the builder from its own command keeps your work. Open it again and choose **Resume**, or **Discard** to start over. Applying clears the saved work.

## The read

The read sits at the top (on a phone it stays pinned while you scroll) and updates on every edit.

- The band in words, with the encounter XP out of the High budget.
- A scale marking where the encounter's XP falls against the Low, Moderate and High budgets, with the same numbers written beside it.
- How far you are from your aim, such as "351 XP short".
- The number of enemies and their total HP.
- Drivers, each one line with its reason a tap away. These are things like many creatures per character, a creature above the party level, an estimated CR, or XP you added yourself.
- Warnings, such as a creature with no CR, which makes the rating incomplete.

Over the High budget the read says "past High" and uses a warning colour. That is the only state shown that way.

## Monsters, party and details

- **Monsters.** Add a creature note from the vault, or type a name and a CR. Each row has a count stepper, its XP each and total, and a remove button. A creature with no published CR can take a CR you type.
- **Party.** The campaign's characters appear with a box each and their level. Untick a character who is absent. Add a guest by level.
- **Details.** Name, notes, the session to link, and **Aim for** (Low, Moderate or High).

## Dials

Dials are up to six suggested changes. Each shows its title, what it changes, and a before and after for XP, band and HP, plus the drivers it adds and clears. Nothing applies until you press **Apply**. After applying, **Undo change** puts back the state from before that dial.

| Dial | What it does |
|---|---|
| Add or take away one | Changes a creature's count by one, or adds one vault creature that fits the gap. Changes XP and band. |
| Tougher or frailer | Moves a creature's HP halfway toward its hit dice maximum or minimum. Changes total HP only. XP and band stay the same, and the dial says so. |
| Cover and difficult terrain | Adds a terrain entry such as half cover for the monsters or for the characters. Changes no XP. |
| Lair | Counts a creature one CR step higher because it fights in its lair. Changes XP and band. |

Dials that land in your aim window come first, then the ones nearest to it.

## Estimates

A creature note with neither `cr` nor `xp` gets an estimate. The row is labelled **Estimate**, and **Why this estimate** opens the reasons and the assumptions. The text sent to the note starts "Estimated, not published". A published CR always wins over an estimate. If no estimate is possible, the row says why and asks for a CR.

The estimate also gives a separate lair figure for some creatures. It is weak: a note beside the CR, not something to rely on.

## Hazards and your numbers

Under **Environment and hazards**, add an entry with a name, what it does and who it favours. The SRD gives no XP for hazards, so none is invented. If you type an XP, it is labelled as your own number and counts toward the band. It is not written to `bts-xp`, which stays the creatures' total.

## Lair

Switch a creature to its lair when the fight happens there. The creature then counts one CR step higher, as SRD lair stat blocks do. The switch is off until you turn it on. It appears only for creatures with lair actions.

## Initiative Tracker warning

The builder reads `plugins/initiative-tracker/data.json` in your vault's configuration folder and never writes it. It warns when Initiative Tracker's sync with Fantasy Statblocks is off, or when the plugin is installed with no settings file. When the plugin is not installed it says so, and the note is still written.

## What the note holds

The note has `bts-type: encounter`, a link to the campaign, the session when you pick one, and `bts-xp`, `bts-party-level` and `bts-difficulty` when every creature's XP is known. Its `encounter` block lists each creature with its `xp`, and `hp` when you changed it.

The `xp` in the block stays as written. If you later change the creature note's CR, the encounter note does not update. Build the encounter again to refresh it.

## Limits

- It does not run the fight or roll dice, and it never changes another plugin's settings.
- It does not reopen an existing encounter note. Build a new one.
- It does not read the Fantasy Statblocks bestiary. A creature that is not a vault note is typed in with a CR.
- It does not read stats from a `statblock` code block, so an inline statblock without a `cr` key needs a CR typed in.
- Suggestions from an AI model are not built in. Only the seam exists (`plugin.encounterAdvisor`).

## Credit and licence

Wicked Creative Systems' Encounter Builder (MIT) is prior art for a budget read inside Obsidian. No code is copied.

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode. See [encounter rules](encounter-rules.md) for the arithmetic.
