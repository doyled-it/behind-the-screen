# Strong Start import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-time, dry-run-first importer that adds the vault standard's `bts-` keys to Strong Start `lazyCampaign` notes without deleting or rewriting anything.

**Architecture:** A pure planner in `src/core/import/strong-start/` reads a `VaultAdapter`, maps each Strong Start note to inserted frontmatter lines and appended body sections, self-validates the result, and returns an `ImportPlan`. A small writer applies a plan with a per-note guard and rollback. A thin command and modal in `src/ui/` and `src/main.ts` show the report and apply on confirm.

**Tech Stack:** TypeScript, `yaml` (already a dependency, YAML 1.1 via `parseNote`), `ajv` through `validateNote`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-strong-start-import-design.md`. The mapping contract is the "Strong Start mapping" table in `docs/vault-standard.md`. The input contract is SCHEMA.md of leethobbit/obsidian-strong-start-plugin at commit d36d33d82df22f93c62b5771c6e5901b1946a56b (a copy of the relevant rules is in the design note).

## Global Constraints

- Code in `src/core/` never imports `obsidian`. Read notes through `VaultAdapter`.
- The files in `schemas/` are the single source of truth. Do not copy them or change them.
- No em dashes anywhere (code, comments, docs, fixtures, commit messages). Conventional Commits, reference `#30`.
- Fixtures use invented content only. Nothing from any private vault.
- Never delete or rewrite an existing byte of a note: new frontmatter lines go before the closing `---`, new body sections go after the last body line.
- Existing command ids, settings keys, the manifest id and `schemas/` semantics do not change. Existing tests keep passing (update the one that counts commands).
- Run `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check` before the last commit of each task stream. Write tests first.
- Do not push. Do not merge.

## Review Focus

- A note with a body line that looks like frontmatter or a heading we add (`## Strong Start fields` already present): the importer still appends and the second run is a no-op because `bts-type` exists.
- CRLF notes and notes with no trailing newline: inserted lines use the note's newline style and the original bytes stay a prefix.
- `lazyCampaign` that is a string, a list or null; `type` that is not a string or unknown: the note is skipped or warned, never a crash.
- Unquoted dates and links in Strong Start frontmatter (`date: 2026-07-18`, `campaign: [[Mill]]`, read by YAML 1.1 as a Date and nested arrays): mapped to quoted strings.
- Two campaigns in one vault, a session whose `campaign` link points at the wrong or a missing note: resolved by the reader rule, warned, never mislinked silently.
- A frontmatter block whose last line is a block scalar or a flow collection: the inserted lines still parse and every original key is unchanged (the planner checks this and skips the note if not).

---

### Task 1: Tolerant readers

**Files:**
- Create: `src/core/import/strong-start/coerce.ts`
- Test: `tests/import/strong-start/coerce.test.ts`

**Interfaces:**
- Produces (all pure, none throw):
  - `isRecord(v: unknown): v is Record<string, unknown>`
  - `asText(v: unknown): string | undefined`: a non-empty trimmed string, or a finite number as text, else undefined.
  - `asNumber(v: unknown): number | undefined`: a finite number, or a numeric string such as `"4"` or `" 7 "`, else undefined.
  - `asList(v: unknown): unknown[]`: an array as is, undefined or null as `[]`, any other value as a list of one.
  - `readTextList(v: unknown): string[]`: `asList`, then each item to text per the Strong Start rules: string trimmed, number to text, a one-key object `{Violence: "off-screen only"}` to `"Violence: off-screen only"`, an array to `"[" + items joined by ", " + "]"` (so `[["Ann"]]` is `"[[Ann]]"` and `["spiders","snakes"]` is `"[spiders, snakes]"`); empty items dropped.
  - `asIsoDate(v: unknown): string | undefined`: a `Date` (UTC fields) or a string `YYYY-MM-DD` (after trim) that is a real calendar date, as a `YYYY-MM-DD` string; else undefined.
  - `asWikilink(v: unknown): string | undefined`: a string matching `^\[\[[^\[\]\n]+\]\]$` after trim, or a nested one-item array of that text read by YAML (`[["Mill"]]` becomes `"[[Mill]]"`); else undefined. A bare name with no brackets is not a link.
  - `textId(prefix: string, text: string): string`: the Strong Start derivation, cyrb53 with seeds `0xdeadbeef` and `0x41c6ce57`, multipliers `2654435761`, `1597334677`, `2246822507`, `3266489909`, result `` `${prefix}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}` ``. Comment that it matches MIT-licensed `src/lib/id.ts` in leethobbit/obsidian-strong-start-plugin so that carried secrets keep one id.
  - `slugify(text: string): string`: lowercase, runs of non `[a-z0-9]` to one `-`, trimmed of `-`.
  - `basename(path: string): string` (no folders, no `.md`) and `dirname(path: string): string`.
  - `interface Secret { id: string; text: string; revealed: boolean; archived: boolean; note?: string }` and `readSecrets(v: unknown): Secret[]`: each list item is a bare string (its text) or a record with `id`, `text`, `revealed`, `archived`, `note`; text via `asText` else `""`; id is the record's `asText(id)` when it matches `^[A-Za-z0-9][A-Za-z0-9-]*$`, else `textId("s", text.trim())` when text is non-empty, else the item is dropped; flags are true only for `=== true`; duplicate ids keep the first.

- [ ] **Step 1: Write failing tests** that pin each function with the examples above, plus: `asIsoDate(new Date("2026-07-18T00:00:00Z"))` is `"2026-07-18"`; `asIsoDate("2026-02-31")` is undefined; `asNumber("abc")` undefined; `readSecrets(["Plain secret", {id: "s-1a", text: "A", revealed: true, note: "n"}, {text: "A"}, {text: "A"}, 7])` gives three secrets (the two hand-written "A" are one id, so two rows after dedupe, plus the bare string), with the bare string's id equal to `textId("s", "Plain secret")`; `readSecrets({id: "s-x"})` is `[{id:"s-x", text:"", ...}]`; `textId("s", "x")` is stable across two calls and starts with `s-`.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/coerce.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `coerce.ts` to the signatures above.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): tolerant Strong Start field readers (#30)`.

### Task 2: Frontmatter and body patching

**Files:**
- Create: `src/core/import/strong-start/emit.ts`
- Test: `tests/import/strong-start/emit.test.ts`

**Interfaces:**
- Consumes: `parseNote(text)` from `src/core/frontmatter.ts`.
- Produces:
  - `emitEntries(entries: [string, unknown][], eol: string): string`: YAML lines, one `key: value` per entry, each ending in `eol`. Rules: numbers and booleans bare; a string is bare only when it matches `^[a-z][a-z0-9-]*$` and is not one of `true false yes no on off null y n`, else double-quoted with `JSON.stringify`; an array is `key:` then `  - item` lines (items emitted by the same scalar rule), and an empty array is not emitted; `undefined` and `""` values are not emitted.
  - `patchNote(text: string, entries: [string, unknown][], body: string): string | null`: returns the note with `entries` inserted as new lines immediately before the closing `---` line of the frontmatter, and `body` appended after the existing text. Returns `null` when the note has no frontmatter block or it did not parse. The newline style is the one the note uses (`\r\n` when the first line break is `\r\n`). If the existing text does not end with a newline, add one before the appended body. The body is appended after one blank line, and `body` itself uses `\n` and is converted to the note's newline style. When `body` is `""` nothing is appended and the original text is not given a new trailing newline. The result always starts with the original frontmatter text up to the closing `---` line exactly as it was, then the new lines, then the closing line and the original remainder.

- [ ] **Step 1: Write failing tests**: every scalar rule; an array; `\r\n` note; a note with no final newline; frontmatter that ends with a block scalar (`notes: |` plus an indented line) still parses with all original keys equal and the new keys present; `parseNote(result).frontmatter` equals `{...original, ...added}` for each case; result starts with the original frontmatter lines byte for byte (compare the substring before the insertion point); a note with no frontmatter returns `null`; empty `entries` and empty `body` returns the text unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/emit.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `emit.ts`. Find the closing line with the same pattern `parseNote` uses (`^---[ \t]*\r?\n[\s\S]*?(\r?\n)?---[ \t]*(\r?\n|$)`); insert at the start of the closing `---` line, making sure the last frontmatter line ends with a newline first.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): additive frontmatter and body patching (#30)`.

### Task 3: Per-type mappers

**Files:**
- Create: `src/core/import/strong-start/map.ts`
- Test: `tests/import/strong-start/map.test.ts`

**Interfaces:**
- Consumes: Task 1 readers, `PlannedNote`/`ImportWarning` from `types.ts`.
- Produces:
  - `STRONG_START_TYPES` is exported from `types.ts` (already there); `map.ts` imports it.
  - `interface MapInput { path: string; frontmatter: Record<string, unknown>; lazy: Record<string, unknown>; campaignLink: string | undefined; campaignIdTaken: ReadonlySet<string> }` where `lazy` is the `lazyCampaign` object and `campaignLink` is the resolved `"[[...]]"` link for the note's campaign (undefined for a campaign note and for a table that has none).
  - `interface Mapped { added: [string, unknown][]; body: string; warnings: ImportWarning[]; skip?: { reason: string; message: string } }`
  - `mapStrongStartNote(type: string, input: MapInput): Mapped`. The key order of `added` is `bts-type`, `bts-campaign`, then the type's keys in the table order below. A key already in `input.frontmatter` is not added; the mapper records a `key-exists` warning instead when the existing value is not equal to what would be added. A mapped value that fails its reader is not added and records a `bad-field` warning naming the Strong Start field. When a field is `undefined` there is no warning (absent is normal).

  Mapping per type (the table in `docs/vault-standard.md` is authoritative; this is how each row is applied):
  - `campaign`: `bts-type: campaign`, `bts-id` = `lazy.id` text with a leading `c-` dropped and passed through `slugify`; when missing, empty or already in `campaignIdTaken`, a slug of the note's file name (suffix `-2`, `-3`... until free) with an `id-adjusted` warning; `bts-standard: 1`; `bts-system` = `asText(lazy.system)`; `bts-status` = `lazy.status` when it is `active` or `archived`, else not written (bad value warns). No `bts-campaign`. No body.
  - `session`: `bts-session` = `asNumber(lazy.session)`, else the digits in `/(\d+)/` of the file name, else skip `no-session-number`; `bts-status` = `played` for `played`, `prepped` for `prep`, absent stays absent; `bts-played` = `asIsoDate(lazy.date)`; `bts-steps-done` = `readTextList(lazy.stepsDone)`; `bts-npcs` / `bts-locations` = the items of `readTextList(lazy.npcs)` / `readTextList(lazy.locations)` that are wikilinks (via `asWikilink`, which accepts `"[[X]]"` text; a link with an alias or path stays as written); the other items are listed in the body under `- npcs:` / `- locations:`; `monsters` items all go in the body under `- monsters:`. Secrets: `readSecrets(lazy.secrets)`, archived ones dropped, each as a line `- [ ] <text> ^<id>` (`[x]` when revealed), with ` (revealed: <note>)` before the block id when it has a `note`; the lines form one callout `> [!bts-gm] Secrets` where every line is prefixed `> `. An empty-text secret is written as `(no text)`. A second `\n` of text becomes a space.
  - `session-zero`: `bts-lines` / `bts-veils` = `readTextList(lazy.lines)` / `readTextList(lazy.veils)`; `done` ids (`readTextList`) become `- [x] <id>` lines in `## Strong Start fields`.
  - `pc`: `bts-player` = `asText(lazy.player)`, `bts-role` = `asText(lazy.role)`, `level` = `asNumber(lazy.level)` only when 1 to 20 (else `bad-field`).
  - `npc`: `bts-role` = text, `bts-location` = `asWikilink(lazy.location)` (a non-link text value warns `bad-field` and goes in the body as `- location: <text>`), `bts-status` = `lazy.status` when `alive` or `dead`, else not written.
  - `location`: only the common keys. The `## Aspects` body section is already in the note.
  - `quest`: `bts-type: thread`, `bts-kind: quest`, `bts-status` = `open` for `open`, `resolved` for `done`, absent stays absent.
  - `monster`: `bts-type: creature`, then `statblock: true`, `name` = the file name without `.md`, `cr` (a number, or a string such as `"1/8"` kept as the string; else `bad-field`), `ac` (number), `hp` (number), `size` and `type` from `flavor` when it matches `^\s*(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([A-Za-z][A-Za-z' -]*?)\s*(?:\(([^)]+)\))?\s*$` (case-insensitive; size capitalised as given, type lowercased, a parenthetical becomes `subtype`). Anything not mapped goes in `## Strong Start fields` as `- <field>: <value>` for `role`, `dc`, `profBonus`, `attacks`, `damagePerAttack`, `damageDice`, `damageTypes`, `abilities` (joined by `, `), `features` (joined by `, `), `template`, and `flavor` when it did not parse.
  - `table`: `bts-type: table`, `bts-table-id` = `slugify(asText(lazy.tableId))` when non-empty, else not written. `bts-campaign` only when `campaignLink` is defined.
  - The common `bts-campaign` is `input.campaignLink` for every type except `campaign` (and a table without one).
  - Body assembly: the secrets callout first (sessions), then, when there are list lines, `## Strong Start fields` followed by a blank line and the lines. Nested list items are indented two spaces under their `- <field>:` line. `body` is `""` when there is nothing; otherwise it starts with no leading newline and ends with `\n`.

- [ ] **Step 1: Write failing tests**, one `describe` per type, each with a minimal `lazy` object, asserting `added` as an exact list and `body` as an exact string (use the session example in the design note: it has linked and ad-hoc npcs, a revealed secret with a note, an archived secret, a bare-string secret). Include: unquoted date `new Date("2026-07-18T00:00:00Z")`; `session: "4"`; session with no number and file name `Session 12.md`; `stepsDone: "characters"`; `lines: "spiders"`; a pc with `level: 40` (warns, no `level`); a monster with `cr: "1/8"` and `flavor: "Large fiend"` (size `Large`, type `fiend`) and with `flavor: "mostly teeth"` (listed in the body); a monster with `ac: "high"` (`bad-field`); a campaign with `id: "c-4k2j9x"` gives `4k2j9x`, with no id gives the file-name slug and a warning, with a taken id gives `-2`; a frontmatter that already has `name: "Mine"` on a monster keeps it (`key-exists`); a quest `done` gives `resolved`; unknown `lazy.status` values warn.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/map.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `mapStrongStartNote` in `map.ts`, one small function per type.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): map each Strong Start type to bts- keys (#30)`.

### Task 4: Planner

**Files:**
- Create: `src/core/import/strong-start/plan.ts`
- Test: `tests/import/strong-start/plan.test.ts`

**Interfaces:**
- Consumes: `buildNoteIndex`-style reading (`isIndexablePath` from `note-index.ts`, `parseNote`), `resolveCampaign`/`Campaign` from `campaigns.ts`, `validateNote(path, text)` from `validator.ts`, Task 2 `patchNote`, Task 3 `mapStrongStartNote`.
- Produces: `planStrongStartImport(vault: VaultAdapter): Promise<ImportPlan>`.

Algorithm:
1. Read every indexable note (batches of 64, as `buildNoteIndex` does) and `parseNote` it. A note is a Strong Start note when its frontmatter has a `lazyCampaign` key. Count notes without one as `ignored`. Notes whose frontmatter did not parse are `ignored` too.
2. Campaign set: every note that already has `bts-type: campaign`, plus every Strong Start note whose `lazyCampaign.type` is `campaign` and has no `bts-type`. Build `Campaign[]` for resolution with `findCampaigns` over entries whose frontmatter is `{ "bts-type": "campaign", "bts-id": <the id the mapper will give> }`. Compute campaign ids first, in path order, passing the growing `campaignIdTaken` set (existing `bts-id` values start in it).
3. For each Strong Start note, in path order: a note with `bts-type` is skipped `already-standard`. A `lazyCampaign` that is not a record, or whose `type` is not in `STRONG_START_TYPES`, is skipped `unknown-type` with a warning. Otherwise resolve its campaign: take `asWikilink(lazy.campaign)`; call `resolveCampaign` with a note whose `bts-campaign` is that link; use the link as written when `via` is `bts-campaign`; otherwise use `"[[<campaign name>]]"` and add a `campaign-fallback` warning when the note had a link, or no warning when it had none; with no resolution, skip `no-campaign` (but a `table` and a `campaign` do not need one). A name that more than one campaign note shares is written in path form (`[[<path without .md>]]`).
4. Map with `mapStrongStartNote`. A `skip` from the mapper becomes a skipped note.
5. Build `after = patchNote(before, added, bodyAdded)`; `null` skips `unsafe-edit`. Self-check: re-parse `after`; every key of the original frontmatter must be `deepEqual` to its original value, and `validateNote(path, after).issues` must have no `error`; else skip `would-not-validate` (or `unsafe-edit` for the first failure) with the first error text in the warning, and `after = before`.
6. A skipped note has `added: []`, `bodyAdded: ""`, `after === before`.
7. Also export `summarizePlan(plan): { toImport: number; skipped: number; warnings: number; byType: Record<string, number>; ignored: number }`.

- [ ] **Step 1: Write failing tests** using `InMemoryVault`: (a) a three-note vault (campaign, session, npc, each unquoted link and date) plans as import with `after` passing `validateNote`; (b) the `before` text is a byte prefix of `after` up to the closing `---` line (frontmatter lines kept) and the body is a prefix of the new body; (c) planning a vault built from the `after` texts gives zero `import` actions (idempotent); (d) a session with no `campaign` in a vault with one campaign resolves via only-campaign with no warning; (e) a session in a two-campaign vault with no resolvable campaign skips `no-campaign`; (f) `lazyCampaign: "oops"`, `lazyCampaign: [1]`, `lazyCampaign: {type: "dragon"}` each skip `unknown-type` without throwing; (g) a note with a YAML parse error is ignored; (h) a note with `bts-type: npc` and `lazyCampaign` is `already-standard`; (i) two campaign notes that both lack ids get distinct `bts-id`; (j) a non-SS note with a plain `bts-type` is counted in `ignored` and not in `notes`; (k) a note with an existing top-level `type: foo` and a session type skips `would-not-validate`; (l) `summarizePlan` counts.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `plan.ts`.
- [ ] **Step 4: Run** the same command and then `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): plan the Strong Start import with self-validation (#30)`.

### Task 5: Fixtures, goldens, idempotency, malformed input

**Files:**
- Create: `fixtures/strong-start/before/**` (invented vault, one campaign "Ashfall Reach" and one second campaign "Tidewater" for the multi-campaign and fallback cases), `fixtures/strong-start/after/**` (the expected result, same paths), `fixtures/strong-start/README.md` (what the fixtures are; all content invented).
- Test: `tests/import/strong-start/golden.test.ts`

The `before` vault has at least: one note of each of the nine types; a session with every field (linked and ad-hoc npcs and locations, monsters, secrets with a note, archived and hand-written ones, `stepsDone`, an unquoted date, unquoted links); a session with only the minimum fields; a campaign with no id; a monster whose `flavor` parses and one that does not; an NPC with a statblock-style body; a table with `tableId` and one without; a CRLF note; a note with no trailing newline; an already-standard note (`bts-type: npc`, no `lazyCampaign`); a note with both `bts-type` and `lazyCampaign`; a plain note with no frontmatter; a note under `_templates/` (ignored); and a malformed set (`lazyCampaign` of the wrong type, bad numbers, bad status values, a `campaign` link to nothing).

- [ ] **Step 1: Write the test**: build `NodeFsVault` over `fixtures/strong-start/before`; `planStrongStartImport`; for every planned import, `after` equals the file at the same path in `fixtures/strong-start/after`; every file not planned (or skipped) is identical to its `before`; every `after` text passes `validateNote` with zero errors; `before` is a prefix-preserving edit (original frontmatter lines and every body line appear unchanged, in order); planning over an `InMemoryVault` of the `after` texts has zero `import` actions and the same text; each planned note's `lazyCampaign` object is `deepEqual` before and after; the malformed notes produce warnings and no throw; the mixed-vault already-standard notes are untouched.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/golden.test.ts`. Expected: FAIL (no `after` yet).
- [ ] **Step 3: Generate the `after` files** with a one-off script kept in the scratchpad (not committed) that writes `plan.notes[i].after`, then read every generated file by hand against the mapping table and fix the planner, not the file, when a file is wrong.
- [ ] **Step 4: Run** the golden test and the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `test(import): Strong Start fixtures and goldens (#30)`.

### Task 6: Writer

**Files:**
- Create: `src/core/import/strong-start/apply.ts`
- Test: `tests/import/strong-start/apply.test.ts`; add `tests/helpers/writable-vault.ts` (an in-memory `WritableVault` that can be told to fail on a path, counting writes).

**Interfaces:**
- Consumes: `WritableVault`, `ImportPlan`, `ApplyResult` from `types.ts`.
- Produces: `applyImportPlan(vault: WritableVault, plan: ImportPlan): Promise<ApplyResult>`. For each note with `action: "import"`, in order: read the file; when its text is not equal to `before`, record it in `conflicts` and go on; else `write(path, after)` and push to `written`. When a write rejects: restore every path in `written` to its `before` text (best effort, each restore in its own try, restored paths in `rolledBack`), stop, and return `failed`. Skipped notes are never read or written. Add the comment that this module should move to the shared edit layer once it is on main.

- [ ] **Step 1: Write failing tests**: all written and equal to `after`; a changed note is a conflict and untouched; a failing write on the third note restores the first two to `before` and reports `failed` and `rolledBack`; a restore that also fails does not throw; a skipped note is never written; applying twice (second plan from the new vault) writes nothing.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/apply.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `applyImportPlan`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): guarded writer with rollback (#30)`.

### Task 7: Dry-run report

**Files:**
- Create: `src/core/import/strong-start/report.ts`
- Test: `tests/import/strong-start/report.test.ts`

**Interfaces:**
- Produces: `formatImportReport(plan: ImportPlan): string`, plain text with `\n`. Layout, exactly:
  1. First line `Strong Start import (dry run)`.
  2. A line `Notes to import: N, skipped: S, warnings: W, not Strong Start: I`.
  3. One line per type that has imports: `  <type>: <count>` in the `STRONG_START_TYPES` order.
  4. When something imports, a blank line, `Changes`, then per imported note `  <path>` followed by one line per added key `    + <key>: <value as plain text: String(value), arrays joined by ", ">` and, when the body grew, `    + body: <number of lines> lines`.
  5. When anything is skipped, a blank line, `Skipped`, and `  <path>: <reason>` lines.
  6. When there are warnings, a blank line, `Warnings`, and `  <path>: <code>: <message>` lines.
  7. When nothing imports, the line `Nothing to import.` after the summary line instead of `Changes`.
  Ends with one newline. Deterministic: notes are in plan order.

- [ ] **Step 1: Write failing tests** with a hand-built `ImportPlan` for each layout case (imports only, skips and warnings, nothing to import) comparing exact strings.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/report.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `formatImportReport`. The type order comes from `STRONG_START_TYPES`, which is already exported from `types.ts`. It does not depend on Task 2 or 3.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(import): dry-run report text (#30)`.

### Task 8: Modal and Obsidian writer (stream B)

**Files:**
- Create: `src/ui/strong-start-import-modal.ts`
- Modify: `src/ui/obsidian-vault-adapter.ts` (add `ObsidianWritableVault`), `styles.css`, `tests/mocks/obsidian.ts`
- Test: `tests/import/strong-start/modal.test.ts`, `tests/obsidian-writable-vault.test.ts`

**Interfaces:**
- Consumes: `ImportPlan`, `ApplyResult`, `WritableVault` from `types.ts`; `formatImportReport` from `report.ts` (Task 7; if it is not on your branch yet, build the modal against the signature and test with a plan whose report you compute by calling the real function once Task 7 is committed on your branch, as you do Task 7 first).
- Produces:
  - `ObsidianWritableVault extends ObsidianVaultAdapter implements WritableVault`: `write(path, text)` uses `app.vault.process(file, () => text)` on the `TFile` and rejects when there is no file. Its `read` returns the on-disk text through `app.vault.read` (not `cachedRead`), so the writer's guard sees the real current text. The existing `ObsidianVaultAdapter` keeps `cachedRead`.
  - `StrongStartImportModal extends Modal` with constructor `(app: App, plan: ImportPlan, onApply: () => Promise<ApplyResult>)`. `onOpen` fills `contentEl`: a title `Import from Strong Start`, the report text in an element of class `bts-import-report`, and two buttons: Apply (class `mod-cta`, icon `check` via `setIcon`) and Cancel. Apply is absent when the plan has no `import` action. Pressing Apply disables both buttons, awaits `onApply`, then shows a result line (`Imported N notes.`, plus a line for conflicts and for a failure with its rollback) and a Close button. Cancel and the modal's own close change nothing. No emoji.
  - Mock additions (extend, do not replace): `MockApp.vault.read`, `vault.process(file, fn)` (stores `fn(current)` into `files[path].text`), `Modal.contentEl` and `titleEl` as `MockEl`, `Modal.open()` calls `onOpen()` and `close()` calls `onClose()`, `MockEl.createEl("button", {cls, text})` with `disabled` and click through `dispatch("click")`.

- [ ] **Step 1: Write failing tests**: modal shows the report text, has Apply only when something imports, Apply calls `onApply` once and shows the result, a second click does nothing, Cancel does not call it; `ObsidianWritableVault` writes through `process`, reads through `read`, and rejects for a missing file.
- [ ] **Step 2: Run** `npx vitest run tests/import/strong-start/modal.test.ts tests/obsidian-writable-vault.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above and the styles (monospace report, scroll, theme variables only).
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check`. Expected: all exit 0.
- [ ] **Step 5: Commit** `feat(import): dry-run modal and Obsidian writer (#30)`.

### Task 9: Command wiring and docs (lead, after Tasks 4, 6, 7 and 8 are merged)

**Files:**
- Create: `src/core/import/strong-start/index.ts` (re-exports `planStrongStartImport`, `summarizePlan`, `applyImportPlan`, `formatImportReport` and the types)
- Modify: `src/main.ts`, `tests/plugin.test.ts`, `AGENTS.md`, `docs/vault-standard.md`

- Command id `import-strong-start`, name `Import from Strong Start`: builds the plan with `ObsidianWritableVault`, shows `new Notice("No Strong Start notes found")` when `plan.notes` is empty, else opens the modal; `onApply` calls `applyImportPlan`, then `this.refresh()`. Existing command ids stay.
- `tests/plugin.test.ts`: the command-count test expects two commands with `select-campaign` unchanged; the new command shows the Notice with no Strong Start notes, opens a modal and writes nothing until Apply, and a second run after Apply reports nothing to import.
- `AGENTS.md`: a short "Strong Start import" paragraph. `docs/vault-standard.md`: under the mapping table, "How the importer reads the table", the Level 1 defaults list of the design note.
- Commit `feat(import): Import from Strong Start command (#30)`.
