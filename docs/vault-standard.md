<!-- diataxis: reference -->
# Vault standard, version 1

The Behind the Screen vault standard is a folder layout and a set of frontmatter keys for campaign notes. Every rule here is plain Markdown and YAML frontmatter, so the notes work in Obsidian, Dataview, Fantasy Statblocks, Initiative Tracker and Calendarium with no Behind the Screen plugin installed.

This page is reference. For the reasoning, read the [design](superpowers/specs/2026-12-24-vault-standard-design.md). To try the standard, copy [`template-vault/`](../template-vault/). Machine-readable rules are in [`schemas/`](../schemas/) and test data is in [`fixtures/`](../fixtures/).

Pinned plugin versions: Fantasy Statblocks 4.10.x, Initiative Tracker 13.2.x, Calendarium 2.1.x, Dataview 0.5.x. Facts about those plugins were checked against their source at 4.10.3, 13.2.1, 2.1.0 and 0.5.68; they were not run in a live Obsidian for this page.

## Key rules

| Rule | Why |
|---|---|
| Our keys start with `bts-`. | Other plugins own bare keys such as `type`, `status` and `source`. |
| A note has no bare `type`, except a creature note, where `type` is the Fantasy Statblocks creature type. | Fantasy Statblocks reads `type` on any note with `statblock: true`. |
| Keys are lowercase kebab-case, with no spaces or dots. | Dataview normalises other forms and cannot use keys with spaces as written. |
| Every link is quoted: `"[[Page]]"`. Every date is a quoted string: `"2026-12-20"`. | An unquoted `[[Page]]` is parsed as nested YAML. A bare date can shift by time zone. |
| Omit a key rather than leave it empty. | An empty key is `null` in Dataview and compares oddly. |
| Frontmatter only. No inline `key:: value` fields, no code blocks that hold state. | Inline fields work only with Dataview. |
| A note without `bts-type` is not ours. Tools leave it alone. | Spell, bestiary, map and handout notes stay as they are. |
| Readers are lenient and writers are strict. | A vault written by a newer minor version still opens in an older tool. |

## Folder layout

One layout serves every vault, including a vault with a single campaign. Folders are tidy defaults. Tools find notes by `bts-type`, so moving a note never changes what it is.

```
campaigns/<campaign-slug>/
  <Campaign name>.md       campaign (folder note)
  Session zero.md          session-zero
  sessions/  pcs/  npcs/  locations/  factions/  threads/
  loot/  events/  encounters/  creatures/
shared/
  creatures/               bestiary notes any campaign may use
  tables/
_templates/                note skeletons
```

## Tying a note to its campaign

| Item | Rule |
|---|---|
| `bts-campaign` | Quoted wikilink to the campaign note. Required on every note except `campaign`. Optional on creature and table notes under `shared/`, which belong to no campaign. |
| `bts-id` | On the campaign note. A lowercase kebab slug that never changes. The site, the intake token and the publisher use it, so renaming the note breaks nothing. |
| Reader resolution | `bts-campaign`, else the nearest ancestor folder holding a campaign note, else the only campaign in the vault. |
| Writer rule | Always write `bts-campaign`. |
| Same-named notes | Allowed across campaigns (two `Session 1` notes). Tools write links with Obsidian's link generator, which adds a path when a name is ambiguous. When you write a link by hand in a multi-campaign vault, use the path form: `"[[campaigns/alpha-road/sessions/Session 1]]"`. |

## Keys by note type

Every type also accepts `bts-visibility`, `aliases` and `tags`. "Req" means required. Enum values are lowercase; a reader treats an unlisted value as unknown, and a writer emits only listed values.

### campaign

| Key | Value | Req |
|---|---|---|
| `bts-type` | `campaign` | yes |
| `bts-id` | kebab slug | yes |
| `bts-standard` | `1` | yes |
| `bts-system` | free string, advisory (for example `dnd5e-2024`) | |
| `bts-status` | `active`, `paused`, `archived` | |
| `bts-calendar` | name of the Calendarium calendar this campaign uses | |
| `bts-publish` | `true` or `false`. Opts the campaign in to publishing. Only the boolean `true` counts; see Spoiler control. | |

### session-zero (one per campaign)

| Key | Value |
|---|---|
| `bts-lines` | list of strings (hard limits) |
| `bts-veils` | list of strings (handled off screen) |

### session

| Key | Value | Req |
|---|---|---|
| `bts-session` | number, the ordering key | yes |
| `bts-status` | `planned`, `prepped`, `played` | |
| `bts-played` | real-world date, quoted | |
| `fc-date`, `fc-end` | in-world dates, quoted `YYYY-MM-DD` | |
| `fc-calendar` | one calendar name, a string | |
| `bts-steps-done` | list of walkthrough step ids | |
| `bts-pcs-present`, `bts-npcs`, `bts-locations`, `bts-threads`, `bts-encounters` | lists of quoted links | |

### pc

| Key | Value |
|---|---|
| `name`, `hp`, `ac`, `level`, `modifier`, `statblock-link` | the keys Initiative Tracker reads from a linked player note |
| `bts-player` | the player's own name. Never published. |
| `bts-class`, `bts-ancestry`, `bts-role` | free strings |
| `bts-status` | `active`, `retired`, `dead` |

Initiative Tracker keeps its player list in its own `data.json`. A PC note becomes an Initiative Tracker player only when you link it in that plugin's settings. Behind the Screen never writes another plugin's settings.

### npc

| Key | Value |
|---|---|
| `bts-role` | free string |
| `bts-location` | quoted link |
| `bts-factions` | list of quoted links |
| `bts-status` | `alive`, `dead`, `missing`, `unknown` |
| `bts-first-seen` | quoted link to a session |

An NPC that needs stats is also a creature note: add `statblock: true` and the Fantasy Statblocks fields to the same note.

### location

| Key | Value |
|---|---|
| `bts-parent` | quoted link; builds region, settlement, site |
| `bts-kind` | free string |

### faction

| Key | Value |
|---|---|
| `bts-goal` | string |
| `bts-status` | `active`, `dormant`, `destroyed` |

### thread

| Key | Value |
|---|---|
| `bts-kind` | `quest`, `mystery`, `threat`, `hook`, `other` |
| `bts-status` | `open`, `dormant`, `resolved` |
| `bts-opened`, `bts-closed` | quoted links to sessions |

### loot

| Key | Value |
|---|---|
| `bts-status` | `unclaimed`, `held`, `used`, `lost` |
| `bts-holder` | quoted link to a PC, NPC or location |
| `bts-found` | quoted link to a session |
| `bts-value`, `bts-rarity` | free strings |

### event

An in-world dated happening that is not a session.

| Key | Value | Req |
|---|---|---|
| `fc-date` | quoted date | yes |
| `fc-end`, `fc-calendar`, `fc-display-name`, `fc-category`, `fc-description` | Calendarium keys | |
| `fc-ignore` | boolean | |
| `bts-session` | quoted link | |

### encounter

| Key | Value |
|---|---|
| `bts-session` | quoted link to the session it is planned for |
| `bts-difficulty` | `trivial`, `low`, `moderate`, `high` |
| `bts-xp` | number: the total XP of the creatures in the encounter block, with no count multiplier (the 2024 rules use none) |
| `bts-party-level` | number |

The body holds an Initiative Tracker `encounter` code block. Later issues may add keys.

### creature

A Fantasy Statblocks note: `statblock: true` and `name`, plus the fields of its `Monster` interface (`cr`, `ac`, `hp`, `stats`, `traits`, `actions` and others). `bts-type: creature` is optional on a note that already has `statblock: true`; tools treat both the same. Keep creatures in `campaigns/<slug>/creatures/` (campaign homebrew) or `shared/creatures/`. Fantasy Statblocks indexes only notes whose path starts with an entry in its `paths` setting, and an NPC with stats is a creature note that lives under `npcs/`. Set `paths` to `campaigns` and `shared/creatures`, as the template vault does, so every creature note is indexed.

### table

| Key | Value |
|---|---|
| `bts-table-id` | kebab id; defaults to the file name |

Rows live in the body.

## Relationships

Relationships live on the child note: the NPC names its factions, the thread names the session that opened it. A parent's list is a query, not a stored field, so two lists cannot drift apart.

## Keys other plugins own

Do not use these for our data.

| Plugin | Keys on creature notes | Code block languages |
|---|---|---|
| Fantasy Statblocks | `statblock`, `name`, `monster`, `creature`, `extends`, `layout`, `columns`, `columnWidth`, `columnHeight`, `forceColumns`, `dice`, `render`, `bestiary`, `player`, `modifier`, `source`, `image`, `note`, `path`, `mtime`, `export`, and the `Monster` fields | `statblock` |
| Initiative Tracker | on player notes: `name`, `hp`, `ac`, `level`, `modifier`, `statblock-link` | `encounter`, `encounter-table`, `tracker` |
| Calendarium | `fc-date`, `fc-start`, `fc-end`, `fc-display-name`, `fc-description`, `fc-img`, `fc-category`, `fc-calendar`, `fc-ignore` | `calendarium`, `calendarium-weather` |
| Dataview | any frontmatter field | `dataview`, `dataviewjs` |

## Calendar

Calendarium keeps the calendar (months, weekdays, eras, current date) in its own `data.json`, not in notes. The standard stores no copy of the current date. A campaign's "now" is the `fc-end` of its latest played session, or its `fc-date` when there is no `fc-end`.

Calendarium picks a note's calendar from `fc-calendar`, else from its top-level `paths` setting, a list of folder and calendar pairs matched by path prefix, else the default calendar. The template vault binds its calendar to the campaign folder through `paths`, so notes need no `fc-calendar`. In a vault where campaigns share or mix calendars, write `fc-calendar` on every dated note. Write one name; an array is not supported by Calendarium 2.1.0. Dates use the fixed `YYYY-MM-DD` form, with months counted from 1.

## Spoiler control

| Rule | Detail |
|---|---|
| Private by default | `bts-visibility` is `gm` or `players`. A note is shared only when it is exactly `players`. Absent, `gm` or any other value means private. |
| No inheritance | A folder, a campaign note or a session never makes other notes visible. Each note opts in. |
| Hide a block | Write a callout of type `bts-gm`: `> [!bts-gm] Title`. The block ends where the quoted block ends. `> [!bts-gm]- Title` starts folded. The DM sees it in Obsidian; a publisher drops it. Write `bts-gm` callouts at the top level of the note, never nested inside another callout. A publisher must drop a callout of this type at any depth. |
| Publishing opt-in | A publisher exports nothing from a campaign unless its campaign note says `bts-publish: true`. Even then it exports only notes that are exactly `bts-visibility: players` and are tied to that campaign by `bts-campaign` or by sitting in its folder. The `session-zero` type is never exported. `bts-publish` itself is never copied out. |
| Frontmatter | Private unless the publish issue allowlists a key. `bts-player`, `bts-steps-done`, `bts-lines` and `bts-veils` are never published. |
| Unpaired `%%` | A publisher leaves out a `players` note whose `%%` comment markers are not in clean closed pairs: an odd count, an unterminated comment, or a `%%` inside code, math, an HTML comment, a Templater tag, a callout title line, after a backslash, or in a run of three or more `%`. A backslash right before a backtick, `<`, `$` or `%`, and an inline code span that runs across a fence line, also leave the note out. Some ordinary notes are left out too, on purpose: a comment on a tab or four-space indented line (use two-space list indents or move the comment), two dollar amounts in one paragraph around a comment such as `$5 %% gm %% $10` (move the comment or drop the `$`), and an empty `%%%%` comment (remove it). The rule is strict and easy to relax later. The report names the note. To publish it, close every `%%` comment, and remove or reword any literal `%%` (for example write the marker as `%` followed by a different character, or leave it out). |
| Leak risk | GM text outside a callout in a `players` note is published. The session template puts all GM material in one foldable `bts-gm` callout. |

The template vault ships a CSS snippet that tints `bts-gm` callouts so the DM sees what players will not.

### Secrets and clues

A session holds its secrets in the body, inside a `bts-gm` callout, one task per secret with a block id:

```markdown
- [ ] The ferryman keeps a second ledger. ^s-1a2b3c
- [x] The toll collector is a spy. ^s-4d5e6f
```

The block id is the secret's stable identity. `[x]` means revealed. Carry-over copies unrevealed secrets to the next session with the same id.

## Known plugin traps

The plugin will check for both of these in a later release. Until then, avoid them.

| Trap | What happens | What to do |
|---|---|---|
| A Fantasy Statblocks layout name containing parentheses, such as `Test (x)` (upstream issue FS#511, present in 4.10.3). | The layout name is used unescaped as a CSS class. On the next start the plugin fails to load, so no statblock renders and the `FantasyStatblocks` global is missing, until the layout is removed from the plugin's `data.json`. | Name layouts without parentheses. This standard ships no layouts. |
| Initiative Tracker's "sync with Fantasy Statblocks" setting is off (`sync`, default `false`). | Creatures that are notes launch with 0 HP and no AC from an `encounter` block. | Turn the setting on in Initiative Tracker. The template vault ships it on. |

Fixtures that reproduce both are in `fixtures/interop/traps/`.

## Strong Start mapping

Input for the one-time importer (`strong-start-import`). Strong Start keeps its state under a `lazyCampaign` frontmatter key.

| Strong Start type | Standard type | Mapping |
|---|---|---|
| `campaign` | `campaign` | `id` becomes `bts-id` (the `c-` prefix dropped), `system` to `bts-system`, `status` to `bts-status`. Body sections are copied unchanged. |
| `session` | `session` | `session` to `bts-session`, `date` to `bts-played`, `status` (prep or played) to `bts-status` (prepped or played), `stepsDone` to `bts-steps-done`, `npcs` and `locations` to `bts-npcs` and `bts-locations` for links (ad-hoc strings stay in the body), `monsters` to a body list. Secrets become the checklist above. A secret's reveal `note` is appended to its checklist line. An `archived` secret is not imported, which keeps it from carrying forward again. |
| `session-zero` | `session-zero` | `lines` and `veils` to `bts-lines` and `bts-veils`. `done` ids become checked items in the body. |
| `pc` | `pc` | `player` to `bts-player`, `role` to `bts-role`, `level` to `level`. |
| `npc` | `npc` | `role`, `location`, `status` to `bts-role`, `bts-location`, `bts-status`. |
| `location` | `location` | The `## Aspects` section is copied. |
| `quest` | `thread` with `bts-kind: quest` | `status` open or done to `bts-status` open or resolved. |
| `monster` | `creature` | `statblock: true`, `name`, `cr`, `ac`, `hp` from the Strong Start fields; `flavor` splits into `size` and `type` where it parses. The stat block in the body is kept. `role`, `dc`, `profBonus`, `attacks`, `damagePerAttack`, `damageDice`, `damageTypes`, `abilities`, `features` and `template` have no standard key. The importer writes them into a `## Strong Start fields` list in the body so nothing is lost. `name` comes from the note title, because Strong Start has no `name` field. |
| `table` | `table` | `tableId` to `bts-table-id`, written as a kebab id (`Pocket Loot 2` becomes `pocket-loot-2`). Rows are unchanged. |

Every imported note also gets `bts-campaign`, from its `campaign` link.

### How the importer reads the table

The importer adds keys and body sections and never deletes. The `lazyCampaign` key and every existing line stay, and a note that already has `bts-type` is left alone, so a second run changes nothing. The table leaves some points open. The importer takes these readings, each of which loses nothing (level 1 defaults, owner to confirm):

- An absent Strong Start status stays absent. `bts-status` is not written for it.
- A secret with no `id` gets the id Strong Start derives from its text, so carried copies keep one id. A reveal `note` is appended to the line as ` (revealed: <note>)`.
- Ad-hoc `npcs` and `locations` strings, all session `monsters`, session zero `done` ids and the monster fields with no standard key go in a `## Strong Start fields` list at the end of the body. A `flavor` that does not parse as `<Size> <type>` goes there too.
- A session with no usable `session` number takes the number from its file name, else it is skipped with a warning.
- A campaign with no `id`, or a duplicate one, gets a generated `bts-id` and a warning.
- A `level` outside 1 to 20 is dropped with a warning.
- A note that would not pass `validateNote` after the import is skipped with a warning and not changed.

## Dataview

Dataview's expression grammar accepts hyphens in field names, so `bts-type` works in a query as written. Sample queries, each checked against Dataview's parser, are in [`fixtures/interop/dataview-queries.md`](../fixtures/interop/dataview-queries.md).

## Versioning

The campaign note's `bts-standard` is `1`. Within a major version the standard is additive: new optional keys and new note types only. No key changes meaning, type or default.

## Schemas and fixtures

| Path | Holds |
|---|---|
| `schemas/` | One JSON Schema (draft-07) per note type, plus `common.schema.json`. Each describes the parsed frontmatter of a note. A `bts-` key not listed in a schema is an error; keys from other plugins are allowed. The schemas are a lint for tests and a vault check, not a gate on reading. |
| `template-vault/` | One example campaign with every note type, note skeletons, and plugin settings files. No plugin binaries. |
| `fixtures/interop/` | Notes and settings that must validate, and some that must not, for each pinned plugin version, with the source line behind each fact. |
| `fixtures/vaults/multi-campaign/` | Two campaigns in one vault with same-named session notes. |
