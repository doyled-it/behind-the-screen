<!-- diataxis: how-to -->
# Run the pre-session walkthrough

The walkthrough prepares your next session. It reads what the post-session walkthrough left behind (last session's recap, seeds, carried-forward secrets, open threads and NPCs), proposes from it, and writes the result into the session note. It shows every change as a diff and writes nothing until you press Apply. It needs no AI model.

## Run it

1. Select your campaign if the status bar shows "No campaign".
2. Open the command palette and run **Behind the Screen: Run pre-session walkthrough**.
3. Pick the session to prepare. The default is the lowest-numbered session that is not yet played. If every session is played, you can create the next one.
4. Read **Where we left off**, then fill in the steps you want. **Skip** leaves a step untouched. **Next** on a step you did not touch counts as a skip.
5. On the review screen, untick any note you do not want changed, then press **Apply**.

Closing the window keeps your answers. Run the command again and pick the same session to resume.

## What each step writes

| Step | Writes |
|---|---|
| Where we left off | Nothing. It shows last session's recap, the seeds and secrets already in this session, open threads and last session's NPCs. |
| Strong start | Text under `## Strong start` inside the `bts-gm` callout. |
| Threads in play | The session's `bts-threads`. |
| Scenes | Bullets under `## Scenes` inside the callout. Ticking a thread in the previous step suggests a scene for it. |
| Secrets and clues | New secret tasks with block ids under `## Secrets and clues`. Secrets carried forward from last time are shown and left as they are. |
| NPCs | The session's `bts-npcs`. New NPC notes. |
| Places | The session's `bts-locations`. New location notes. |
| Encounters | The session's `bts-encounters`. New encounter notes with an Initiative Tracker `encounter` block. Linking an existing encounter sets only its `bts-session`. |

When any step is applied, a `planned` session becomes `prepped`. Each completed step id is added to the session's `bts-steps-done` with a `pre-` prefix. A `played` session keeps its status. All GM text goes inside the `bts-gm` callout, and the walkthrough edits only the keys and headings above.

## Encounters

A new encounter whose name matches a note already in the campaign links that note instead, and the review says what you entered for it is not written. Two new encounters with one name in the same walkthrough become two notes, the second under a numbered name.

Pick creatures from the creature notes in your vault and give each a count. The walkthrough writes an `encounter` code block that Initiative Tracker reads, in the same shape as the template vault's example. It does not rate difficulty. You can choose a difficulty yourself, and the `bts-xp` and `bts-party-level` keys stay empty until an encounter builder provides a rating.

## Undo

Run **Undo last pre-session walkthrough**. Each note goes back to how it was before Apply. A note you edited since is left alone and listed. Only the last run can be undone, separately from the post-session walkthrough. The undo record is kept in this plugin's `data.json` and holds the text of the notes the walkthrough changed. It is never sent anywhere.

## On a phone

The same window works on mobile, with the same controls as the post-session walkthrough.

## For plugin authors: the seams

- Text steps call a `DraftProvider` (`plugin.setDraftProvider`) to propose text. By default there is none and no button shows.
- The encounters step calls an `EncounterBuilder` (`plugin.setEncounterBuilder`, interface in `src/core/pre-session/encounter-builder.ts`). `build` opens a builder and returns the encounter the DM made. `rate` returns a difficulty, XP and party level to write. The default does neither.

## Credit

The step shape follows the prep board of Strong Start (MIT, `leethobbit/obsidian-strong-start-plugin`). No code is copied.
