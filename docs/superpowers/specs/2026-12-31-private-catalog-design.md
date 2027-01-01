# Private option sets by invite link

Roadmap item `private-catalog`. Extends the SRD character creator through the seam described in
`2026-12-31-srd-creator-design.md` ("Extension seam"). The code lives in the site repository.

Every choice marked "default" below was taken by the item lead so work could continue. Each one is
a level 1 default, owner to confirm.

## Intent

The owner invites some players with a link. Opened with that link, the creator offers more
species, classes, subclasses, feats, backgrounds, spells and gear, taken from option sets the
owner supplies. Opened without it, the creator is exactly the public SRD creator.

## Goals

- A link carries a long random token. The owner can label, expire and revoke tokens.
- Option sets are stored outside both repositories and the public build, and leave the server only
  after a token check.
- The owner writes an option set by hand, checks it with a local command, and loads it with one
  more command.
- A character built with a private option keeps working while access lasts. When access ends the
  saved character is kept as it was and shows again if access returns. It cannot be shown, printed or
  downloaded meanwhile.

## Non-goals

- Supplying any content. This work builds the gate, the storage and the import.
- Accounts, passwords, per-player option lists, or an admin web page.
- Changing what the intake form accepts.
- Levels outside the campaign's 1 to 5.

## Anti-goals

- Content outside SRD 5.2.1 that reaches a repository, the public build, a log, an error message
  from the server, or analytics.
- A public page that looks or behaves differently because private sets exist.
- An import that half succeeds and leaves a broken catalog.

## Content boundary

The owner supplies the data. The project never writes, scrapes, downloads or paraphrases non-SRD
game content. Tests and the template use invented names and rules.

The format asks for a name, the numbers the engine needs, and a source with a page number. It has
no field for descriptive text, and unknown keys are rejected. Where the SRD set shows rules text,
a private option shows "See <source title>, page N."

## Approaches

**Access after the first visit.**

- Keep the token in `localStorage` and send it on each load. Simple, but any script on the page
  can read it.
- Exchange the token for an `HttpOnly` cookie holding the same token. Scripts cannot read it, and
  the server checks it on every load, so revoking works at once. No session table. **Chosen.**
- Exchange it for a separate session id in a new table. Allows signing out one device without
  revoking the link, at the cost of a table and expiry rules nobody asked for.

**Where option sets live.**

- A Pages secret or environment variable: too small, and awkward to update.
- R2: fine for size, but a new service to set up.
- The D1 database the site already uses. **Chosen.** D1 limits a row to 2 MB and an SQL statement
  to 100 KB, so a set is stored in chunks.

**Authoring format.**

- The engine's internal `OptionSet` JSON. No compiler to write, but a class needs long slot tables,
  prefixed choice ids and source ids on every nested item.
- YAML: pleasant to write, but needs a new dependency.
- JSON with comments and trailing commas, in a shorter authoring shape that a compiler turns into an
  `OptionSet`. No dependency, and errors can name a line. **Chosen.**

## Token

- 32 random bytes, base64url, made by a local script (`npm run catalog:token`). The script prints
  the link once and the SQL that registers the SHA-256 hash of the token. The token itself is
  never stored.
- Each token has a unique label (letters, digits, spaces, `._-`, at most 40), an optional expiry
  date, and a revocation time. One token per player or per group is the owner's choice. Default: no
  expiry.
- The token script refuses an unknown, repeated or valueless argument, so a mistyped expiry cannot
  make a link that never ends. It prints the expiry it used above the link. The revoke command
  returns the row it changed, and no row means nothing was revoked.
- The link is `<creator url>#invite=<token>`. A fragment is not sent to the server, to referrers or
  to link previewers.
- A short script in the page head, ahead of any third-party script, moves the token out of the
  address bar with `history.replaceState` before anything else reads it. The browser may still
  record the first URL in its own history.
- The browser's navigation timing entry keeps the first URL. So the bot check (a third-party
  script) is not loaded in a document that was opened with a token. After a successful check the
  page reloads once, and the reloaded document, which never held the token, loads it. If the
  address could not be cleared the page does not reload. With no usable `localStorage` there is no
  reload either, and the bot check loads beside the token. Accepted: the same company hosts the
  site and sees the request already.
- The same applies when a link is pasted into a tab that already shows the creator.

## The gate

One Pages Function, `POST creator/api/catalog`.

- Same-origin `Origin` header and a JSON content type are required. A body over 200 bytes is
  refused without being read in full.
- The token comes from `Authorization: Bearer` (first visit) or from the cookie (later visits).
- Valid: reply `200` with `{ "sets": [...] }` and set
  `bts_catalog=<token>; HttpOnly; Secure; SameSite=Strict; Path=<the api folder>` for 90 days from
  the last visit or until the token expires, whichever is sooner.
- Unknown, expired, revoked or missing token: the same `401` body for all four. The cookie is
  cleared only when the rejected token came from it, so a bad link does not end good access. A
  token in the header wins over the cookie.
- Failures are counted per 10 minutes, as intake sync does. Past 30 the reply is `429` and nothing
  more is written. A valid token always passes.
- `{ "forget": true }` clears the cookie.
- No database: `503`. Any other fault: `500` with a fixed message. Nothing is logged: not the token,
  the hash, the reply or an exception carrying them.
- Every reply has `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. There are no CORS
  headers and no other URL serves the data.

## In the page

- The page calls the gate only when the address carried a token, or when this device has a marker
  (`localStorage`, not a secret) from an earlier successful visit. A public visitor makes no extra
  request and sees no new words.
- With access, the page merges the SRD set and the fetched sets with `mergeSets`, then loads the
  saved draft. A line says extra options are on, with a button that turns them off on this device.
- `401`: "That link is not valid. You can still build a character here." The marker is removed.
- Network fault, `429` or `5xx` on a later visit: "Your link could not be checked. Reload to try
  again." The marker and cookie stay. On a first visit the token is already gone from the address,
  so the message is "Your link could not be checked. Open your link again."
- "Turn them off" removes the marker only when the server confirms it cleared the cookie.
  Otherwise the page says "Could not turn them off. Try again."
- Fetched sets live in memory only. They are never written to web storage or a service worker.

Revoking a token ends access at the next page load. A page already open keeps what it has until it
is reloaded.

## What this cannot prevent

An invited player sees the options and can copy them, screenshot them, save the network reply or
pass the link on. Revoking stops future loads; it does not recall what was already shown. The
public JavaScript also shows that an invite feature exists, though not what is behind it.

## Storage

`migrations/0002_private_catalog.sql` adds:

- `catalog_tokens(token_hash, label, created_at, expires_at, revoked_at)`
- `catalog_sets(id, version, generation, chunks, updated_at)`
- `catalog_chunks(set_id, generation, seq, data)`

An import writes the chunks under a new generation, then points the set at it with one statement,
then deletes older generations. If the load stops part way, the previous version is still served.
The gate reads all sets with one query. Failure counts reuse the `auth_failures` table.

## Import

`npm run catalog:import -- <file.jsonc>`:

1. Refuses a file inside any git work tree, so a catalog cannot be committed by accident.
2. Parses JSON with comments, and rejects duplicate keys.
3. Validates strictly. Each error names the line, the path (`spells[2].level`) and what was
   expected. A quoted value is cut at 40 characters.
4. Compiles to an `OptionSet`, merges it with the SRD set, and runs the engine once over each new
   species, background, class and level, so a file that loads cannot crash the page.
5. Prints a dry run: counts and names per kind, and warnings (a name the SRD already uses).
6. Writes the SQL beside the input with owner-only permissions and prints the exact
   `wrangler d1 execute ... --remote --file=...` command. The script itself sends nothing.

`--remove <set id>` prints the command that deletes a set.

Rules: every id is `<set id>:<slug>` (the compiler also prefixes source ids with the set id, so two
sets may cite one book); every option and feature has a source and a page; unknown keys are errors; names are at most 60 characters on one line, with no control or markup
characters (`< > [ ] | \` `); numbers have ranges; a file is at most 1 MB and 1,000 entries, and
the compiled set is at most 1 MB, which keeps the gate's reply small (it passes stored text through
without parsing it).
Sources carry only an id and a title: no URL and no attribution text. Text is always shown as
text (the page builds text nodes, and the character note escapes it).

## Engine coverage

| Modelled | How |
| --- | --- |
| Species: size, speed, darkvision, hit points per level, cantrips, lineages, choices | numbers |
| Classes: hit die, saves, training, skill picks, features by level, choices, cantrips, prepared spells, slots, pact slots, resources | numbers; `caster: "full"`, `"half"` or `"pact"` fills the slot table from the SRD's |
| Subclasses, for new or SRD classes: features, always-prepared spells, option choices | ids |
| Backgrounds: three abilities, origin feat, two skills, tool | ids |
| Feats: category, minimum level, prerequisite, numeric effects, ability increase | numbers |
| Spells: level, school, class lists, concentration, ritual; casting time, range, components and duration as short facts | numbers and short strings |
| A new class's spell list: SRD spells by id (`spellcasting.list`), plus the file's own spells that name the class | ids |
| Weapons and armor | numbers |
| Numeric effects on any feature or option: hp, hp per level, AC, speed, initiative, darkvision, passive perception | added to the sheet |

Anything else (a conditional bonus, a damage rider, a subclass's own resource) is a named feature
with a page reference. Rules tied by name to SRD classes do not carry to new classes. The campaign
gives a token item instead of equipment, so armor has no effect today and weapons appear only in
weapon mastery picks.

A new class starts with no spells, because the SRD's spells name only SRD classes. Its list adds the
class to a copy of each named spell when the sets are merged; the SRD set is not changed, and a set
may list spells only for its own classes. The importer refuses a class that asks for more picks than
its list holds.

What the owner writes, roughly:

| Entry | Needs | Length |
| --- | --- | --- |
| Species | id, name, page, size, speed, darkvision, one line per trait, any lineages | 10 to 25 lines |
| Subclass | id, name, class, page, one line per feature to level 5, spell ids if any | 5 to 10 lines |
| Full class | hit die, saves, primary, training, skill picks, features to level 5, choices, cantrip and prepared numbers, spell list, resources, one subclass (required) | 30 to 60 lines |
| Spell | id, name, page, level, school, classes, flags | 3 to 5 lines |

## Characters

- A saved draft records ids and the set's id, name and version, as the parent design does.
- Without access, a draft that needs a private set opens on the existing "content that is not
  loaded" screen and is not changed. That screen names the missing set and its version, which the
  draft on that device already records.
- A printed sheet or downloaded note carries names, numbers and the page references. No
  descriptive text exists to carry.
- Submitting goes through the unchanged intake form, so a private species or background name
  reaches the DM's Discord post and stored copy like any other. The form takes only the classes it
  lists, so a character of a new class cannot be submitted there. The send step says so and offers
  the downloaded note instead. Default: leave intake as it is.

## Testing

- Invented fixture set only, under the site repository's test folder.
- Unit tests for the parser, validator, compiler, SQL writer, token script, gate (all reply
  paths, cookie flags, headers, throttle) and page loader.
- A test that the built public files contain nothing from the fixture, and the existing check
  that refuses a non-public set in the build stays.
- The import SQL run against a local D1.
- Screen checks: valid, invalid and revoked links, and a full character from the fixture set, at
  desktop and phone widths, by keyboard.
- One independent security review before the pull request, and a second round on the fixes. The
  first found two important and six minor points, all fixed. The second closed them and found three
  minor ones: two fixed, and the `localStorage` case above accepted.

## Decisions

All are level 1 defaults, owner to confirm.

| Decision | Default |
| --- | --- |
| Keeping access | `HttpOnly` cookie holding the token, 90 days, plus a non-secret marker |
| Who sees what | every valid token sees every loaded set |
| Token expiry | none unless the owner gives a date |
| New classes and the intake form | intake unchanged; download the note instead |
| Names of private options in Discord and stored submissions | allowed, as for any character |
| Page references on sheets and notes | included |
| Authoring format | JSON with comments |
| Ability increases from private feats | modelled |
| Spell casting facts | optional, short and pattern-checked |

## Deploying

Owner only. Apply the migration, deploy, make a token, write a set, run the import, run the printed
command. Wrangler warns that the database does not answer while a file loads, which takes seconds,
so load at a quiet time.

## Challenge of this design

Review: Fresh agent (a separate worker given the spec and the code, not this conversation).

**Proposal at its strongest.** A hashed, revocable token in a link fragment, turned into an
`HttpOnly` cookie, unlocks sets that live only in D1, while the public page is unchanged.

| Challenge | Outcome |
| --- | --- |
| A player who loses access cannot print the character they built. Keeping a copy of names and numbers in the draft would avoid that. | Kept as designed: the item asks for the existing "not loaded" screen. The goal now says it plainly. |
| `wrangler d1 execute --file` is not a transaction, and escaping can push a statement past 100 KB. | Holds: the pointer swap and one joined read cover the first. Chunks are measured after escaping, with a test full of apostrophes. |
| Each visit returns every set, and a compiled set can be larger than the file. | Added a cap on the compiled set. The gate already passes text through. |
| A forwarded link is invisible because nothing is logged. A last-used date per token would help. | Not added: a date does not show who used a link. One link per player and revoking are the remedy. |
| Which wins, a stale cookie or a new link? Can failures here throttle intake sync? | The header wins. Failures use their own bucket. Both are tested. |

Held up: the fragment link, hash-only storage, the uniform refusal, the cookie and origin check, and
the untouched public page.

**Recommendation.** Build it as above.
