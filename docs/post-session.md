<!-- diataxis: how-to -->
# Run the post-session walkthrough

The walkthrough captures what happened at the table and writes it into your notes. It asks one question at a time, shows every change as a diff, and writes nothing until you press Apply.

## Run it

1. Select your campaign if the status bar shows "No campaign".
2. Open the command palette and run **Behind the Screen: Run post-session walkthrough**.
3. Pick the session. The default is the lowest-numbered session that is not yet played.
4. Fill in the steps you want. **Skip** leaves a step untouched. **Next** on a step you did not touch counts as a skip.
5. On the review screen, untick any note you do not want changed, then press **Apply**.

Closing the window keeps your answers. Run the command again and pick the same session to resume.

## What each step writes

| Step | Writes |
|---|---|
| When | The session's `bts-status` (played), `bts-played`, `bts-pcs-present`, `fc-date` and `fc-end`. Optional event notes with `fc-date`. |
| What happened | Your GM log under `## Log` inside the `bts-gm` callout. The player recap under `## Recap`. |
| Secrets | Ticks revealed secrets by block id. Copies the ones you carry forward into the next session with the same id. |
| NPCs | `bts-status`, `bts-location` and a dated line on each NPC you touch. New NPC notes. |
| Threads | `bts-status` and `bts-closed` on each thread you touch, plus a dated line. New thread notes. |
| Loot | New loot notes with `bts-found`. New holder or status on existing loot. |
| Places | The session's `bts-locations`. New location notes. |
| Next session | Your seeds under `## Scenes` in the next session. Optionally creates that session. |

Each completed step id is added to the session's `bts-steps-done` with a `post-` prefix. The walkthrough edits only the keys and headings above, and leaves the rest of every note as it was. It never writes another plugin's settings, so Calendarium picks up the dates from the notes.

New notes go in the folder that already holds that type of note in the campaign. Links use the bare note name, or the path when two notes share a name.

## Undo

Run **Undo last post-session walkthrough**. Each note goes back to how it was before Apply. A note you edited since is left alone and listed. Only the last run can be undone. Obsidian's File Recovery core plugin is a second safety net.

The undo record is kept in this plugin's `data.json` in your own vault configuration folder. It holds the text of notes the walkthrough changed, and it is never sent anywhere.

## On a phone

The same window works on mobile. The footer buttons stay in view while the form scrolls, and every control is at least 44 px high.

## For plugin authors: the draft seam

The text steps can call a `DraftProvider` to propose text. By default there is none and no button is shown. A provider sets itself with `plugin.setDraftProvider(provider)`. Its text lands in the text box for you to edit and goes through the same review as everything else.
