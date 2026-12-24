# Vault standard: design

Issue: doyled-it/behind-the-screen#8 (`vault-standard`). Date: 2026-12-24. Status: gate D passed 2026-12-24 (owner approved the design and all four decisions below).

Inputs: the approved [design](2026-12-24-behind-the-screen-design.md) and the [prior-art report](../../research/2026-12-24-prior-art.md) (sections 3.2, 3.5, 4, 4.5, 4.6, 5.7, 8). Plugin facts below were re-checked against source at FS 4.10.3 (f248f4a), IT 13.2.1 (e3b7e08), CAL 2.1.0 (388d66d) and DV 0.5.68 (5ad0994).

## Intent

Give every Behind the Screen feature one agreed shape for campaign notes, so the walkthroughs, the intake sync and the publisher can find, read and write notes without guessing, and so the same notes keep working in Fantasy Statblocks, Initiative Tracker, Calendarium and Dataview with no plugin of ours installed.

## Goals

- A folder layout and frontmatter for campaign, session zero, session, PC, NPC, location, faction, thread, loot, event, encounter, creature and table notes.
- Compatible with the four pinned plugins. No key we own collides with a key they read.
- Multi-campaign: every note the walkthroughs act on is tied to its campaign.
- Private by default, with a marker for player-visible notes and a marker for hidden blocks.
- A template vault, JSON Schemas for each note type, interop fixtures and a doc page (`docs/vault-standard.md`).
- A clear target for every Strong Start note type (for the later `strong-start-import`).

## Non-goals

- The validator, the plugin, the walkthrough step lists, the publish bundle format and the encounter engine's keys beyond a minimal set. Those belong to #10, #11, #12, #16 and #20 to #22.
- Shipping layouts, plugin binaries or non-SRD content.
- Migrating the owner's vault (#9).

## Anti-goals

- Hidden state. Nothing the standard needs lives in a code block, a plugin's `data.json` or a database.
- A standard that only works with our plugin. Every rule is readable by a person and a Dataview query.
- Anything that publishes by accident. Absent or unknown marker means private.

## Constraints from the plugins

- Our keys carry a `bts-` prefix. Never a bare `type` on our notes. A bare `type` stays valid only on creature notes, where it is the Fantasy Statblocks creature type.
- Session and event notes write `fc-date` and `fc-end` as quoted `YYYY-MM-DD` strings, plus `fc-calendar` when a vault holds more than one calendar. We never invent other `fc-` keys. `fc-calendar` is a single string; Calendarium calls `.trim()` on it, so an array is unsupported.
- Creature notes use Fantasy Statblocks frontmatter: `statblock: true` and `name`, plus its `Monster` fields. PC notes use the keys Initiative Tracker reads from a player note: `name`, `hp`, `ac`, `level`, `modifier`, `statblock-link`.
- Reserved keys (report 4.5 item 5) and reserved code block languages (item 6) are never used for our data.
- Dataview: frontmatter only, lowercase kebab-case, links and date-like strings quoted, empty values omitted. `bts-type` works in a DQL expression, because the DQL identifier grammar accepts hyphens (DV src/expression/parse.ts:265-270).

## Approaches considered

1. **Namespaced frontmatter with one `bts-type` per note, folders as tidy defaults (chosen).** Notes are found by `bts-type` and tied to a campaign by link. Folders can be rearranged without breaking anything. This is Strong Start's discovery model, which is the one that survived in use, applied to a prefixed key set.
2. **Folder-defined types.** A note is an NPC because it sits in `npcs/`. Simple to read, but moving a note changes its meaning, there is no campaign tie in a shared vault, and Dataview `FROM` folder queries break on every reorganisation. Not chosen.
3. **One nested object key** (Strong Start's `lazyCampaign:`). Keeps the top level clean. Dataview reaches nested keys only through dot paths, Obsidian's Properties editor cannot edit nested objects, and Initiative Tracker and Fantasy Statblocks read top-level keys. Not chosen.

## Design

### Identity and campaign tie

- Every note the standard covers carries `bts-type`. A note without `bts-type` is not ours and tools leave it alone (SRD spell and bestiary notes, maps, handouts).
- Every note except `campaign` carries `bts-campaign: "[[Campaign note name]]"`. Creature and table notes under `shared/` belong to no campaign and may omit it.
- The campaign note has a stable `bts-id` (a lowercase kebab slug). The site, the intake token and the publisher refer to a campaign by that id, so renaming the note never breaks them.
- Reader rule (lenient): resolve the campaign from `bts-campaign`; if absent, from the nearest ancestor folder holding a campaign note; if absent and the vault holds exactly one campaign, that one. Writer rule (strict): always write `bts-campaign`.
- Obsidian rewrites frontmatter links on rename. Same-named notes in different campaigns (for example two notes called `Session 1`) are legal; plugins write links with Obsidian's link generator, which adds a path when a name is ambiguous. People writing links by hand in a multi-campaign vault use the path form.

### Folder layout

One layout for every vault. A vault with one campaign has one folder under `campaigns/`. The layout is a default, not a contract: tools find notes by `bts-type`.

```
campaigns/<campaign-slug>/
  <Campaign name>.md           bts-type: campaign (folder note)
  Session zero.md              session-zero
  sessions/  pcs/  npcs/  locations/  factions/  threads/
  loot/  events/  encounters/  creatures/
shared/
  creatures/                   bestiary notes any campaign may use (SRD, homebrew)
  tables/
_templates/                    note skeletons (Templater not required)
```

### Keys by type

All keys optional unless marked required. Link values are quoted wikilinks. Dates are quoted strings. Common to every type: `bts-type` (required), `bts-campaign` (required except on `campaign`), `bts-visibility`, `aliases`, `tags`.

- **campaign**: `bts-id` (required), `bts-standard` (required, `1`), `bts-system` (advisory string, such as `dnd5e-2024`), `bts-status` (`active | paused | archived`), `bts-calendar` (name of the Calendarium calendar this campaign uses).
- **session-zero**: `bts-lines`, `bts-veils` (lists of strings). One per campaign.
- **session**: `bts-session` (required number, the ordering key), `bts-status` (`planned | prepped | played`), `bts-played` (real date), `fc-date`, `fc-end`, `fc-calendar` (in-world), `bts-steps-done` (list of walkthrough step ids, defined by #11 and #12), `bts-pcs-present`, `bts-npcs`, `bts-locations`, `bts-threads`, `bts-encounters` (link lists).
- **pc**: `name`, `hp`, `ac`, `level`, `modifier`, `statblock-link` (the Initiative Tracker keys), plus `bts-player` (the person's name; never shareable), `bts-class`, `bts-ancestry`, `bts-role`, `bts-status` (`active | retired | dead`).
- **npc**: `bts-role`, `bts-location`, `bts-factions` (links), `bts-status` (`alive | dead | missing | unknown`), `bts-first-seen` (session link). An NPC that needs stats is also a creature note (`statblock: true` and the Fantasy Statblocks fields on the same note).
- **location**: `bts-parent` (link, builds region to settlement to site), `bts-kind` (free string).
- **faction**: `bts-goal` (string), `bts-status` (`active | dormant | destroyed`).
- **thread**: `bts-kind` (`quest | mystery | threat | hook | other`), `bts-status` (`open | dormant | resolved`), `bts-opened`, `bts-closed` (session links).
- **loot**: `bts-status` (`unclaimed | held | used | lost`), `bts-holder` (link to a PC, NPC or location), `bts-found` (session link), `bts-value` (string), `bts-rarity` (string).
- **event**: an in-world dated happening that is not a session. `fc-date` (required), `fc-end`, `fc-calendar`, `fc-display-name`, `fc-category`, `fc-description`, `bts-session` (link). `fc-ignore` is allowed.
- **encounter**: `bts-session` (link, session it is planned for), `bts-difficulty` (`trivial | low | moderate | high`), `bts-xp` (number, total creature XP with no count multiplier), `bts-party-level` (number). #20 to #22 may add keys. The body holds an Initiative Tracker `encounter` code block.
- **creature**: Fantasy Statblocks frontmatter (`statblock: true`, `name`, `cr`, `ac`, `hp`, `stats`, `traits`, `actions` and the rest of the `Monster` interface). `bts-type: creature` is optional on a note that already has `statblock: true`; tools treat both as creatures.
- **table**: `bts-table-id` (kebab id, defaults to the file name). Rows live in the body.

Initiative Tracker keeps its player list in its own `data.json`. A PC note becomes an Initiative Tracker player only when the DM links it there; we never write another plugin's settings. The doc says so, and the PC keys are the ones Initiative Tracker reads once linked.

Relationships live on the child (the NPC names its factions, the thread names its session). Parents are derived by query. This avoids two lists that drift apart.

Enum values are lowercase. Readers accept other values and treat them as unknown; writers emit only listed values.

### Calendar

The calendar itself (months, weekdays, eras, current date) is Calendarium's own `data.json`, not notes. The standard keeps one rule: no copy of the current date. The campaign's "now" is the `fc-end` of its latest played session (or `fc-date` if there is no `fc-end`). The template vault ships a starter Calendarium config bound to the campaign folder through its top-level `paths` setting, so notes resolve to the right calendar without `fc-calendar`. Vaults with several campaigns sharing one calendar or mixing calendars write `fc-calendar` on every dated note.

### Spoiler control

- `bts-visibility` is `gm` or `players`. Absent, `gm`, or any other value means private. A note is shared only with the exact value `players`.
- No inheritance. A folder, a campaign note or a session never makes its children visible. Each note opts in.
- Block hiding inside a player-visible note: a callout of type `bts-gm`, written `> [!bts-gm] Title`. The block ends where the quoted block ends. The foldable form `> [!bts-gm]- Title` starts collapsed. It is plain Markdown, it renders in Obsidian for the DM, and a publisher drops it. Write `bts-gm` callouts at the top level of the note, never nested in another callout; a publisher must drop a callout of this type at any depth.
- Frontmatter is private by default. The publish issue (#16) defines the allowlist. The standard's input to it: `bts-player`, `bts-steps-done`, `bts-lines`, `bts-veils` and any key not named in the allowlist are never published.
- The leak risk is GM text left outside a callout in a `players` note. The session template puts all GM material in one foldable `bts-gm` callout, and the publish issue (#16) must show the DM a preview of what leaves the vault before it does.
- The template vault ships a CSS snippet that tints `bts-gm` callouts so the DM sees what players will not.

### Reconciling the design's `visibility: players` with the prefix

The approved design wrote the flag as `visibility: players`. This standard writes `bts-visibility: players`. Reasons: the prefix rule applies to every key we own; a bare `visibility` is already used by Campaign Codex with different values (`gm | player | both`), so a vault with both would be read two ways; and a bare key invites a plugin to start using it later. The value `players` is unchanged.

### Strong Start mapping (input to `strong-start-import`)

| Strong Start type | Target | Key mapping |
|---|---|---|
| campaign | `campaign` | `id` becomes `bts-id` (`c-` prefix dropped, slugified), `system` to `bts-system`, `status` to `bts-status`. Body sections (pitch, truths, fronts, house rules) are copied unchanged. |
| session | `session` | `session` to `bts-session`, `date` to `bts-played`, `status` (prep or played) to `bts-status` (prepped or played), `stepsDone` to `bts-steps-done`, `npcs`, `locations` to `bts-npcs`, `bts-locations` (links kept, ad-hoc strings stay in the body), `monsters` to a body list, `campaign` to `bts-campaign`. Secrets become the body checklist below; a secret's reveal `note` is appended to its line and an `archived` secret is not imported. |
| session-zero | `session-zero` | `lines`, `veils` to `bts-lines`, `bts-veils`. `done` ids become checked `- [x]` items in the body. |
| pc | `pc` | `player` to `bts-player`, `role` to `bts-role`, `level` to `level`. |
| npc | `npc` | `role`, `location`, `status` to `bts-role`, `bts-location`, `bts-status`. |
| location | `location` | `campaign` only. The `## Aspects` section is copied. |
| quest | `thread` with `bts-kind: quest` | `status` open or done to `bts-status` open or resolved. |
| monster | `creature` | A Fantasy Statblocks note: `statblock: true`, `name`, `cr`, `ac`, `hp` from the Strong Start fields; `flavor` splits into `size` and `type` where it parses. The rendered stat block in the body is kept. `role`, `dc`, `profBonus`, `attacks`, `damagePerAttack`, `damageDice`, `damageTypes`, `abilities`, `features` and `template` have no standard key; the importer keeps them in a `## Strong Start fields` list in the body. `name` comes from the note title. |
| table | `table` | `tableId` to `bts-table-id`. Rows are unchanged. |

Secrets: a session body section `## Secrets and clues` holds one task per secret, `- [ ] text ^s-1a2b3c`. The block id is the stable identity (replacing Strong Start's `id`), `[x]` means revealed, and carry-over copies unrevealed items forward with the same id. The section sits inside a `bts-gm` callout. This keeps the frontmatter flat and editable, and works without our plugin.

### Interop warnings the standard documents

1. A Fantasy Statblocks layout name must not contain parentheses (FS#511, still present in 4.10.3). The standard ships no layouts and tells users to avoid them.
2. Initiative Tracker only reads note creatures when "sync with Fantasy Statblocks" is on (`sync`, default `false`, IT src/utils/constants.ts:44). The template vault ships the setting on. The checks that detect either trap are implemented in the plugin later; the fixtures here give them test cases.

### Machine-readable schema

JSON Schema (draft-07) per note type in `schemas/`, with `common.schema.json` for shared definitions. Each schema describes the parsed frontmatter object. Rules:

- Unknown keys are allowed (other plugins and users add their own), except a `bts-` key not listed in the schema, which is an error. This catches typos.
- Bare `type` is an error on a note that has `bts-type` and no `statblock`.
- Enum fields list their values. Link fields use a pattern for `"[[...]]"`. Date fields use a pattern for `YYYY-MM-DD` strings.
- The schemas are a lint for CI and for a "check my vault" command, not a gate on reading. Runtime readers stay lenient, so a vault written by a newer minor version still opens in an older plugin.
- No build tooling or dependencies in this repo. The Vitest suite in #10 loads the schemas with Ajv and validates the template vault and the fixtures.

### Template vault and fixtures

- `template-vault/`: one example campaign with invented, setting-neutral notes (a session zero, two sessions, two PCs, three NPCs, three locations, two factions, three threads, two loot items, two events, one encounter, one homebrew creature), `_templates/` skeletons, and `.obsidian/` limited to plugin settings (Fantasy Statblocks `paths` and `autoParse`, Initiative Tracker `sync: true`, a starter Calendarium calendar bound to the campaign folder by its `paths` setting) and the callout CSS snippet. No plugin binaries.
- `fixtures/interop/`: per plugin and pinned version, notes and settings files that must validate (and a few that must not), with a `versions.json` recording the pinned versions and source commits. Includes the two traps as failing cases.
- `fixtures/vaults/multi-campaign/`: two campaigns in one vault with same-named session notes, to test campaign resolution and the path-form links.

### Versioning

The campaign note's `bts-standard` is `1`. Within a major version the standard is additive: new optional keys and new types only; no key changes meaning, type or default. Readers are lenient and writers are strict.

## Decisions for the owner

All four were put to the owner on 2026-12-24 and approved as recommended.

1. **Flag name.** `bts-visibility: players`, not the bare `visibility: players` from the design. The bare name conflicts with the prefix rule and with Campaign Codex.
2. **Per-block hiding syntax.** The `bts-gm` callout, not Player Facing Notes' `::pf` markers (opposite polarity, needs that plugin's conventions).
3. **One layout for all vaults.** Always `campaigns/<slug>/`, even for a single campaign, so one code path serves every vault and adding a second campaign never moves files.
4. **Template ships plugin settings.** The template vault includes settings files for the three plugins so the two traps are off by default.

## Calls I made (check these)

- Secrets live in the session body as block-id tasks, not in frontmatter. #12 can propose a change through a standard version bump.
- No stored current in-world date; derive it from the latest played session.
- `shared/creatures/` for cross-campaign bestiary notes, `campaigns/<slug>/creatures/` for campaign homebrew.
- Relationships on the child only.
- Quest maps to `thread` rather than a separate type.
- JSON Schema draft-07 for the widest Ajv support.
- The standard is checked against plugin source, not run in a live Obsidian. A live run is left to the owner at gate U and to #14.

## Left to the builder

The exact wording of template notes, regexes in the schemas, the starter calendar's content, and fixture file names.
