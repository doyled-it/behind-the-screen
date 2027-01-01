# Intake sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The intake site keeps a short-lived signed copy of each character; the plugin pulls them with a per-campaign token, shows a dry run of PC notes, writes on confirm and acknowledges.

**Architecture:** Two repos, one contract (the signed record). Site (`dungeon-games-intake`, branch `bts/intake-sync`) adds a D1-backed store, sign/auth helpers and `pull`/`ack` Pages Functions. Plugin (this repo) adds pure `src/core/intake/` plus thin UI. Tasks S1 to S5 are site tasks, P1 to P6 plugin tasks.

**Tech Stack:** TypeScript, Vitest, Cloudflare Pages Functions and D1 (local emulation only, Miniflare), WebCrypto ECDSA P-256, Obsidian API, `yaml`.

**Spec:** `docs/superpowers/specs/2026-12-25-intake-sync-design.md`

## Global Constraints

- No em dashes anywhere (code, comments, docs, commits). No emoji in UI; use `setIcon` icons.
- Never create, change or delete a Cloudflare resource. Tests and dev use local emulation only, run as `env -i HOME=<scratch> ...` with HOME printed first for any real external tool (wrangler, Obsidian).
- Invented fixtures only; no real player data. The plugin repo is public: no private paths.
- `src/core/` never imports `obsidian`. `schemas/` and existing settings keys, command ids and the manifest id do not change.
- Constants: `RETENTION_DAYS = 30`, `MAX_PENDING = 200`, pull and ack batch at most 50, auth failure window 10 minutes with a limit of 30, signing string `bts-intake/1\n<campaign>\n<id>\n<created>\n<payload>`, signature base64url of the raw 64 byte ECDSA P-256 / SHA-256 value, connection string prefix `bts-intake1.`.
- Shared test vector: `fixtures/intake/signed-record.json` (plugin) and `test/fixtures/signed-record.json` (site) are byte-identical. It holds the public JWK and one signed record. Neither repo stores the private key.
- Conventional Commits, each commit ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push.
- Site files outside this change (`scripts/build-site.ts`, publish pages) are not touched; another lead owns them.

## Review Focus

- Player text with newlines, quotes, `---`, `[[x]]`, `![[x]]`, `#tag`, backticks, `<%`, `{{`, `%%` in every text field: must never alter note structure (P2).
- Character name like `../../x`, `.hidden`, `a/b`, `CON`, empty or 500 characters long: must yield a safe file name inside `pcs/` (P2).
- A pulled record signed for another campaign or with one byte changed: rejected, not written, not acked (P1, P3).
- A note already at the target path that differs: never overwritten without the diff and an explicit choice (P3, P4).
- Ack after a crash between write and ack: the next pull plans `unchanged` and acks (P3).
- A valid token must keep working while the failure counter is over the limit (S3).
- Storage failure or missing binding: submit still succeeds with `stored:false` and existing guard behaviour is unchanged (S4).

---

## Site tasks

### Task S1: Stored payload and signing

**Files:**
- Modify: `src/intake.ts`, `src/config.ts`
- Create: `src/intake-sign.ts`
- Test: `test/intake-sign.test.ts`, fixture `test/fixtures/signed-record.json` (exists)

**Interfaces:**
- Produces in `src/config.ts`: `RETENTION_DAYS = 30`, `MAX_PENDING = 200`, `INTAKE_CAMPAIGNS = ["the-dungeon-games"]`.
- Produces in `src/intake.ts`: `buildStoredPayload(i: Intake): string` returning the JSON string with keys in this order: `v:1, character, player, class, species, level, hp, ac, modifier, district, pronouns, age, background, bond, want, connection`. It must not contain `spark` or `secret`.
- Produces in `src/intake-sign.ts`: `signingBytes(r: {campaign: string; id: string; created: number; payload: string}): Uint8Array`; `signRecord(privateJwk: JsonWebKey, r): Promise<string>` (base64url sig); `verifyRecord(publicJwk: JsonWebKey, r & {sig: string}): Promise<boolean>`; `generateKeyPair(): Promise<{privateJwk: JsonWebKey; publicJwk: JsonWebKey}>`.

- [ ] **Step 1: Write failing tests.** `buildStoredPayload` for a spellcaster with spark and secret contains neither text and parses to the fixture payload for the fixture inputs; `verifyRecord(vector.publicKey, vector.record)` is true; changing one payload byte, the campaign, the id or `created` makes it false; a record signed with a fresh `generateKeyPair()` verifies with that public key and not with the vector key; a truncated signature returns false rather than throwing.
- [ ] **Step 2: Run** `npx vitest run test/intake-sign.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the interfaces above with WebCrypto `ECDSA`/`SHA-256`, import JWK with `ext: false`.
- [ ] **Step 4: Run** the same command and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): stored payload and ECDSA record signing (#15)`.

### Task S2: D1 store and migration

**Files:**
- Create: `migrations/0001_intake.sql`, `src/intake-store.ts`
- Modify: `package.json` (devDependency `miniflare`, same range wrangler resolves; run `npm install -D miniflare`)
- Test: `test/intake-store.test.ts`

**Interfaces:**
- Consumes: `RETENTION_DAYS`, `MAX_PENDING` (S1).
- Produces in `src/intake-store.ts`: `interface IntakeStore { insert(r: StoredRecord): Promise<boolean> /* false when MAX_PENDING reached */; list(campaign: string, limit: number): Promise<StoredRecord[]> /* oldest first */; remove(campaign: string, ids: string[]): Promise<number>; purgeExpired(now: number): Promise<void>; tokenHashes(campaign: string): Promise<string[]> /* live only */; noteFailure(campaign: string, now: number): Promise<number> /* count in window */; failureCount(campaign: string, now: number): Promise<number> }`; `type StoredRecord = {id; campaign; created; payload; sig}`; `d1Store(db: D1Database): IntakeStore`; `memoryStore(): IntakeStore` (test double with the same behaviour).
- Migration creates the three tables of the spec and the `(campaign, created_at)` index.

- [ ] **Step 1: Write failing tests** that run the same suite against `memoryStore()` and `d1Store()` on a Miniflare D1 (`new Miniflare({modules: true, script: "export default {}", d1Databases: {DB: "test"}})`, `getD1Database("DB")`, apply the migration file text with `exec`): insert then list oldest first and limited; insert refuses past `MAX_PENDING`; `remove` deletes only ids of the given campaign and returns the count, and a second call returns 0; `purgeExpired` deletes rows older than 30 days and keeps newer ones; `tokenHashes` omits revoked rows; `noteFailure` counts per campaign and 10 minute window and a new window starts at 0. Assert a hostile id such as `x' OR '1'='1` is stored and removed as plain data.
- [ ] **Step 2: Run** `npx vitest run test/intake-store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with prepared statements and `.bind()` only; `noteFailure` upserts on `(campaign, window_start)`; the window start is `now - now % 600`.
- [ ] **Step 4: Run** the test and `npm run typecheck`. Expected: PASS. Add `miniflare` to the lockfile in the same commit.
- [ ] **Step 5: Commit** `feat(intake): D1 store, migration and in-memory double (#15)`.

### Task S3: Auth and the pull and ack endpoints

**Files:**
- Create: `src/intake-auth.ts`, `src/intake-sync.ts`, `functions/the-dungeon-games/intake/api/pull.ts`, `functions/the-dungeon-games/intake/api/ack.ts`
- Test: `test/intake-sync.test.ts`

**Interfaces:**
- Consumes: `IntakeStore`, `hashToken` below, `constantTimeEqual` from `src/invite.ts`, `json` from `src/submit-handler.ts`.
- Produces in `src/intake-auth.ts`: `hashToken(token: string): Promise<string>` (hex SHA-256); `authenticate(request: Request, campaign: unknown, store: IntakeStore, now: number): Promise<{ok: true; campaign: string} | {ok: false; status: 401 | 429}>`. Compares against every live hash with no early exit, uses a dummy hash when there are none or the campaign is unknown, notes a failure on a bad attempt, returns 429 only for a failed attempt when the window count is over 30.
- Produces in `src/intake-sync.ts`: `handlePull(request, env: SyncEnv, store: IntakeStore, now: number): Promise<Response>` and `handleAck(...)`, where `SyncEnv = { DB?: D1Database; INTAKE_SIGNING_KEY?: string }`. Both return 503 `NOT_CONFIGURED` when `DB` or the key is missing, require `application/json` and body under `LIMITS.maxBodyBytes`, call `store.purgeExpired(now)` first, and answer every auth failure with `{ok:false,errors:["Unauthorized."]}`.
- The two function files are thin: build `d1Store(env.DB)` and call the handler.

- [ ] **Step 1: Write failing tests** with `memoryStore()`: a valid token pulls records oldest first, at most 50, with `{id,campaign,created,payload,sig}`; wrong token, revoked token, unknown campaign, missing header, non-string campaign and a token for another campaign all return the identical 401 body; pull does not delete; ack deletes only listed ids of the token's campaign, accepts at most 50 ids, rejects non-string ids with 400, and is idempotent; after 31 failures in a window a bad token gets 429 while a valid token still gets 200; no response carries an `access-control-allow-origin` header; missing `DB` gives 503; expired rows are gone after a pull.
- [ ] **Step 2: Run** `npx vitest run test/intake-sync.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as specified. Do not log tokens, hashes or records.
- [ ] **Step 4: Run** the test and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): token auth, pull and ack endpoints (#15)`.

### Task S4: Store on submit, form notice, key script, config and docs

**Files:**
- Modify: `functions/the-dungeon-games/intake/api/submit.ts`, `src/submit-handler.ts` (only an optional `afterSend` hook that runs after a successful webhook post and may add fields to the reply; guards untouched), `src/client.ts`, `public/the-dungeon-games/intake/index.html`, `wrangler.toml`, `package.json` (script `intake:keys`, `dev` adds `--d1 DB`), `README.md`
- Create: `scripts/intake-keys.ts`
- Test: `test/intake.test.ts` (extend), `test/intake-keys.test.ts`

**Interfaces:**
- Consumes: `buildStoredPayload`, `signRecord`, `generateKeyPair` (S1); `IntakeStore` (S2); `hashToken` (S3).
- Produces: `storeSubmission(env, store, intake, now): Promise<boolean>` in `src/intake-sync.ts`: returns false when `DB` or key is missing, the cap is reached, or anything throws; never throws. The submit reply gains `stored: boolean`.
- `scripts/intake-keys.ts` exports `keygen(): Promise<string>` and `makeToken(campaign: string, publicJwk: JsonWebKey, site: string): Promise<{token: string; hash: string; sql: string; connection: string}>`; the CLI prints them and writes no file. The connection string is `bts-intake1.` + base64url of `{v:1, site, campaign, token, key}`.

- [ ] **Step 1: Write failing tests.** Submit with a store stores a signed record that `verifyRecord` accepts and whose payload lacks spark and secret, and the reply has `stored:true`; storage throwing, a full store and a missing binding each still give `ok:true` with `stored:false` and the Discord post made once; a honeypot or invalid submission stores nothing; every existing guard test still passes unchanged. `makeToken` returns a 43 character base64url token, a 64 character hex hash equal to `hashToken(token)`, an `INSERT` with the hash and campaign and no token text, and a connection string that decodes back.
- [ ] **Step 2: Run** `npx vitest run`. Expected: new tests FAIL, old tests PASS.
- [ ] **Step 3: Implement.** Add the notice from the spec ("Form changes") above the Register button in `index.html`, and make `src/client.ts` show the stored sentence in the success panel. In `wrangler.toml` add the `[[d1_databases]]` block commented out with a note on provisioning. In the README, rewrite "Privacy and abuse" to describe what is stored, for how long, the token, signing, the endpoints, the throttle, the provisioning steps and revoke SQL from the spec, and update the intake bullet in the page list and the Local development section (local D1 is created under `.wrangler/` by `wrangler pages dev --d1 DB`; add the migration step for local use).
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): store signed submissions, form notice, key script (#15)`.

### Task S5: End to end on local D1

**Files:**
- Test: `test/intake-e2e.test.ts`

- [ ] **Step 1: Write a test** using a Miniflare D1 and the real handlers: submit a valid form (mocked Discord `fetch`, Turnstile test secret), pull with a token made by `makeToken`, verify the returned record with the public key, ack, pull again and see none; revoke the token by SQL and see 401.
- [ ] **Step 2: Run** `npx vitest run test/intake-e2e.test.ts`. Expected: PASS once S1 to S4 are in; fix any seam bug found, with its own failing test first.
- [ ] **Step 3: Manual local run** as one command: `env -i HOME="$SCRATCH" PATH="$PATH" ...` printing HOME first, `wrangler pages dev dist --d1 DB` with a throwaway `.dev.vars` (test Turnstile secret, a generated signing key), then list files changed under the real home by mtime. Record the output in the PR.
- [ ] **Step 4: Commit** `test(intake): end to end on local D1 (#15)`.

---

## Plugin tasks (this worktree)

### Task P1: Connection string, payload parsing and signature verification

**Files:**
- Create: `src/core/intake/types.ts`, `connection.ts`, `payload.ts`, `verify.ts`, `index.ts`
- Test: `tests/intake/connection.test.ts`, `tests/intake/payload.test.ts`, `tests/intake/verify.test.ts`; fixture `fixtures/intake/signed-record.json` (exists)

**Interfaces:**
- Produces in `types.ts`: `IntakeRecord = {id: string; campaign: string; created: number; payload: string; sig: string}`; `Connection = {site: string; campaign: string; token: string; key: JsonWebKey}`; `IntakeCharacter = {character; player; class; species; district; pronouns; background; bond; want; connection: string; level; hp; ac; modifier; age: number}`.
- `connection.ts`: `parseConnection(text: string): {ok: true; value: Connection} | {ok: false; error: string}` (strict: prefix, base64url JSON, `v:1`, `https` site or `http` for `localhost`/`127.0.0.1`, campaign matches `^[a-z0-9]+(-[a-z0-9]+)*$`, token 43 base64url chars, key `kty EC`, `crv P-256`, `x`, `y`, no `d`); `formatConnection(c: Connection): string`.
- `payload.ts`: `parsePayload(text: string): {ok: true; value: IntakeCharacter} | {ok: false; error: string}`: exact key set with `v:1`, string fields flattened to one line and trimmed, lengths at most 80 (short fields) or 600 (bond, want, connection), required fields non-empty, integers in the ranges `level 1-20, hp 1-999, ac 1-40, modifier -10..20, age 1-999`, extra or missing keys rejected.
- `verify.ts`: `verifyRecord(record: IntakeRecord, conn: Connection): Promise<{ok: true; character: IntakeCharacter} | {ok: false; reason: string}>`: checks `record.campaign === conn.campaign`, the signature over the signing string, then `parsePayload`. Never throws.

- [ ] **Step 1: Write failing tests**: the fixture record verifies with the fixture key and yields `Wren Ash`; one changed payload byte, a changed id, a changed campaign (also when the signature was valid for the original), a different key, an empty or truncated signature, a record for another campaign and a payload with an extra key each give `ok:false` with a reason; connection round trip, and rejection of `http://example.com`, a key with `d`, a token of the wrong length, a bad prefix and a non-JSON body; payload with embedded newlines flattens to one line and a 700 character bond is rejected.
- [ ] **Step 2: Run** `npx vitest run tests/intake`. Expected: FAIL.
- [ ] **Step 3: Implement** with WebCrypto (`crypto.subtle`), no new dependency.
- [ ] **Step 4: Run** the tests, `npm run typecheck`, `npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): connection string, payload and signature checks (#15)`.

### Task P2: PC note and file name builder

**Files:**
- Create: `src/core/intake/pc-note.ts`
- Test: `tests/intake/pc-note.test.ts`

**Interfaces:**
- Consumes: `IntakeCharacter` (P1), `validateNote` from `src/core/validator.ts`, `Campaign` from `src/core/campaigns.ts`.
- Produces: `buildPcNote(c: IntakeCharacter, campaignLink: string): string` (the `"[[...]]"` text without quotes; the function quotes it); `pcNotePath(campaign: Campaign, name: string, taken: ReadonlySet<string>): string` returning `<campaign.folder>/pcs/<safe name>.md`; `campaignLink(campaign: Campaign, allPaths: readonly string[]): string` (basename when unique among Markdown paths, else path without `.md`); `escapeInline(text: string): string`.
- Frontmatter keys exactly: `bts-type`, `bts-campaign`, `name`, `hp`, `ac`, `level`, `modifier`, `bts-player`, `bts-class`, `bts-ancestry`, `bts-status: active`, built with `yaml` `stringify` and `defaultStringType: "QUOTE_DOUBLE"`, `defaultKeyType: "PLAIN"`. Body: a heading with the escaped name, then one bullet per field (District, Pronouns, Age, Background, Bond to the world, Want), then `## Ties and hooks` with the connection (if any) and an empty `## Notes`.

- [ ] **Step 1: Write failing tests**: output for the fixture character parses with `parseNote` to the expected keys and passes `validateNote` with no issues; for each hostile string (`"x\n---\nbts-type: npc"`, `[[Secret]]`, `![[Secret]]`, `#tag`, a triple backtick fence, `<% tp.system.prompt() %>`, `{{x}}`, `%%hidden%%`, `$$x$$`, `==x==`, `> [!note]`, `^block`, a 600 character line, `yes`, `null`, `2026-12-19`) placed in name, player, class, species and every body field: the parsed frontmatter still has exactly the expected keys with the hostile text as an exact string value, the body has no unescaped special character from the escape set, and a body regex finds no link, embed, tag or fence; `pcNotePath` for `../../x`, `.hidden`, `a/b`, `a\\b`, `CON`, `"   "`, a 500 character name, a name with `:*?"<>|#^[]` and one already in `taken` (gets a ` 2` suffix) always stays under `<folder>/pcs/` with no `..` segment.
- [ ] **Step 2: Run** `npx vitest run tests/intake/pc-note.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Escape set from the spec; file name rules from the spec (strip separators, reserved characters, control characters and leading dots, collapse whitespace, cap 80 characters, fall back to `Character`).
- [ ] **Step 4: Run** tests, typecheck, lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): injection-safe PC note builder (#15)`.

### Task P3: Dry-run plan, diff and report

**Files:**
- Create: `src/core/intake/diff.ts`, `plan.ts`, `report.ts`
- Test: `tests/intake/diff.test.ts`, `tests/intake/plan.test.ts`, `tests/intake/report.test.ts`

**Interfaces:**
- Consumes: `verifyRecord`, `buildPcNote`, `pcNotePath`, `campaignLink` (P1, P2), `VaultAdapter`.
- Produces: `diffLines(before: string, after: string): DiffLine[]` with `DiffLine = {kind: "same" | "add" | "del"; text: string}`; `IntakePlan = {campaign: Campaign; entries: IntakeEntry[]}`; `IntakeEntry = {id: string; name: string; path: string; action: "create" | "unchanged" | "conflict" | "rejected"; reason?: string; before: string; after: string; diff: DiffLine[]}`; `planIntakeImport(records: IntakeRecord[], conn: Connection, vault: VaultAdapter, campaign: Campaign): Promise<IntakePlan>`; `formatIntakeReport(plan: IntakePlan): string`.
- Rules: a record is `rejected` with the verify reason when verification fails; an existing note at the path with identical text is `unchanged`; with different text is `conflict` carrying the diff; two records for one name in one pull get distinct paths; the built note must pass `validateNote` or the entry is `rejected` with `would-not-validate`. Plan never writes.

- [ ] **Step 1: Write failing tests**: create, unchanged, conflict with a diff that marks the changed line, rejected for a tampered record, two same-name records, the report text lists each entry with its action and the diff for conflicts, and an empty pull gives an empty plan.
- [ ] **Step 2: Run** `npx vitest run tests/intake`. Expected: FAIL.
- [ ] **Step 3: Implement** `diffLines` as a line LCS (notes are under 100 lines).
- [ ] **Step 4: Run** tests, typecheck, lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): dry-run plan, diff and report (#15)`.

### Task P4: Apply with replace choice, guard and rollback

**Files:**
- Create: `src/core/intake/apply.ts`
- Test: `tests/intake/apply.test.ts`
- Modify: `src/core/import/strong-start/types.ts` is not touched; the new `CreatableVault` lives in `src/core/intake/apply.ts`.

**Interfaces:**
- Produces: `interface CreatableVault extends WritableVault { create(path: string, text: string): Promise<void>; remove(path: string): Promise<void> }`; `IntakeApplyResult = {written: string[]; ackIds: string[]; conflicts: string[]; skipped: string[]; failed?: {path: string; message: string}; rolledBack: string[]}`; `applyIntakePlan(vault: CreatableVault, plan: IntakePlan, choices: {replace: ReadonlySet<string>}): Promise<IntakeApplyResult>`.
- Rules: `create` entries are created when the path is still absent (else counted as a conflict); `conflict` entries are written only if their path is in `choices.replace` and the note still equals `before`; `unchanged` entries add their id to `ackIds` without a write; `rejected` and unchosen conflicts add nothing to `ackIds`; if a write fails, created notes are removed and replaced notes restored.

- [ ] **Step 1: Write failing tests** with an in-memory creatable vault: each rule above, a note edited after the plan is a conflict and left alone, a mid-run failure restores earlier writes, and `ackIds` never contains a rejected or declined record.
- [ ] **Step 2: Run** `npx vitest run tests/intake/apply.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests, typecheck, lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): guarded apply with replace choice (#15)`.

### Task P5: Network client

**Files:**
- Create: `src/core/intake/client.ts`
- Test: `tests/intake/client.test.ts`

**Interfaces:**
- Produces: `interface Http { post(url: string, headers: Record<string, string>, body: string): Promise<{status: number; text: string}> }`; `pullRecords(http: Http, conn: Connection): Promise<{ok: true; records: IntakeRecord[]} | {ok: false; error: string}>`; `ackRecords(http: Http, conn: Connection, ids: string[]): Promise<{ok: true; deleted: number} | {ok: false; error: string}>`.
- Requests go to `<site>/<campaign path>/intake/api/pull` and `/ack`. For campaign `the-dungeon-games` that is `/the-dungeon-games/intake/api/pull`. Headers: `Authorization: Bearer <token>`, `content-type: application/json`. Responses over 1 MiB or with the wrong shape are errors; 401 reads "The site did not accept the token", 429 "Too many attempts", 503 "Intake sync is not set up on the site". The token never appears in an error message.

- [ ] **Step 1: Write failing tests** with a fake `Http`: URL and headers, success, every status above, malformed JSON, an oversize body, records missing a field dropped as an error, ack in batches of 50, and a thrown network error becoming `ok:false` without the token in the text.
- [ ] **Step 2: Run** `npx vitest run tests/intake/client.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests, typecheck, lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(intake): pull and ack client (#15)`.

### Task P6: Commands, modals, settings, docs

**Files:**
- Create: `src/ui/intake-connection-modal.ts`, `src/ui/intake-pull-modal.ts`, `docs/intake.md`
- Modify: `src/main.ts` (two commands and four settings keys only), `src/ui/obsidian-vault-adapter.ts` (add `create`, `remove` to `ObsidianWritableVault`, and an `Http` over `requestUrl`), `styles.css` (prefix `bts-intake-`), `README.md`, `AGENTS.md` (an "Intake" section like the others), `tests/mocks/obsidian.ts` (minimal additions)
- Test: `tests/intake/commands.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: settings keys `intakeSite: string`, `intakeCampaign: string`, `intakeKey: JsonWebKey | null`, `intakeToken: string` (empty when held in `SecretStorage`); commands `set-up-intake` ("Set up intake connection") and `pull-intake` ("Pull new characters from the intake site").
- `set-up-intake` opens a modal with a password-type field, the plain-text warning from the spec, a Save and a Remove button. Save parses with `parseConnection`, stores the token with `app.secretStorage.setSecret("bts-intake-<campaign>", token)` when it exists (else `intakeToken`), and says which. Remove clears all four keys and the secret.
- `pull-intake` needs a connection and an active campaign whose `id` equals the connection campaign (else a Notice and stop); pulls, plans, shows the modal with the report, a Replace checkbox per conflict (off), Apply and Cancel. Apply runs `applyIntakePlan`, acks `ackIds`, reports written, skipped, conflicts and any ack failure, and refreshes campaigns. Icons via `setIcon`.

- [ ] **Step 1: Write failing tests** with the obsidian mock: both commands registered with those ids and names; pull with no connection, no active campaign and a campaign mismatch each show a Notice and make no request; a full pull with a fake `Http` writes the note, calls ack with the written id and shows the result; Cancel writes nothing and does not ack; a conflict is written only after its checkbox is ticked; Save stores the token in `secretStorage` when present and in `intakeToken` when not; Remove clears them; existing command ids still present.
- [ ] **Step 2: Run** `npx vitest run tests/intake/commands.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `docs/intake.md` covers setup, the warning, the token life cycle, what is pulled and deleted, and revoking. README gets a short Intake section and link.
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm test && npm run build && npm run format:check`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(intake): set up and pull commands with dry-run modal (#15)`.

---

## Finish (lead)

- [ ] Run full checks in both repos and `gitleaks detect` in both. Expected: clean.
- [ ] Gate S: screen checks (site form at desktop and phone width in the Orca browser; plugin modal in sandboxed Obsidian on a copy of `template-vault/`).
- [ ] Gate R: Opus 4.8 high security review on prepared diff packages from both repos; fix; Sonnet scoped re-review.
- [ ] Cross-repo audit (record shape, signing string, endpoint paths, campaign id rule, docs in both repos).
- [ ] Push both branches and open draft PRs linking each other, with the provisioning steps in the site PR.
