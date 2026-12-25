<!-- diataxis: explanation -->
# Strong Start import: design

Issue: doyled-it/behind-the-screen#30. The mapping contract is the "Strong Start mapping" table in [`docs/vault-standard.md`](../../vault-standard.md). This note settles how the importer applies it. It does not restate the table.

## Input contract

Strong Start (leethobbit/obsidian-strong-start-plugin, MIT) keeps note state under one frontmatter key, `lazyCampaign`. The contract is SCHEMA.md "contract 1.0" in that repo, read at commit `d36d33d82df22f93c62b5771c6e5901b1946a56b` (main on 2026-12-25). Readers are lenient: a scalar where a list is expected is a list of one, a number is text, `- Violence: off-screen only` (a YAML object) is the text it looks like, and `- [[Ann]]` (a nested list) is `[[Ann]]`. A secret can be a bare string. The importer reads the same way and never crashes on a bad field.

## Decisions

1. **In place, additive.** The importer edits each Strong Start note where it is. It inserts new `bts-` lines before the closing `---` of the frontmatter and appends new sections after the last body line. Every existing byte stays: the `lazyCampaign` key, every other key, every body line. Nothing is deleted or rewritten, so "originals untouched" holds as a byte-prefix property that tests assert.
2. **Idempotent by marker.** A note with `bts-type` is already standard and is left alone ("skip: already standard"). The second run finds no Strong Start note without `bts-type`, so the plan is empty.
3. **Never overwrite.** A key that already exists in the note's frontmatter is kept as is. The planner records a warning when the existing value differs from the mapped one.
4. **Self-validating plan.** The planner builds each note's new text, re-parses it, checks that every original key is still equal and that `validateNote` reports no error. A note that fails is not changed and carries a warning with the reason. So every imported note passes `validateNote`.
5. **Campaign resolution.** `bts-campaign` is the note's own `campaign` link, kept in the form written, when it resolves to a campaign note (Strong Start campaign or an already-standard one) by the vault standard's reader rule (link, else nearest ancestor folder, else the only campaign). A link that resolves to nothing falls back to the folder or only-campaign rule and writes a plain `"[[Campaign name]]"` link, with a warning. With no campaign at all, the note is skipped with a warning. A `table` with no `campaign` link gets no `bts-campaign` (it is shared), with no warning. Strong Start requires `campaign` on a monster, so a monster follows the general rule.
6. **Writer.** A new `WritableVault` (`VaultAdapter` plus `write(path, text)`) and `applyImportPlan` in this module. Each write is guarded: the file's current text must equal the text the plan was built from, or that note is reported as changed and skipped. On a write error, notes already written in this run are restored to their original text. The post-session lead is building a shared edit layer; this module should switch to it once it is on main.
7. **Dry run first.** The command builds the plan and shows a report in a modal. Apply is a separate button. Closing the modal changes nothing.

## Level 1 defaults (owner to confirm)

The mapping table leaves these open. Each choice loses nothing, because the original `lazyCampaign` stays in place.

- An absent status stays absent (`bts-status` is not written for a session, NPC, quest or campaign whose Strong Start status is absent). It is not defaulted to `prepped`, `alive`, `resolved` or `active`.
- A secret with no `id` gets `textId("s", text.trim())`, the same derivation Strong Start uses, so copies carried across sessions keep one id.
- A secret's reveal note is appended to its checklist line as ` (revealed: <note>)`.
- Ad-hoc `npcs` and `locations` strings and all `monsters` of a session go into the `## Strong Start fields` list of the session body. Session zero `done` ids go there as checked items.
- A monster's `flavor` that does not parse as `<Size> <type>` goes into `## Strong Start fields`, as do all the creature fields with no standard key.
- `session` that is missing or not numeric falls back to the number in a `Session N` file name. With neither, the note is skipped with a warning.
- A Strong Start campaign `id` that is missing becomes a slug of the note name, with a warning. A duplicate `bts-id` gets `-2`, `-3` and a warning.
- `level` outside 1 to 20, or not numeric, is dropped with a warning (the original stays).

## Body format

Added sections come after the existing body, separated by one blank line, in this order.

```markdown
> [!bts-gm] Secrets
> - [ ] The mill hides a shrine to Zargon. ^s-1c9d4e
> - [x] The mayor is a doppelganger. (revealed: Kara recognized the ring) ^s-8f3k2a

## Strong Start fields

- npcs:
  - Krek the ferryman
- monsters:
  - 4 × goblin
```

The callout is at the top level of the note, as the standard requires. The `## Strong Start fields` heading is written only when there is something to list.

## Out of scope

Reading `lazyCampaign` at runtime, writing it, deleting it, moving or renaming notes, Initiative Tracker or Fantasy Statblocks settings, and the later release's removal of the originals.
