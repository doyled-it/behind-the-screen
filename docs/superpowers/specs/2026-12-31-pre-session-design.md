# Pre-session walkthrough: design

Status: draft for gate D. Written by the `pre-session` lead (issue #12). The owner has not seen it. Every choice marked "level 1 default, owner to confirm" was settled by the lead on its recommendation and needs the owner's yes before the issue passes D and U.

This work is stacked on the post-session draft (PR #32, branch `doyled-it/post-session`). It reuses that branch's edit layer, draft seam and modal patterns, and its design is the model for this one: read `2026-12-25-post-session-design.md` first.

## Intent

Before a session the DM prepares the next session note. Last time's walkthrough left things behind: a recap, seeds for the next session, carried-forward secrets, open threads, NPCs that changed. The prep walkthrough reads those, proposes from them, and lets the DM edit. Output is the next session note (created or updated) plus the few notes it needs, shown as diffs before anything is written, undoable in one step. It works with no model, on desktop and on a phone.

## Goals

- One command runs a step-by-step modal. Every step is skippable and skipping writes nothing.
- Each step starts from what post-session left behind, shown as suggestions the DM ticks, edits or ignores.
- A review screen shows every change as a diff; one apply, one undo, through the shared edit layer.
- Output is plain notes that follow the vault standard. The vault works the same with the plugin removed.
- Encounters link or create notes in the standard format with a valid Initiative Tracker `encounter` block, and leave a named seam for the encounter builder (#22).
- The `DraftProvider` seam works in the prep steps, with the no-model default.

## Non-goals

- The encounter builder itself (#22), difficulty maths (#20), AI providers (#13), publishing.
- Editing another plugin's settings. Initiative Tracker's `data.json` is never written.
- Vault-owned templates (same recorded gap as post-session; built-in skeletons are used).
- Fixing a vault that breaks the standard. Read leniently, write strictly.

## Anti-goals

- Writing without a preview, or over a note edited since the preview.
- Leaking GM text. Everything the walkthrough writes into a session body goes inside the `bts-gm` callout. Nothing is written in the open.
- A model call the DM did not choose.

## The step list (gate D)

Step ids go into the session's `bts-steps-done` with a `pre-` prefix so they never clash with `post-` ids or Strong Start's old ids.

| # | Id | Asks | Writes |
|---|---|---|---|
| 0 | (entry) | Which session to prep. Default: the lowest-numbered session that is not `played`. If every session is played (or there are none), offer to create the next one (last number plus 1). | nothing |
| 1 | `pre-brief` | Read-only "where we left off": last played session's recap, the seeds and carried secrets already in this session, open threads, NPCs met last session. | nothing |
| 2 | `pre-strong-start` | The first scene, one or two sentences. Last session's seeds and recap shown as ideas to copy in. | Text under `## Strong start` in the `bts-gm` callout (placeholder replaced; existing text kept and the new text added below). |
| 3 | `pre-threads` | Which open threads this session touches (checklist, open first, set-aside below). | Session `bts-threads`. |
| 4 | `pre-scenes` | Scene beats. Shows seeds already under `## Scenes`, suggests one beat per thread picked in step 3 ("Move on: <thread>"), and takes free lines. | Bullets under `## Scenes` in the callout (placeholder bullet replaced; lines already there skipped). |
| 5 | `pre-secrets` | Secrets and clues. Shows carried-forward secrets already in the note (read-only), takes new secrets one per line. | New `- [ ] text ^s-xxxxxx` tasks under `## Secrets and clues`. |
| 6 | `pre-npcs` | Which NPCs appear (last session's NPCs first), or add a new NPC (name, role, status). | Session `bts-npcs`. New NPC notes from the skeleton. |
| 7 | `pre-places` | Which locations appear, or add a new one (name, parent, kind). | Session `bts-locations`. New location notes. |
| 8 | `pre-encounters` | Encounters for this session: link an existing encounter note (sets its `bts-session`), or create one from chosen creatures. | Session `bts-encounters`. New encounter notes. Existing encounter notes get `bts-session` set when linked. |
| 9 | (review) | The full change set as per-file diffs with include boxes. Apply or go back. | The apply. Adds each completed step id to `bts-steps-done`. |

Whenever at least one step completed and the session is `planned`, apply also sets `bts-status: prepped`. A `played` session is never downgraded, and a skipped step is not added to `bts-steps-done`. Re-running is safe: every write is idempotent (links and secrets dedupe, bullets dedupe, ticks and notes are keyed).

Steps follow Lazy DM order (strong start, scenes, secrets, locations, NPCs, monsters), with one addition: `pre-threads` comes first because open threads are the main input to scenes, and the issue asks for them by name. Credit: the eight-step shape and frozen, prefixed step ids are patterns from Strong Start (MIT, `leethobbit/obsidian-strong-start-plugin`, `src/sessions/steps.ts`); no code is copied. Rewards (Strong Start's last step) are not in scope; the post-session `post-loot` step records loot, and prep for treasure is left to a later issue.

## Where it reads from

Everything is read from existing notes. No extra state is stored.

- Last played session: the highest `bts-session` below the target with `bts-status: played`; if none played, the highest below the target.
- Recap: the open `## Recap` section of that note (empty or placeholder text is ignored).
- Seeds: the non-placeholder bullets already under `## Scenes` in the target session's callout (post-session writes them there).
- Carried secrets: the unrevealed secret tasks in the target session's `## Secrets and clues` (post-session copies them with the same block id).
- Open threads: thread notes whose `bts-status` is not `resolved`. Threads last session touched (its `bts-threads`) sort first.
- Recent NPCs: the last session's `bts-npcs` links resolved to NPC notes, with their `bts-status` and `bts-location`.

Nothing here parses note prose beyond the named headings. A missing piece shows an empty state ("Nothing carried over") and never blocks a step.

## Where it writes

Same rules as post-session: only the named keys and headings, found by name, added when missing, everything else left byte for byte. Frontmatter goes through `patchFrontmatter`. Body edits go through `callout.ts`. Links use `linkFor`. New notes use `newNote` skeletons and go in the folder that already holds that type for the campaign.

- Session body: headings `## Strong start`, `## Scenes`, `## Secrets and clues` inside the `bts-gm` callout. When `## Strong start` is missing it is inserted before `## Scenes`, not at the end. If the callout is missing, a foldable `> [!bts-gm]- GM notes` callout is added at the end (existing helper behaviour).
- Placeholders from the template (`<The first scene...>`, `- <Scene or beat.>`, `- [ ] <A secret...> ^s-a1b2c3`) are replaced, not kept beside real content.
- Session frontmatter: `bts-threads`, `bts-npcs`, `bts-locations`, `bts-encounters` (lists of quoted links), `bts-status`, `bts-steps-done`.
- New session (created from the entry): `bts-session`, `bts-status: planned`, `fc-date` from the previous session's `fc-end` or `fc-date`, as post-session does for its next session.

## Encounters and the builder seam

The encounter builder (#22) does not exist yet and the difficulty engine (#20, PR #29) is unmerged. This issue does not depend on either. It writes a valid encounter note by hand and names the point where they plug in.

Encounter note, matching `template-vault/_templates/encounter.md` and `schemas/encounter.schema.json`:

```
---
bts-type: encounter
bts-campaign: "[[Campaign]]"
bts-session: "[[Session 3]]"
bts-difficulty: moderate        # only when the DM chooses one, or the builder rates it
---

# Ambush at the Ford

<the DM's note, optional>

```encounter
name: Ambush at the Ford
creatures:
  - 1: Captain Bram Dowd
  - 4: Road Bandit
```
```

- The creature list comes from creature notes in the vault (`statblock: true`, `"true"` or `"inline"`, or `bts-type: creature`): campaign notes, `shared/` notes, and NPCs with a statblock. The DM picks a creature and a count. A creature name Initiative Tracker would misread (a comma, a colon, a line break) is cleaned: commas and line breaks become spaces, and a name that YAML would misparse is quoted. Tests parse the written block with `yaml` and check the shape, and run the written note through `validateNote` (no issues).
- `bts-xp`, `bts-party-level` and `bts-difficulty` are never invented. The DM may pick a difficulty (the schema's four values). They are filled in when a builder supplies a rating.
- Linking an existing encounter sets only its `bts-session` (to a link to this session), and only when it has none or the DM confirms replacing another.
- Initiative Tracker's setting "sync with Fantasy Statblocks" is not checked here (no settings read in this issue). The review screen shows no warning for it; the builder issue owns that warning, per its brief.

The seam, in `src/core/pre-session/encounter-builder.ts` (cross-issue interface for #22, and for #20's engine):

```ts
interface EncounterCreature { name: string; count: number }
interface EncounterSpec { name: string; creatures: EncounterCreature[]; notes?: string }
interface EncounterRating { difficulty?: "trivial" | "low" | "moderate" | "high"; xp?: number; partyLevel?: number; warnings: string[] }
interface EncounterBuilder {
  readonly id: string;                                  // "manual" for the built-in
  isAvailable(): boolean;                               // true only when build() works
  /** Open the builder; resolve to the encounter the DM made, or null if they cancelled. */
  build(request: { campaign: string; session: { number: number; name: string }; creatureNames: string[] }, signal?: AbortSignal): Promise<EncounterSpec | null>;
  /** Rate a spec. The built-in returns null, so no keys are written. #20's engine plugs in here. */
  rate(spec: EncounterSpec, ctx: { campaign: string }): Promise<EncounterRating | null>;
}
const manualEncounterBuilder: EncounterBuilder        // id "manual", isAvailable false, build and rate return null
```

The plugin exposes `encounterBuilder` (default `manualEncounterBuilder`) and `setEncounterBuilder()`, like `draftProvider`. The encounters step shows a "Build with <id>" button only when `isAvailable()`, and fills the form from the returned spec for the DM to edit. When `rate` returns a rating, its `difficulty`, `xp` and `partyLevel` are written to the new note's frontmatter, and its `warnings` show on the review screen. #22 supplies the implementation and the settings; this issue ships the interface, the manual default and the wiring.

## The AI seam

`DraftProvider` is reused unchanged except that `DraftKind` gains three additive members: `"strong-start"`, `"scene-ideas"`, `"secret-ideas"`. The strong start, scenes and secrets text boxes get a "Draft with <provider>" button only when the provider is available. The request's `context` carries what the step chose to show: last session's recap and the open thread names, nothing the DM did not see on screen. The result lands in the text box for editing and goes through the same preview. With the default `noModelProvider` no button appears.

## Architecture

Pure core, thin UI, in new folders. Shared pieces are shared only where both walkthroughs clearly need them.

```
src/core/edit/sheet.ts           (moved from post-session/plan.ts) Sheet, appendLine, hasKey, defined
src/core/edit/callout.ts         additive: readSection, readOpenSection, `before` option, placeholder fix
src/core/pre-session/
  context.ts                     PrepContext: briefing, suggestions, creatures, encounters (from index + notes)
  draft.ts                       PrepDraft (serialisable), completedSteps
  steps.ts                       step ids, order, titles, help, icons
  plan.ts                        buildPrepChangeSet(vault, ctx, draft) -> ChangeSet (pure)
  encounter-block.ts             the Initiative Tracker block and encounter note text
  encounter-builder.ts           the #22 seam and the manual default
src/ui/pre-session/
  prep-modal.ts                  modal shell (header, progress, body, footer, review, apply)
  steps/*.ts                     one form per step
src/main.ts                      two commands, two settings fields, two plugin fields (minimal edit)
styles.css                       a short `.bts-prep` block; the walkthrough shell reuses `.bts-walk`
```

The post-session modal, forms and review view are reused where they are already generic: `form-kit.ts` (inputs, checklist rows, list editors), `review-view.ts`, `ObsidianWritableVault`, `options.ts`, `skeletons.ts`, `linkFor`, `applyChangeSet`, `undoJournal`. `textArea` in `form-kit.ts` gets two additive changes: its `env` parameter is typed structurally (`{ctx, provider, session}`) and it accepts an optional `context` and returns the textarea. `PrepModal` is its own class rather than a generalisation of `WalkthroughModal`, to keep the parent's files stable while its PR is open. The two shells now duplicate about 150 lines of header, footer and apply plumbing. Merging them into one generic shell is a recorded follow-up for after #32 lands.

Flow is the same as post-session: the modal collects answers into a `PrepDraft`; on review the plugin re-reads notes, calls `buildPrepChangeSet`, and shows the result; apply writes through `WritableVault`, and stale files rebuild the review rather than discard answers.

Apply, journal and undo: `settings.lastPreSession` (a `Journal`) and `settings.preSessionDraft` mirror the post-session fields, so a run of each walkthrough can be undone independently. Commands: `pre-session` ("Run pre-session walkthrough") and `pre-session-undo` ("Undo last pre-session walkthrough"). No existing id, key or schema changes.

## Level 1 defaults, owner to confirm

1. The step list and order above, including `pre-brief` (read-only) and `pre-threads` ahead of scenes, and no rewards step.
2. Output is `bts-status: prepped` when any step is applied to a `planned` session.
3. Strong start is a section inside the `bts-gm` callout, text appended below an existing one, placeholders replaced.
4. Encounters: link or create notes by hand with a valid `encounter` block. No difficulty, XP or party level unless the DM picks a difficulty or a builder supplies a rating.
5. Linking an encounter writes its `bts-session`; no other field of that note.
6. The builder seam is the `EncounterBuilder` interface above. #22 owns the implementation. #20's engine is not imported; it plugs in through `rate`.
7. Prep and post-session keep separate journals, drafts and undo commands.
8. `PrepModal` is a separate class from `WalkthroughModal`; merging is a follow-up.
9. The AI seam gains three `DraftKind` values and nothing else.
10. Secrets are only added (never ticked or removed) in prep; ticking is post-session's job.

## Self-review (stress-test)

Review: Self-review by the proposer. The brief forbids the Agent tool for sub-sessions, and a nested worker costs more than the change warrants for a draft spec while the owner is away.

Strongest form: a seven-step prep walkthrough that proposes from what post-session wrote, so prep is mostly ticking and light editing, and every change is previewed and undoable.

Challenges:

- **Hand-written encounter blocks may not load in Initiative Tracker.** A bad name or YAML shape fails silently in the tracker. Mitigation: a single writer function, tested by parsing with `yaml` and by running `validateNote`; the shape is the same as `Ambush at the Ford` in the template vault, which was checked against the plugin source. Residual risk: it was never run in a live Initiative Tracker here. Check in S: open the written note in the sandbox and confirm the block renders as a code block, and say plainly that the tracker was not loaded.
- **Seven steps plus a brief is long on a phone.** Every step is skippable, and an untouched step behaves like Skip. The brief is one screen. Check in S: a run that fills only the strong start takes the brief, strong start, then Next six times to the review; if that is too slow the owner can drop steps, because each step is one function and one form.
- **Reading prose headings can break on hand-edited notes.** The heading matcher is the same one post-session uses and tolerates missing sections. The risk is a template that renames headings; the brief and suggestions then show empty states and writes add the heading. Test: sections missing, callout missing, CRLF, no trailing newline.
- **Moving `Sheet` out of `plan.ts` touches the parent branch.** It is a pure move with the post-session tests as the guard, in its own commit. If #32 changes at review, the rebase is small because only imports change.
- **A provider request leaks GM text.** The request carries only text shown on screen and the DM chooses to send it; the recap is player-facing. No model is called by default.

Concession: the step list is the owner's call. Step 1 (brief) and step 8 (places) are the likeliest to be cut.

Revised recommendation: keep the proposal, with the encounter-note validation test and the placeholder-replacement tests as named acceptance tests.

## Left to the builder

Exact copy, help text, the list order inside a step, CSS details, and the order of keys when a key is added to existing frontmatter (appended at the end).
