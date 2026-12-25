# Post-session walkthrough: design

Status: draft for gate D. Written by the `post-session` lead (issue #11). The owner has not seen it. Every choice marked "level 1 default, owner to confirm" was settled by the lead on its recommendation and needs the owner's yes before the issue passes D and U.

## Intent

After a session the DM has to capture what happened and feed it into the world: the session note, NPCs, threads, loot, locations and the calendar. Today that is eight notes to open by hand. The walkthrough asks for each piece in turn, shows every change as a diff, and writes plain Markdown and frontmatter that follows the vault standard. It works with no model, on desktop and on mobile.

## Goals

- One command runs a step-by-step modal. Each step can be skipped, and skipping writes nothing.
- Nothing is written until a final review screen shows every change as a diff. The DM can drop a file from the change set before applying.
- One apply, one undo.
- Output is plain notes. The vault works the same with the plugin removed.
- The walkthrough is fully usable on a phone.
- A small seam lets the optional AI issue (#13) draft text without touching the steps.

## Non-goals

- Pre-session prep (a sibling issue), the AI provider itself (#13), importing from Strong Start, publishing.
- Editing another plugin's settings. The calendar update writes notes only; Calendarium's `data.json` is never touched.
- Vault-owned templates. New notes use built-in skeletons that match `template-vault/_templates/` (level 1 default, owner to confirm; lesson 4 of the prior-art report says to let users own templates, so this is a recorded gap for a later issue).
- Fixing a vault that breaks the standard. The walkthrough reads leniently and writes strictly.

## Anti-goals

- Writing without a preview. Overwriting a note edited since the preview. Leaking GM text: every GM-only line the walkthrough writes goes inside a `bts-gm` callout, and only the recap is written in the open.
- A model call the DM did not choose.

## The step list (gate D)

Ids are written to the session note's `bts-steps-done` with a `post-` prefix so they never clash with the prep walkthrough's ids (Strong Start used `characters`, `scenes`, `secrets`, and so on).

| # | Id | Asks | Writes |
|---|---|---|---|
| 0 | (entry) | Which session. Default: the lowest-numbered session that is not `played`, else the latest played. Any session can be chosen. If the campaign has none, offer to create Session 1. | nothing |
| 1 | `post-when` | Real date played (default today), who attended (PC checklist, default last session's attendance, else active PCs), in-world start `fc-date` and end `fc-end`. Optional: dated in-world events (name, date, description). | Session: `bts-status: played`, `bts-played`, `bts-pcs-present`, `fc-date`, `fc-end`. Optional new event notes with `fc-date`. |
| 2 | `post-log` | What happened, free text (GM log) and the player recap (what the table can be told). | GM text appended under `## Log` inside the `bts-gm` callout. Recap replaces the template placeholder in `## Recap`, or is appended below existing text. |
| 3 | `post-secrets` | Tick the secrets that were revealed. For the rest, choose which carry forward. | Ticks `[x]` by block id. Copies chosen unrevealed secrets, same block id, into the next session's `## Secrets and clues` (created if missing; ids already there are skipped). The original lines stay as they are. |
| 4 | `post-npcs` | NPCs met or changed. Per NPC: status, location, a one-line update. Or add a new NPC (name, role). | Session `bts-npcs`. NPC note: `bts-status`, `bts-location`, `bts-first-seen` if missing, a dated line in the body. New NPC notes from the skeleton. |
| 5 | `post-threads` | Threads opened, advanced or resolved. Per thread: action and a line. Or add a new thread (name, kind). | Session `bts-threads`. Thread note: `bts-status`, `bts-closed` on resolve, a dated line. New thread notes with `bts-opened`. |
| 6 | `post-loot` | Loot handed out: item, holder (PC, NPC or place), value, rarity. Or change an existing item's holder and status. | New loot notes with `bts-found`. Existing loot: `bts-holder`, `bts-status`. |
| 7 | `post-places` | Locations visited (checklist), optionally a new location (name, parent, kind). | Session `bts-locations`. New location notes. |
| 8 | `post-next` | Seeds for the next session (one per line). Option: create the next session note if there is none, and set its `fc-date` from this session's end date. | Bullets under `## Scenes` in the next session's `bts-gm` callout. New session note, `bts-status: planned`. |
| 9 | (review) | The full change set as per-file diffs, each with an include box. Apply or go back. | The apply. Adds each completed step's id to `bts-steps-done`. |

Step 3 depends on knowing the next session. If there is none and step 8 will not create one, the carry-over writes nothing and the review screen says so.

A skipped step is not added to `bts-steps-done`, so a later run can still offer it. Re-running the walkthrough on the same session is safe: every write is idempotent (lists are deduplicated, ticks are by block id, dated lines are keyed by session so a repeat does not duplicate).

Calendar rule, from the standard: the campaign's "now" is the `fc-end` (else `fc-date`) of its latest played session, so writing the session's dates is the calendar update. Calendarium reads them. Events are the only other dated notes.

## Where text goes (what each step edits)

The walkthrough edits only the keys and headings named here. It finds them by name, tolerates their absence (it adds them), and leaves everything else byte-for-byte alone.

- Frontmatter keys: the table above. Writes use strict forms: links `"[[Name]]"`, dates quoted `"YYYY-MM-DD"`, lists as YAML sequences, no empty keys.
- Body: inside the `bts-gm` callout, the headings `## Secrets and clues`, `## Log`, `## Scenes`. Outside it, `## Recap`. If the callout is missing, a foldable `> [!bts-gm]- GM notes` callout is added at the end of the session body.
- Links use the shortest unambiguous form: the bare name when it is unique among the vault's notes, else the full path without `.md` (the standard's rule for multi-campaign vaults).
- New notes go in the folder that already holds that note type for the campaign, else `<campaign folder>/<type folder>/`. Names that collide get a numeric suffix.
- Line endings and trailing newline of each edited file are kept.

## Architecture

Pure core, thin UI, in the post-session module folders. Generic pieces live apart so the pre-session walkthrough can reuse them.

```
src/core/edit/               generic, no obsidian import
  frontmatter-edit.ts        patch keys of a note, keep the rest of the YAML as written
  callout.ts                 read and edit sections inside a bts-gm callout; tick tasks by block id
  links.ts                   shortest unambiguous wikilink
  changes.ts                 ChangeSet, line diff, apply (checked), undo journal
  writable-vault.ts          WritableVault: VaultAdapter + create + modify(expectedBefore)
src/core/post-session/       the walkthrough's logic
  context.ts                 CampaignContext from the note index: sessions, PCs, NPCs, threads, loot, places
  pick-session.ts            default session and next session
  draft.ts                   Draft: the DM's answers, one optional slot per step (JSON, serialisable)
  steps.ts                   step ids, order, titles, help text, completeness
  plan.ts                    buildChangeSet(context, draft) -> ChangeSet (pure; one function per step)
  draft-provider.ts          the AI seam (below)
src/ui/post-session/         thin Obsidian wiring
  walkthrough-modal.ts       the modal shell: header, progress, body, footer; step forms
  review-view.ts             diff view and include boxes
  obsidian-writable-vault.ts vault.create / vault.process
src/main.ts                  two commands, one settings field (minimal edit)
styles.css                   a `.bts-walk` block appended
```

Flow: the modal collects answers into a `Draft`, which only holds data. On the review step the plugin re-reads the notes it needs, calls `buildChangeSet`, and shows the result. Apply writes through `WritableVault`. No step touches the vault directly, so every step is testable as `plan(context, draft)` with `InMemoryVault`.

`ChangeSet` is a list of `{ path, kind: "create" | "modify", before?, after }`.

### Apply and undo

- Apply first checks that every modified file still equals its `before` and every created path is still free. If any check fails nothing is written and the review is rebuilt from fresh reads with a notice ("Session 2 changed while you were working").
- Apply then runs `modify` through `vault.process` (atomic) and `create` through `vault.create`, and records a journal `{ at, label, files: [{ path, kind, before?, after }] }` in the plugin's `data.json` under `lastPostSession` (one run is kept).
- Command `Undo last post-session walkthrough` restores each modified file to `before` and deletes each created file, but only when the file still equals the `after` that was written. A file edited since is left alone and listed in a notice. A deleted-by-undo note is moved to the system trash, not unlinked.
- The journal holds note text, so `data.json` can hold GM text. It stays in the DM's own config folder and is never published or sent anywhere. Obsidian's File Recovery core plugin remains a second safety net; the docs say so.
- The draft is autosaved to `data.json` (`postSessionDraft`) on each step change and cleared on apply or discard, so a dismissed modal on mobile can resume. A saved draft is offered when the same campaign and session are chosen.

### The AI seam (cross-issue interface for #13)

```ts
type DraftKind = "log" | "recap" | "npc-update" | "thread-update" | "next-seeds";
interface DraftRequest {
  kind: DraftKind;
  campaign: string;          // name
  session: { number: number; name: string };
  input: string;             // the DM's rough notes for that field
  context: { label: string; path: string; text: string }[];  // existing note text the step chose to include
}
interface DraftProvider {
  readonly id: string;                         // "none" for the built-in
  isAvailable(): boolean;
  draft(request: DraftRequest, signal?: AbortSignal): Promise<string | null>;
}
const noModelProvider: DraftProvider;          // id "none", isAvailable false, draft returns null
```

The plugin exposes `draftProvider` (default `noModelProvider`) and `setDraftProvider()`. A text step shows a "Draft with <provider>" button only when `isAvailable()`. The result is placed in the text box for the DM to edit and is never written directly; it goes through the same preview as everything else. The request object is the full outbound payload, so #13 can show it before sending. #11 ships only the interface, the no-model implementation and the button wiring.

## Screens and acceptance criteria (gate S)

Layout: one modal, `.bts-walk`. Header: step title and "Step 3 of 9" with a progress bar (a real `<progress>`, plus text). Body: the step form. Footer: Back, Skip, Next (Next is "Review" on the last input step and "Apply" on the review screen). Obsidian's own modal, `Setting` rows and CSS variables only. Icons come from `setIcon` (lucide). No emoji, no custom fonts, no colour-only meaning (diff lines carry +/- markers).

Acceptance criteria, each checked at desktop width and at about 390 px wide in S:

1. The modal opens from the command palette with the active campaign's default session selected; with no active campaign it says so and opens the campaign picker.
2. Every step shows what it will write in one line of help text.
3. Skip advances and writes nothing. Back keeps the entered answers. Closing the modal keeps the draft.
4. Footer buttons are always visible; the body scrolls. Touch targets are at least 44 px high on mobile. Nothing needs hover.
5. Checklists (attendance, secrets, locations) are native checkboxes with visible labels and a focus ring.
6. The review screen shows one diff per file with a created or modified badge and an include box, and the summary count ("5 notes changed, 1 created").
7. Apply writes exactly what the review showed; Undo restores it.
8. Empty states read clearly: a campaign with no NPCs, no threads, no PCs.
9. Light and dark themes both read correctly (CSS variables only).

### Gate S results (run 2026-12-25)

Run in a sandboxed Obsidian 1.15.0 on a scratch copy of `template-vault/` (separate user data dir, scratch HOME), driven through the debug port. Desktop at 1024 px wide, phone at 390 px wide with Obsidian's mobile emulation (`is-mobile`), dark and light themes. Screenshots are in `docs/screens/post-session/` (invented template content only): `desktop-1-when` to `desktop-9-review`, `phone-1-when` to `phone-9-review`, `light-3-secrets`, `light-9-review`.

1. Pass on screen: the command opened on Session 2 (the lowest unplayed session). The no-campaign path is covered by tests only.
2. Pass: every step shows its one-line help under the title.
3. Pass for draft: the draft was autosaved to `data.json` while stepping. Skip and Back are covered by tests, not screened.
4. Pass: header and footer stay put while the body scrolls, at both widths. Buttons and checkboxes are large on the phone.
5. Pass: native checkboxes with visible labels in the attendance, secrets, NPC, thread and place lists.
6. Pass: five files in the review (`3 notes changed, 2 created`), each with a Created or Modified badge, an include box and +/- markers.
7. Pass: Apply wrote the notes shown in the review (checked by reading Session 2 and Session 3 back). Undo restored the vault byte for byte against the template (`diff -r` empty) and removed the created notes.
8. Not screened. Empty states are covered by `tests/post-session/walkthrough.test.ts`.
9. Pass: both themes read correctly. S found the progress track dark in the light theme; fixed in `styles.css` with `--background-modifier-border`.

Observations, not blockers: the modal changes height between steps because it sizes to its content; the add-item cards on the loot step put labels above short inputs, which is dense but readable.

Gate R round 1 and the scoped re-review are done. Re-review findings 1, 2, 3 and 5 are fixed (rollback now continues past one failure and names every file it could not restore, a created file edited since is not deleted, a write error shows its real cause instead of the "changed while you were working" notice, a multi-line draft on a one-line field is shown as stored). Finding 4 is deferred: a write that throws after it partly wrote is not restored, because the adapter cannot tell us what it wrote.

## Approaches considered

1. **Preview everything, apply once (chosen).** Steps collect answers; one diff screen; one undo. Costs a plan layer, but every step is a pure function and the DM sees all writes before any happens.
2. Write at the end of each step. Simpler UI, but a half-finished run leaves a half-updated vault, previews are per step, and undo has no single unit.
3. Open each note in the editor with a pre-filled block. Least code, but it is not a walkthrough and cannot work through a phone-sized modal.

## Level 1 defaults, owner to confirm

These need the owner's answer at D (or U for the UI ones). Each is the lead's recommendation and is what the build follows.

1. The nine-step list and its order above, including `post-places` and `post-next` as separate steps.
2. Preview all, apply once, one undo (approach 1).
3. Undo: journal in `data.json`, last run only, never overwrites a file edited since.
4. GM log goes under `## Log` in the callout; the player recap goes in `## Recap`.
5. Secret carry-over copies with the same block id into the next session and leaves the original; on by default for every unrevealed secret.
6. Calendar means session `fc-date` and `fc-end` plus optional event notes. No Calendarium settings are written. The next session's `fc-date` is suggested from this session's end date, only when it has none.
7. New notes use built-in skeletons; the vault's `_templates` are not read in 0.1.
8. Step ids use the `post-` prefix in `bts-steps-done`.
9. The next session note is created only when the DM ticks the box in step 8.
10. The AI seam is the interface above, and #13 owns the implementation and the settings.

## Self-review (stress-test)

Review: Self-review by the proposer. The brief forbids the Agent tool, and a nested worker costs more than the change warrants for a draft spec while the owner is away.

Strongest form: a nine-step guided capture with a single reviewed apply, built on pure planning functions, so the DM trusts it because they see every change.

Challenges:

- **A single apply makes a long session of answers vulnerable to a stale vault.** If the DM edits a note in another pane mid-walkthrough, apply is refused. Mitigation: the review step re-reads notes just before building the diff, and the refusal rebuilds the review rather than discarding answers. Check: a test that edits a file between plan and apply.
- **Nine steps may feel like a chore.** Every step is skippable and answers are optional, but nine screens is a lot at the table's end. Mitigation: the Next button on an untouched step behaves like Skip, and the progress bar shows the end. Check in S: a run that skips everything but the log takes four taps.
- **Editing YAML and callout text risks damaging user notes.** This is the real risk. Mitigation: frontmatter edits go through `yaml`'s document API so untouched lines stay as written; body edits are anchored to named headings and block ids; a test round-trips every template-vault note with a no-op edit and requires byte equality; the validator runs on every written note in tests.
- **Undo journaling GM text in `data.json`** is a privacy surface. It stays local and only holds text the walkthrough wrote or replaced. The alternative (no undo beyond File Recovery) is worse for a DM on a phone.
- **Secrets in a session are matched by block id**, but a vault written by hand may have none. Mitigation: a task without an id is shown, can be ticked by line, and gets a new `^s-xxxxxx` id when carried forward.

Concession: the step list is the owner's call and may shrink. The architecture does not depend on it: each step is one function and one form.

Revised recommendation: keep the proposal, with the stale-file test and the no-op round-trip test as named acceptance tests.

## Left to the builder

Exact copy and help text, the diff algorithm (a plain LCS over lines), CSS details, and the ordering of keys when a key is added to existing frontmatter (appended at the end).
