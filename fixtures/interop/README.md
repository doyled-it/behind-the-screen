# Interop fixtures

Notes and settings files that the vault standard schemas must accept (`valid/`) or reject (`invalid/`), with the plugin facts each one relies on. Plugin versions and source commits are in `versions.json`: Fantasy Statblocks 4.10.3 (FS), Initiative Tracker 13.2.1 (IT), Calendarium 2.1.0 (CAL), Dataview 0.5.68 (DV). Every fact below comes from reading that source. Nothing here was run in a live Obsidian.

Source paths are relative to each plugin repository at the pinned commit. A line range is where the fact lives at that commit.

## Folders

| Folder | Holds |
|---|---|
| `fantasy-statblocks/` | creature notes: `statblock` true and inline, stats, traits, actions, saves |
| `initiative-tracker/` | PC notes (player keys) and encounter notes (code block) |
| `calendarium/` | event and session notes with `fc-` keys |
| `vault-standard/` | the standard's own rules: typo keys, bare `type`, enums, links, one valid note per remaining type |
| `traps/` | two settings files that must be flagged (see Traps) |
| `dataview-queries.md` | sample DQL queries and the parser check |

Run order for a check: parse the frontmatter as YAML 1.1 (so an unquoted `2026-12-19` becomes a Date, as Dataview sees it), choose the schema by `bts-type` (or `creature` when `statblock` is `true`, `"true"` or `"inline"`), and validate. A note with neither is not ours and is skipped.

## Fantasy Statblocks facts

- **A note is a creature only when `statblock` is `true`, `"true"` or `"inline"`.** `src/watcher/watcher.ts:271-275`. Any other value returns null, so `creature-statblock-not-a-flag.md` is not indexed.
- **`inline` reads the first fenced `statblock` block.** `src/watcher/watcher.ts:283-286` marks the mode, and `src/watcher/watcher.worker.ts:90-109,113-120` matches ```` ```statblock ```` and parses the block as YAML. So the name lives in the block, and `creature-inline.md` has no `name` key.
- **`name` identifies the creature.** Added to the bestiary by `monster.name` (`src/watcher/watcher.worker.ts:214-219`). Report 4.1 also lists it as required.
- **Field names and types.** `Monster` interface, `index.ts:25-113`. `stats` is six numbers (`index.ts:36`), `saves` and `skillsaves` are `AbilitySkill | TraitAbilitySkill[]` where `AbilitySkill` is a one-key map (`index.ts:22,39-40`), and `traits`, `actions`, `bonus_actions`, `reactions`, `legendary_actions` are `Trait[]` with `name` and `desc` (`index.ts:48-53,134-139`). `type` is the creature type (`index.ts:31`), which is why a bare `type` is allowed on a creature note.
- **Folders and auto parse.** Defaults are `paths: ["/"]` and `autoParse: false` (`src/main.ts:51-52`). Settings load over those defaults (`src/main.ts:242-246`), so a partial `data.json` is valid. Parsing starts from each path in `paths` that exists (`src/watcher/watcher.ts:216-224`), and a file counts when its path starts with a listed path (`src/watcher/watcher.ts:228-239`). Parsing at start-up needs `autoParse` (`src/watcher/watcher.ts:177-182`). The template sets `paths: ["campaigns", "shared/creatures"]` and `autoParse: true`.
- **No custom layouts shipped.** `layouts` defaults to `[]` (`src/main.ts:40`). The `Layout` shape is `name`, `id`, optional `cssProperties`, `blocks` (`src/layouts/layout.types.ts:237-246`).

## Initiative Tracker facts

- **Player note keys.** `name`, `hp`, `ac`, `level`, `modifier`, `statblock-link` (`src/settings/player-note.ts:9-20`). `hp` and numeric `ac` go through `readNumber`, so a text `hp` such as `forty` reads as nothing (`player-note.ts:4-7`), which is why `pc-hp-text.md` fails. `ac` may stay a string (`player-note.ts:14`). `modifier` may be a number or a list of numbers (`player-note.ts:22-34`).
- **Encounter notes.** There is no encounter frontmatter. The `encounter` block parameters are `name`, `players`, `party`, `hide`, `creatures`, `static`, `xp`, `rollHP` (`src/encounter/index.ts:9-18`). So `bts-session`, `bts-difficulty`, `bts-xp` and `bts-party-level` are our keys and IT ignores them.
- **Settings load over defaults.** `readSettings` returns `{...DEFAULT_SETTINGS, ...data}` (`src/main.ts:775`), so a partial `data.json` is valid. It throws only if `players` or `parties` is not an array or `encounters` is not an object (`src/main.ts:769-774`).
- **`sync` defaults to `false`.** `DEFAULT_SETTINGS.sync: false` at `src/utils/constants.ts:44`. IT reads note creatures only when `data.sync` is on and Fantasy Statblocks is usable (`src/main.ts:123-126`). The settings control is at `src/settings/settings.ts:985-996`.

## Calendarium facts

- **Event keys.** `fc-date` (falls back to `fc-start`), `fc-end`, `fc-display-name`, `fc-description`, `fc-img`, `fc-category` (`src/events/event.helper.ts:81-110`). `fc-ignore` skips a note (`src/watcher/watcher.worker.ts:294`).
- **Date format.** Fixed `YYYY-MM-DD` (`src/utils/constants.ts:3`, `src/events/event.helper.ts:70`). A string splits on `-`, en dash or em dash (`event.helper.ts:346`). The standard writes zero-padded quoted strings. Whether Calendarium accepts a JavaScript Date from an unquoted value was not run (report 4.3), so `event-unquoted-date.md` is a standard rule, not a proven Calendarium failure.
- **`fc-calendar` is a single string.** `name?.trim().toLowerCase()` (`src/watcher/watcher.worker.ts:295,309`), so an array breaks. A calendar is found by lowercased name or id (`watcher.worker.ts:326-329`).
- **Which calendar a note uses.** `fc-calendar`, else the first entry in the top-level `paths` whose folder prefixes the note path, else the default calendar (`watcher.worker.ts:294-312`).
- **Folder binding lives in top-level `paths`, not in a calendar's `path`.** The watcher gets `SettingsService.getData().paths` (`src/watcher/watcher.ts:97,160`). Each entry is `[folder, calendarId]` (`src/settings/settings.view.ts:726`, dropdown values are calendar ids at `settings.view.ts:852-857`). A calendar's own `path` array is the older form, copied into `paths` by a migration for data older than 1.0.0-beta.29 (`src/settings/settings.service.ts:608-632`). The template writes both, with the same folder, and sets `version` to 2.1.0 so the migration does not run.
- **Event parsing is off by default.** `autoParse: false` in `DEFAULT_DATA` (`src/settings/settings.constants.ts:69`), and the watcher returns early without it (`src/watcher/watcher.ts:299`). The settings screen calls it "Enable event parsing" (`src/settings/settings.view.ts:612,621`). The template sets `autoParse: true`, otherwise no note with `fc-` keys would reach the calendar.
- **Calendar shape.** `Calendar`, `StaticCalendarData`, `Month`, `Day` in `src/schemas/calendar/calendar.ts:27-77` and `timespans.ts:41-100`, and `CalendariumData` in `src/schemas/settings/settings.ts:14-40`. Calendarium 2.1.0 defines these as TypeScript types, with no runtime schema file. The template `calendarium/data.json` was checked structurally against `CalendariumData` with the TypeScript compiler, using those source files. The only difference reported was the string `"Ask"` against the `SyncBehavior` enum type, whose value is `"Ask"` (`schemas/settings/settings.ts:3-6`). Months are 0-indexed in `current.month`, so `month: 3` with `day: 14` is `1203-04-14`.
- **The template calendar.** One calendar, id `example-calendar`, twelve 30-day months, seven weekdays, no moons, eras or leap days, weather off. `current` is a starting value only. The standard derives the campaign's "now" from the latest played session.

## Dataview facts

- **Hyphenated keys.** The identifier grammar allows `-` after the first letter (`src/expression/parse.ts:265-270`).
- **Quoted links and dates.** Frontmatter links must be quoted, and an ISO-like string becomes a Date (report 4.4, `src/data-import/markdown-file.ts:327-392`). That is why the standard quotes both.

## Traps

Both are written as failing cases for the checks that #14 and #22 build later. The schemas do not validate `data.json`; these files are test inputs.

- **`traps/fs-layout-parentheses/data.json`.** A layout named `Compact (small)`. Layout names become a CSS class by `toLowerCase`, whitespace to `-` and dots to `-` only (`src/util/util.ts:44-46`), so the parentheses stay in `.compact-(small)`. That string goes to `insertRule` (`src/layouts/manager.ts:48,82-84`). Two details matter. The rule is built only when the layout has `cssProperties` (`manager.ts:47,78`), so the fixture sets one. And the report's scratch test (5.7) saw the plugin fail to register its processor and commands after restart (FS#511). The shape is the real one: `layouts` is an array of `{name, id, cssProperties, blocks}` in plugin `data.json` (`index.ts:140-164`, `layout.types.ts:237-246`). Check rule: any `layouts[].name` containing `(` or `)` is an error.
- **`traps/it-sync-off/data.json`.** `sync: false`, which is the default. With it, note creatures are not read (`src/main.ts:125-127`) and the scratch test saw 0 HP and no AC (report 5.7). Check rule: `sync` is not `true` is a warning. The template ships `sync: true` (`template-vault/.obsidian/plugins/initiative-tracker/data.json`).

## What the fixtures do not prove

The facts come from source at the pinned commits. A live Obsidian run, and Calendarium's handling of an unquoted date, are left to the owner at gate U and to #14.
