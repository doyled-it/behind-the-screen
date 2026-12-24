# Sample Dataview queries

These queries read only frontmatter keys from the vault standard, so they need no DataviewJS. Each one was run through Dataview's own query parser (`QUERY_LANGUAGE.query.tryParse`, Dataview 0.5.68 at 5ad0994). The check parses the query text only. It does not run the query against a vault, so a result set was not seen. See the end of this file for the method and results.

Hyphenated keys work in DQL because the identifier grammar accepts `-` after the first letter (Dataview `src/expression/parse.ts:265-270`). One trap: a subtraction needs spaces, so write `bts-session - 1`, never `bts-session-1`.

Replace `Example Campaign`, `Session 1` and `Sample Hero` with real note names. In a vault with several campaigns, always filter by `bts-campaign`.

## 1. Sessions of one campaign, in order

```dataview
TABLE bts-session AS "No.", bts-status AS "Status", bts-played AS "Played"
WHERE bts-type = "session" AND bts-campaign = link("Example Campaign")
SORT bts-session ASC
```

## 2. Open threads

```dataview
TABLE bts-kind AS "Kind", bts-opened AS "Opened"
WHERE bts-type = "thread" AND bts-campaign = link("Example Campaign") AND bts-status = "open"
SORT file.name ASC
```

## 3. NPCs grouped by faction

```dataview
TABLE WITHOUT ID faction AS "Faction", rows.file.link AS "NPCs"
WHERE bts-type = "npc" AND bts-campaign = link("Example Campaign")
FLATTEN bts-factions AS faction
GROUP BY faction
```

## 4. Loot held by one PC

```dataview
LIST bts-value
WHERE bts-type = "loot" AND bts-status = "held" AND bts-holder = link("Sample Hero")
```

## 5. The campaign's current in-world date

The standard stores no copy of the current date. It is the `fc-end` of the latest played session, or `fc-date` when there is no `fc-end`.

```dataview
TABLE WITHOUT ID bts-session AS "Session", default(fc-end, fc-date) AS "Now"
WHERE bts-type = "session" AND bts-campaign = link("Example Campaign") AND bts-status = "played"
SORT bts-session DESC
LIMIT 1
```

## 6. Encounters planned for one session

```dataview
TABLE bts-difficulty AS "Difficulty", bts-xp AS "XP"
WHERE bts-type = "encounter" AND bts-session = link("Session 1")
```

## 7. Notes marked for players

```dataview
TABLE bts-type AS "Type"
WHERE bts-visibility = "players" AND bts-campaign = link("Example Campaign")
SORT bts-type ASC
```

## Parse check

Method: the query and expression parser code from the Dataview clone (`src/query/parse.ts` and what it imports) was bundled with esbuild in a scratch directory outside this repo, with `obsidian` stubbed, and each block above was passed to `QUERY_LANGUAGE.query.tryParse`. The text `TABLE FROM WHERE ====` was used as a negative control and was rejected.

```
PARSE OK 1: TABLE, 2 operations
PARSE OK 2: TABLE, 2 operations
PARSE OK 3: TABLE, 3 operations
PARSE OK 4: LIST, 1 operations
PARSE OK 5: TABLE, 3 operations
PARSE OK 6: TABLE, 1 operations
PARSE OK 7: TABLE, 2 operations
7 queries, 0 failed
control: bad query rejected
```

Limit: parsing proves the syntax is valid. It does not prove the result set, because no vault was loaded. Link comparison with `link("Name")` against a stored `"[[Name]]"` follows Dataview's documented link equality and was not run.
