# Intake to vault: design

Status: draft for the owner (gate D). Written by the intake-sync lead on 2026-12-25 while the owner is away. Every choice marked "level 1 default, owner to confirm" is the lead's recommendation, built on and open to change.

Issue: doyled-it/behind-the-screen#15. Site repo: `dungeon-games-intake` (private), branch `bts/intake-sync`. Plugin repo: this one, branch `doyled-it/intake-sync`. Builds on `docs/superpowers/specs/2026-12-24-behind-the-screen-design.md` ("Player intake to vault") and `docs/vault-standard.md` (pc notes).

## What changes, in one paragraph

Today the intake form validates a character, posts it to a private Discord channel and returns a copy-paste note. The site stores nothing. This change adds one thing: after a successful Discord post, the site also keeps a short-lived, signed copy of the character in a Cloudflare D1 table. The DM's plugin pulls those copies with a per-campaign token, checks the signature, shows a dry run of the PC notes it would write into the active campaign, writes them on confirm, then tells the site to delete them. The site never writes to the vault. The anonymous note form (lines and veils) is not touched and stores nothing, as before.

## Decisions for the owner

Each one has the lead's recommendation. All are "level 1 default, owner to confirm".

1. **Storage: D1, not KV.** Pull-then-delete needs a query by campaign and age, an atomic delete, and an immediate read after write. D1 (SQLite) does all three. KV lists are eventually consistent and have no multi-key delete. KV's free per-key expiry is the one thing D1 lacks; the site purges expired rows on every request instead (Pages Functions have no cron). One database, three small tables.
2. **Retention: deleted when collected, otherwise after 30 days.** The plugin acknowledges what it wrote and the site deletes those rows at once. Anything never collected is purged after 30 days (`RETENTION_DAYS` in `src/config.ts`). A record the DM declines in the dry run stays until it expires. The form says all of this in plain words.
3. **What is stored: only what the PC note needs.** Character name, player name, class, species, level, HP, AC, initiative modifier, district, pronouns, age, background, bond, want and connection. Never stored: the spark origin and the "secret from the group" (they go to Discord only, as today), the honeypot value, the Turnstile token, the IP address, the user agent, any header.
4. **Discord forwarding stays.** The DM still gets the Discord message first, with the GM-only secrets. Storage runs after a successful post and is best effort: if it fails the player still gets a success reply and the copy-paste note, and the reply says the vault copy was not kept (`stored: false`). Reason to keep Discord: it is how the DM learns of a submission, and it carries the two fields the site refuses to store. Discord already holds the full submission with no expiry, so the store adds a second copy but not a new kind of exposure; the short retention keeps that second copy small.
5. **Token handling.** One random token per campaign, shown once, stored on the site only as a SHA-256 hash, revocable by setting `revoked_at`. In the plugin the token goes to Obsidian's `SecretStorage` (OS keychain, not part of the vault, not synced) when the app provides it, and otherwise to the plugin's `data.json` with a warning. See "Token and connection string".
6. **Signing: ECDSA P-256, site key.** Settled under "Signed records". The owner generates the key pair at provisioning; the private half is a Pages secret.
7. **Form wording.** The notice text under "Form changes" is the privacy promise. The owner should read it, since it commits the site to the 30 day figure.

## Threat model

Assets: player names and character details (low sensitivity, but personal data); the DM's pull token.

- A stranger guesses or brute-forces a token: 256 bits of entropy, uniform 401, throttle on failures.
- A stranger submits junk to fill storage: existing Turnstile, same-origin, size and honeypot guards run first; the store caps pending rows per campaign.
- A stranger reads another campaign's records with a valid token for one campaign: the token row names its campaign; every query is scoped by it.
- Someone with only database write access inserts or edits records: they cannot sign, so the plugin refuses them.
- A record is replayed into a different campaign or a different vault: the campaign is inside the signed bytes and the plugin compares it with its own.
- A player writes text meant to break notes (YAML, Markdown, Dataview, Templater, links, tags): the plugin re-validates and escapes everything; see "Note writing".
- The DM's token leaks through a synced `.obsidian/` folder: a leaked token can only read and delete that campaign's pending, short-lived records. The DM revokes it with one SQL line.
- Out of scope: a compromise of the Cloudflare account (it holds the signing key and the database alike).

## Site: data and endpoints

Table definitions live in `migrations/0001_intake.sql` and apply with `wrangler d1 migrations apply`.

- `submissions(id TEXT PRIMARY KEY, campaign TEXT NOT NULL, created_at INTEGER NOT NULL, payload TEXT NOT NULL, sig TEXT NOT NULL)` with an index on `(campaign, created_at)`. `created_at` is Unix seconds. `payload` is the JSON text that was signed.
- `tokens(token_hash TEXT PRIMARY KEY, campaign TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER)`.
- `auth_failures(campaign TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (campaign, window_start))`.

All SQL uses prepared statements with bound parameters. Rows older than `RETENTION_DAYS` are deleted at the start of submit, pull and ack, so a quiet site still purges on the next visit.

Bindings: `DB` (D1), and Pages secret `INTAKE_SIGNING_KEY` (the private JWK as JSON). With either missing, storage is off and the site behaves exactly as it does today; the pull and ack endpoints return 503.

**Submit** (`functions/the-dungeon-games/intake/api/submit.ts`, existing). After the existing guards, validation and a successful Discord post, build the stored payload (the fields in decision 3, in a fixed order, as one JSON string), sign it, and insert it, unless the campaign already has `MAX_PENDING` (200) rows. The reply gains `stored: boolean`. Everything before the Discord post is unchanged, so the existing guard tests keep meaning what they meant.

**Pull** (`.../intake/api/pull`, POST). Request: `Authorization: Bearer <token>`, JSON body `{ "campaign": "<slug>" }`. Response: `{ ok: true, records: [{ id, campaign, created, payload, sig }] }`, oldest first, at most 50. `payload` is the exact signed string. Pull does not delete; a failed or abandoned pull loses nothing.

**Ack** (`.../intake/api/ack`, POST). Same auth. Body `{ "campaign": "<slug>", "ids": ["..."] }`, at most 50 ids. Deletes those ids where `campaign` matches the token's campaign. Returns `{ ok: true, deleted: n }`. Deleting an id that is already gone is not an error, so a repeated ack is safe.

**Auth** (`src/intake-auth.ts`). The campaign comes from the body and must be in the site's campaign list (today only `the-dungeon-games`). Load the live token hashes for that campaign, hash the presented token with SHA-256, compare against every row with the existing constant-time `constantTimeEqual` and no early exit. An unknown campaign, a missing header, a bad token and a revoked token all take the same path (a dummy hash stands in when there are no rows) and return the same `401 {"ok":false,"errors":["Unauthorized."]}`. Pull and ack are not browser endpoints: they send no CORS headers and require a custom header, so a web page cannot call them. They skip the same-origin and Turnstile guards (a plugin cannot satisfy either) but keep the content-type, body size and JSON object checks.

**Throttle.** Every failed auth adds one to `auth_failures` for that campaign and 10 minute window. Past 30 failures in a window, further failed attempts get 429 without more database work. A valid token is checked first and always passes, so an attacker cannot lock the DM out. Pages Functions have no rate limit binding, so this is the most the code can do; the PR also asks the owner to add a Cloudflare rate limiting rule on the two paths in the dashboard (an outward-facing change the owner makes).

**Token script** (`scripts/intake-keys.ts`, run locally, writes nothing to disk). `keygen` prints a new P-256 key pair as JWK (the private one for `wrangler pages secret put`, the public one for tokens). `token <campaign> --pub <jwk>` prints a fresh token and its SQL insert, plus the connection string. It runs on the owner's machine; no secret touches the repo.

## Signed records

- **Signed by** the site's Pages Function, with an ECDSA P-256 / SHA-256 private key kept in the `INTAKE_SIGNING_KEY` secret.
- **Signed bytes** (UTF-8): `bts-intake/1\n<campaign>\n<id>\n<created>\n<payload>`, where `payload` is the exact JSON string stored in the row. Nothing is re-serialised, so there is no canonicalisation to get wrong across two repos.
- **Signature**: base64url of the raw 64 byte r||s form that WebCrypto produces. ECDSA P-256 is in WebCrypto in Workers, Node and every Obsidian build; Ed25519 is not in older Electron.
- **The plugin verifies** with the public key from the connection string (pinned at setup, never fetched from the network). It rejects a record whose signature fails, whose `campaign` differs from the connection's, or whose payload does not parse to the exact expected shape. A rejected record is listed in the dry run as "rejected" with the reason, is never written, and is not acknowledged.
- **What this proves**: the site accepted this payload for this campaign at this time, and nothing since has changed it. **What it does not prove**: that the player is who they claim to be, or that the site itself is uncompromised.

## Token and connection string

The token is 32 random bytes, base64url. The site stores `SHA-256(token)` as hex. A high entropy random token needs no slow hash or salt.

The DM sets up one value, the **connection string**: `bts-intake1.<base64url JSON>` with `{ v: 1, site: "https://dnd.doyled-it.com", campaign: "the-dungeon-games", token, key: <public JWK> }`. The campaign must equal the `bts-id` of the campaign note, as the vault standard already says. The plugin parses it strictly: the site must be `https` (plain `http` only for `localhost` and `127.0.0.1`), the campaign a lowercase slug, the key an EC P-256 public JWK.

Where it lives in the plugin. The command "Set up intake connection" opens a modal with a password-style field. Site, campaign and public key are saved in plugin settings (not secret). The token is saved with `app.secretStorage.setSecret` when that API exists, and otherwise in `data.json`. The modal states which one happened. **Warning shown to the DM**, in the modal and in the docs: plugin data is plain text in `.obsidian/plugins/behind-the-screen/data.json` and travels with Obsidian Sync, git or a cloud folder if the config folder is synced; if the token is in `data.json`, exclude that file from sync or from any public repo; if you think it leaked, revoke it with the SQL line the token script printed. `manifest.json` `minAppVersion` is not raised (SecretStorage is optional, with the plain-text fallback); owner to confirm that stays.

## Plugin: modules

All pure code is in `src/core/intake/` and imports no `obsidian`.

- `connection.ts`: `parseConnection`, `formatConnection`. Strict, never throws, returns `{ ok, error }`.
- `verify.ts`: `verifyRecord(record, connection): Promise<VerifiedRecord | Rejected>`. WebCrypto only.
- `payload.ts`: `parsePayload(text)`. Exact key set, types, length caps and number ranges, mirroring the site's `LIMITS`. Whitespace flattened to one line again, so a hostile or buggy server cannot send a multi-line field.
- `pc-note.ts`: `buildPcNote(character, campaignLink)` and `pcNotePath(campaign, name, existingPaths)`.
- `diff.ts`: a small line diff for the dry run (no dependency).
- `plan.ts`: `planIntakeImport(records, connection, vault, campaign)` returns an `IntakePlan` with one entry per record: `create`, `unchanged`, `conflict` (a note already exists and differs; carries the diff), or `rejected`. `formatIntakeReport` renders it as text. The plan is the dry run: nothing is written.
- `apply.ts`: `applyIntakePlan(vault, plan, choices)` writes `create` entries, writes a `conflict` only when `choices.replace` includes its path, re-reads each target before writing and skips it if it changed since the plan (the same per-note guard as the Strong Start importer), and restores earlier writes if one fails. It returns the ids it wrote or found identical, which are the ids to acknowledge.
- `client.ts`: `pullRecords` and `ackRecords` over an injected `Http` interface, so core never touches the network API. Responses are size-capped and shape-checked.

UI (`src/ui/`): `intake-connection-modal.ts` (the paste field and warning), `intake-pull-modal.ts` (the dry run with one Replace checkbox per conflict, Apply and Cancel), and an `Http` and `create`/`write` implementation over Obsidian's `requestUrl` and `vault.create`. `src/main.ts` gains two commands, `set-up-intake` and `pull-intake`, and nothing else; no setting is renamed or removed (new keys: `intakeSite`, `intakeCampaign`, `intakeKey`, `intakeToken`).

The pull command refuses to run when there is no active campaign, or when the active campaign's `bts-id` is not the connection's campaign, so records can never land in the wrong campaign.

## Note writing

A PC note at `<campaign folder>/pcs/<Name>.md`, using only keys the pc schema already has: `bts-type: pc`, `bts-campaign`, `name`, `hp`, `ac`, `level`, `modifier`, `bts-player`, `bts-class`, `bts-ancestry`, `bts-status: active`. No `bts-visibility`, so the note is private by default. District, pronouns, age, background, bond, want and connection go in the body. The note is run through `validateNote` before the plan accepts it.

Injection rules, because the text comes from other people:

- Frontmatter is built by the `yaml` serializer with every string forced to double quotes, never by string concatenation. Numbers are re-checked as integers in range.
- Body text is written one line per field. The plugin escapes backslash, backtick, `*`, `_`, `[`, `]`, `<`, `>`, `#`, `|`, `~`, `$`, `%`, `{`, `}`, `=`, `^` and `!`, so a player cannot create links, embeds, tags, callouts, comments, math, highlights, Templater or Dataview syntax, or a code fence.
- The file name is made from the character name with path separators, reserved characters, leading dots and control characters removed and the length capped. A name that collapses to nothing falls back to `Character`. A path that already exists is a conflict, never silently reused.
- The player's name is written only to `bts-player`, which the standard says is never published.

## Form changes (site)

Above the Register button on the intake page, a notice (to be set in `public/the-dungeon-games/intake/index.html`, plain text, no new script):

> Your character goes to your DM on Discord. Your DM's Obsidian can also collect it from this site, so a copy is kept here: your player name, your character's details and the answers in the note below. The spark origin and the secret from the group are never kept. The copy is deleted as soon as your DM collects it, or after 30 days if they do not.

The success panel adds one sentence from the reply's `stored` flag: either "A copy is held for your DM's vault." or "Your DM has it on Discord. A vault copy could not be kept." The README's "Privacy and abuse" section and the form's meta description stay accurate. The lines and veils page and function are unchanged.

## Cross-repo surface

- Site: `src/intake-store.ts` (store interface, D1 and in-memory), `src/intake-auth.ts`, `src/intake-sign.ts`, new `pull.ts` and `ack.ts` functions, the submit function, form HTML and client copy, `migrations/`, `scripts/intake-keys.ts`, `wrangler.toml` (commented binding), README, tests.
- Plugin: `src/core/intake/`, two modals, `src/main.ts`, `README.md` and a short `docs/intake.md`, tests, fixtures (invented).
- The site never reads the vault and the plugin never reads the site's database. The one contract is the record shape and the signed bytes, written down here and pinned by a shared test vector committed in both repos.
- Not in this change: the SRD creator (#18, which will submit through the same endpoint), the publish bundle (#16), any Cloudflare provisioning or deploy.

## New dependencies

- Site, dev only: `miniflare`, so tests can run the D1 code against a real local D1 binding instead of a hand-written fake. It is already installed as a dependency of `wrangler`; this lists it directly and pins the same range. No runtime dependency.
- Plugin: none. `yaml` is already a dev dependency and is bundled for the note writer, as the Strong Start importer does. (Check at build: if `yaml` is not in the production bundle today, it is added there and listed in the PR.)

## Provisioning (for the owner, in the PR, not run by anyone here)

1. `wrangler d1 create dnd-intake`, then put the returned id in `wrangler.toml` under the commented `[[d1_databases]]` block and uncomment it.
2. `wrangler d1 migrations apply dnd-intake --remote`.
3. `npm run intake:keys -- keygen`, then `wrangler pages secret put INTAKE_SIGNING_KEY --project-name dnd` with the private JWK.
4. `npm run intake:keys -- token the-dungeon-games --pub <public JWK file>`, run the printed SQL with `wrangler d1 execute dnd-intake --remote --command ...`, and give the DM the connection string.
5. Add a Cloudflare rate limiting rule on `/the-dungeon-games/intake/api/pull` and `/ack`.
6. `npm run deploy`.

To revoke: `UPDATE tokens SET revoked_at = strftime('%s','now') WHERE campaign = 'the-dungeon-games';`, then issue a new token.

## Testing

Both repos: tests first, then the smallest code. Site: unit tests for validation of the stored payload, signing and verification against a fixed key and a committed test vector, auth (right token, wrong token, revoked, unknown campaign, missing header, timing path), throttle, retention purge, ack scoping by campaign, the full submit to pull to ack path against a Miniflare D1 binding, and the existing guard tests untouched. Plugin: connection parsing, verification (tampered payload, wrong campaign, wrong key, truncated signature), payload parsing, note building with hostile inputs (YAML and Markdown injection, path traversal names), plan and apply (create, unchanged, conflict with diff, replace only when chosen, changed-since-plan, rollback), the client with a fake `Http`, and the commands with the obsidian mock. Screen checks: the form at desktop and phone width, and the pull modal in a sandboxed Obsidian on a copy of `template-vault/`.

## Stress test (self-review by the proposer; no fresh agent was launched)

Strongest form of the design: a small, signed, short-lived mailbox between a public form and one DM's vault, where the site holds minimal data and the plugin treats everything it receives as hostile.

Challenges.
1. *Signing adds work and the TLS channel already protects transit.* True for transit. It earns its place against database tampering and cross-campaign replay, and it costs one function on each side plus one test vector. Kept, with the limits stated above.
2. *If the plugin's write fails after the site deleted the rows, the character is lost.* The site deletes only on ack, and the plugin acks only after a write or an identical-note check succeeds. A crash between write and ack gives a duplicate pull that plans as `unchanged`.
3. *Declined records sit on the server up to 30 days.* Accepted; the form says 30 days.
4. *A notice that says a copy is kept is false before provisioning.* Mitigation: the PR orders provisioning before deploy, the success panel reports the real `stored` value, and the notice is worded as what the site can do. Residual risk is the owner deploying without provisioning; flagged in the PR.
5. *`Discord first, store second` can leave a record on Discord that the vault never gets.* The DM sees it on Discord and the player has the note; the reply says so. Making store failure fail the whole submit would trade a player-visible error for the same outcome.

Concessions: the throttle is per campaign, not per client, so a flood of bad tokens fills the failure counter; it cannot lock out a valid token. The dashboard rate limit rule is the real brake.

Revised recommendation: unchanged.

## Implementation notes (deviations found while building)

- Miniflare 5 changed its option shape, so the site's local D1 tests go through `convertV4MiniflareOptions`.
- The site keeps a minimal `D1Database` type of its own instead of pulling in the Workers types package.
- Local `wrangler d1 migrations apply --local` needs a throwaway config while the binding is commented out in `wrangler.toml`.
- A failed token for an unknown campaign counts against a shared `_unknown` throttle bucket, so campaign names cannot be probed through response differences.
- A throttled attempt gets 429 with its own message. A valid token is checked first and always passes, so a flood of bad tokens cannot lock the DM out.
- The lazy purge also deletes `auth_failures` rows older than 6 hours.
- `pcNotePath` treats only paths in the same pull as taken; a path that already exists in the vault becomes a conflict, not a renamed note.
- Obsidian `SecretStorage` has no delete call, so Remove writes an empty secret.
- A failed apply returns no ids to acknowledge.
- Token storage lives in `src/ui/intake-connection.ts`, outside `src/core/`, because it needs the Obsidian API.
- Screen check (S): the pull modal was driven in a sandboxed Obsidian against a local mock site. Four records gave 2 create, 1 conflict with a diff, 1 rejected (bad signature). Apply without Replace wrote two notes, kept the conflicting note, and acknowledged only the two written ids. A hostile payload (links, embeds, tags, template syntax, a fake frontmatter fence, a code span) came out as inert text.

## Review round 1 (security, Opus 4.8 high): outcome

No high or medium findings. Three low findings:

1. Unauthenticated pull and ack requests ran the purge writes. Fixed: the purge now runs only after the token is accepted (site commit "purge only after the token is accepted", with a test).
2. Invisible and directional Unicode (NEL, bidi overrides and isolates, zero-width characters, byte order mark, soft hyphen) survived the note escaper and could spoof display or make file names look alike. Fixed: `flatten` and `safeName` strip them, with tests.
3. Obsidian `requestUrl` follows redirects and the plugin cannot turn that off or see the final URL, so a redirect from the pinned site could carry the bearer token elsewhere. Accepted as a residual risk, not fixable in the plugin: only the site operator can cause a redirect (which is outside the threat model), the plugin calls exact paths on a pinned https origin, and the token only reads and deletes that campaign's short-lived copies and can be revoked with one SQL line. The response size cap runs after the body is read for the same reason. Owner to confirm.
