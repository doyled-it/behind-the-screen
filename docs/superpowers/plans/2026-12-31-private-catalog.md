# Private option sets implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:test-driven-development for each task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** invited players get extra option sets in the character creator; everyone else gets the SRD creator unchanged.

**Architecture:** a local importer compiles a hand-written JSONC file into an `OptionSet` and writes SQL for D1. One Pages Function serves the sets after a token check. The page loads them before it builds its catalog with the existing `mergeSets`.

**Tech stack:** TypeScript, Cloudflare Pages Functions and D1, esbuild, vitest, miniflare. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-31-private-catalog-design.md` (plugin repository). All code below is in the site repository.

## Global constraints

- Never write, generate from memory, fetch or paraphrase non-SRD game content. Fixtures use invented names and rules only.
- No deploy and no `wrangler` command that reaches Cloudflare. A local server or local D1 command runs as one `env -i HOME=<scratch>` command that prints HOME first.
- The server logs nothing about tokens, hashes or sets. Error bodies are fixed strings.
- No new dependency. No em dashes. Icon library rules of the site stay; no emoji.
- `npm test`, `npm run typecheck`, `npm run build` pass before a task is reported done.

## Review focus

1. A saved draft whose only private pick is a spell, feat or subclass, opened without access: the locked screen, draft bytes unchanged (Task 4).
2. A bad link opened while good access exists: the neutral message, and access stays (Tasks 2 and 4).
3. Names holding `'`, `;`, `--` or non-ASCII, loaded into a local D1: read back byte for byte (Task 3).
4. A set re-imported with fewer chunks, or an import stopped before the pointer statement: the gate serves one whole version (Tasks 2 and 3).
5. A slow catalog reply: Turnstile still renders and the page does not show the locked screen while loading (Task 4).

## Shared files (written by the lead before the workers branch)

`src/private-catalog/shared.ts`:

```ts
export const CATALOG_PATH = "/the-dungeon-games/creator/api/catalog";
export const COOKIE_NAME = "bts_catalog";
export const COOKIE_PATH = "/the-dungeon-games/creator/api";
export const COOKIE_MAX_AGE = 90 * 24 * 60 * 60; // seconds
export const MARKER_KEY = "bts-invite:the-dungeon-games";
export const CHUNK_BYTES = 50_000; // per stored chunk, counted after SQL quote doubling, UTF-8
export const FAILURE_BUCKET = "_catalog"; // row key in auth_failures
```

`migrations/0002_private_catalog.sql`:

```sql
CREATE TABLE catalog_tokens (token_hash TEXT PRIMARY KEY, label TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
CREATE TABLE catalog_sets (id TEXT PRIMARY KEY, version TEXT NOT NULL, generation TEXT NOT NULL, chunks INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE catalog_chunks (set_id TEXT NOT NULL, generation TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (set_id, generation, seq));
```

Worker A does Tasks 1 and 3. Worker B does Tasks 2 and 4. The lead does Task 5 and merges.

---

### Task 1: Authoring format, compiler, fixture

**Files:**
- Create: `src/private-catalog/jsonc.ts`, `src/private-catalog/compile.ts`, `test/fixtures/private-catalog/ember.jsonc`, `docs/private-catalog.example.jsonc`, `test/private-catalog-jsonc.test.ts`, `test/private-catalog-compile.test.ts`
- Modify: `src/creator/data/types.ts` (`Feat.abilityIncrease?: { total: number; only?: Ability[] }`), `src/creator/engine/reconcile.ts`, `src/creator/engine/missing.ts`, `src/creator/ui/model.ts`, `src/creator/ui/screens.ts` (call sites only)

**Interfaces (produces):**

```ts
// jsonc.ts: // and /* */ comments and trailing commas; duplicate keys, __proto__, constructor and prototype are errors.
export interface CatalogError { line: number; path: string; message: string }
export function parseJsonc(text: string): { value: unknown; lines: Map<string, number> } | { error: CatalogError };
// compile.ts
export const FILE_LIMITS = { bytes: 1_000_000, compiledBytes: 1_000_000, entries: 1000, name: 60, depth: 12 };
export function compileCatalog(text: string): { ok: true; set: OptionSet; warnings: string[] } | { ok: false; errors: CatalogError[] };
// engine
export function asiRule(featId: string | undefined, feats?: Feat[]): { total: number; only?: Ability[] };
export function asiOptions(build: Build, a: Ability, config: CampaignConfig, cat: Catalog): NumberOption[];
```

**File format.** Top level: `set {id, name, version}`, `sources [{id, title}]`, and the optional arrays `species`, `backgrounds`, `classes`, `subclasses`, `feats`, `spells`, `weapons`, `armor`, plus `tools` and `languages` (strings). Every entry, feature and option has `id` (`<set id>:<slug>`, slug `[a-z0-9-]{1,40}`), `name`, `page` (1 to 9999) and `source` (a listed source id; nested items inherit their parent's). Set id `[a-z][a-z0-9-]{1,30}`, never the SRD set id. Names and titles: one line, at most 60, no control characters and none of `< > [ ] | \` \`` and backslash. Unknown keys are errors at every level.

| Entry | Keys beyond the common ones |
| --- | --- |
| species | `size` (`Small`, `Medium`), `speed` 5..60, `darkvision?` 0..300, `hpPerLevel?` 0..3, `cantrips?`, `traits[]`, `lineageLabel?`, `lineages?[]` (`speed?`, `darkvision?`, `resistance?`, `effects?`, `spellsByLevel?`, `choices?`), `choices?[]` |
| background | `abilities` (3), `feat` (a feat id, SRD or this file), `skills` (2), `tool` (SRD tool or this file's `tools`) |
| feat | `category` (`origin`, `general`, `fighting-style`), `minLevel?`, `requires?`, `repeatable?`, `effects?`, `abilityIncrease?` `{total 1..2, from[]}` (category `general` only), `choices?` |
| class | `hitDie` (6, 8, 10, 12), `saves` (2), `primary` (1 or 2), `armorTraining`, `weaponProficiencies`, `tools`, `skills {count, from}`, `suggested` (the campaign array, each once), `features[]` (each with `level` 1..20), `choices?[]` (each with `level`), `resources?[] {name, byLevel[5]}`, `spellcasting? {ability, caster: "full"\|"half"\|"pact", cantrips[5], prepared[5]}` |
| subclass | `class` (SRD or this file), `features[]`, `spells?` `{"<class level>": [spell ids]}`, `choices?[]` |
| spell | `level` 0..9, `school` (the eight SRD schools), `classes[]`, `concentration?`, `ritual?`, `castingTime?`, `range?`, `duration?` (each at most 40), `components?` (matches `^(V\|S\|M)(, (V\|S\|M))*$`) |
| weapon | `category`, `melee`, `damage` (`^\d{1,2}d\d{1,2}$`), `damageType`, `properties[]`, `mastery`, `weight?`, `cost?` |
| armor | `category`, `base`, `dex`, `maxDex` (number or null), `strength?`, `stealthDisadvantage?` |

`choices[]`: `{id, label, count 1..10, kind}` where kind is one of the `ChoiceFrom` kinds in `src/creator/types.ts` except `skill-or-tool`, `spellbook` and `class-spell`; `options` carries `options[] {id, name, page, effects?, grants?, repeatable?}`. `effects` allows only the `Effects` keys, integers -10..120. Every class in this file needs at least one subclass in this file. Every reference (feat, class, spell, tool) must resolve in SRD plus this file.

**Compile rules.** `text` of every compiled option, feature, feat and spell is exactly `See <source title>, page <N>.`; features also get `locator: "page <N>"`. Sources compile to `{id, title, licence: "Private", url: ""}`. `public` is `false`. Absent spell facts compile to `see source`. `caster` copies the slot table of the SRD wizard (`full`), paladin (`half`) or the pact table of the warlock from the SRD set, never from literals. After building the set, call `mergeSets([SRD_SET, set])`, then for each new species, background and class at levels 1 to 5 run the engine (`choicesFor`, then `derive`) and report a throw as an error. Warn when a name equals an SRD name of the same kind.

- [ ] **Step 1:** failing tests for `parseJsonc`: comments inside strings are kept; trailing commas parse; a duplicate key reports its line; `lines.get("spells[1].level")` is the right line; `__proto__` is refused.
- [ ] **Step 2:** implement `parseJsonc` (own recursive parser), run, commit.
- [ ] **Step 3:** write `ember.jsonc`: one invented species with a lineage and an options choice, a background, a general feat with `abilityIncrease`, an origin feat, one full-caster class with a subclass and resource, one subclass for the SRD wizard, two spells (one on the new class list and on `wizard`), one weapon, one armor, one tool, one language.
- [ ] **Step 4:** failing tests: the fixture compiles and `mergeSets([SRD_SET, set])` succeeds; every compiled feature text is the page line; a derived sheet for the new class at level 5 has slots `[4, 3, 2]`; one table-driven test per error class (missing page, unknown key, wrong prefix, bad reference, name with `<`, number out of range, duplicate id, class without subclass, file over the byte limit, compiled set over `compiledBytes`), each asserting path and line and that the message never holds more than 40 characters of the offending value.
- [ ] **Step 5:** implement `compileCatalog`, run, commit.
- [ ] **Step 6:** failing tests: with the fixture's half-feat picked at level 4, `asiOptions` allows +1 only on the listed abilities and `missing` asks for it; SRD `grappler` and `ability-score-improvement` behave as before. Implement, run, commit.
- [ ] **Step 7:** write `docs/private-catalog.example.jsonc`, heavily commented, every entry kind once, invented names; test that it compiles with no errors. Commit.

### Task 2: Gate, store, token script

**Files:**
- Create: `src/private-catalog/store.ts`, `src/private-catalog/gate.ts`, `functions/the-dungeon-games/creator/api/catalog.ts`, `scripts/catalog-token.ts`, `test/private-catalog-gate.test.ts`, `test/private-catalog-store.test.ts`, `test/private-catalog-token.test.ts`
- Modify: `package.json` (`catalog:token`, same shape as `intake:keys`)

**Interfaces (produces):**

```ts
export interface CatalogStore {
  findToken(hash: string, now: number): Promise<{ expiresAt: number | null } | null>; // null when unknown, revoked or expired
  loadSets(): Promise<string[]>;            // one JSON document per set, ordered by id; throws when a chunk is missing
  failureCount(now: number): Promise<number>;
  noteFailure(now: number): Promise<void>;
}
export function d1CatalogStore(db: D1Database): CatalogStore;
export function memoryCatalogStore(seed?): CatalogStore & /* test helpers */;
export function handleCatalog(request: Request, store: CatalogStore | null, now: number): Promise<Response>;
export function makeCatalogToken(label: string, expires: string | undefined, site: string): Promise<{ link: string; sql: string }>;
```

**Behaviour (exact).**
- Method POST only (405 otherwise). `Origin` must equal the request URL's origin (403). Content type `application/json` (415). Body at most 200 bytes; `{}` or `{"forget": true}`.
- Credential: `Authorization: Bearer <t>` if present, else the `bts_catalog` cookie. Only `^[A-Za-z0-9_-]{43}$` is hashed and looked up (`hashToken` from `src/intake-auth.ts`).
- Success: 200, body `{"sets":[<doc>,<doc>]}` concatenated without parsing, `Set-Cookie: bts_catalog=<t>; HttpOnly; Secure; SameSite=Strict; Path=/the-dungeon-games/creator/api; Max-Age=<min(COOKIE_MAX_AGE, expiresAt - now)>`.
- Failure: if `failureCount > 30` reply 429 and write nothing; else `noteFailure` and reply 401 `{"error":"link"}`. The 401 clears the cookie only when the credential came from the cookie. Missing, unknown, revoked and expired are indistinguishable.
- `forget`: 200 `{}` and a cookie with `Max-Age=0`.
- `store === null`: 503. Any throw: 500 `{"error":"unavailable"}`, nothing logged.
- Every reply: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, no `Access-Control-*`.
- `now` is in seconds; the failure window is the one intake sync uses.
- `loadSets` is a single joined query; it throws when a set's chunk count differs from `catalog_sets.chunks`.
- Token script: `--label <^[A-Za-z0-9 ._-]{1,40}$> [--expires YYYY-MM-DD] [--site https://dnd.doyled-it.com]` prints the link `<site>/the-dungeon-games/creator/#invite=<token>` once and `npx wrangler d1 execute dnd-intake --remote --command "INSERT INTO catalog_tokens ..."` (hash only). Expiry is the end of that day, UTC. `--revoke --label <l>` and `--list` print their commands; `--list` never selects the hash.

- [ ] **Step 1:** failing gate tests, one per bullet above (including: invalid bearer beside a valid cookie leaves the cookie; a valid token passes with 100 failures recorded; `console.*` spies stay uncalled on the 500 path).
- [ ] **Step 2:** implement `gate.ts` and the memory store, run, commit.
- [ ] **Step 3:** failing store tests on a miniflare D1 with both migrations (see `test/intake-e2e.test.ts` for the setup): revoked and expired tokens are null; two sets in chunks come back whole; a deleted chunk throws; chunks of an unpointed generation are ignored. Implement `d1CatalogStore` and the function wrapper, run, commit.
- [ ] **Step 4:** failing token script tests (link shape, only the hash in the SQL, bad label refused, revoke and list commands), implement, run, commit.

### Task 3: Import command

**Files:**
- Create: `src/private-catalog/sql.ts`, `scripts/catalog-import.ts`, `test/private-catalog-import.test.ts`
- Modify: `package.json` (`catalog:import`)

**Interfaces:** consumes `compileCatalog` (Task 1), `CHUNK_BYTES`. Produces `buildImportSql(set: OptionSet, generation: string): string`, `buildRemoveSql(setId: string): string`, `insideGitTree(path: string): boolean`, `runImport(argv: string[], io): Promise<number>` with `io` for output so tests capture it.

- SQL order: insert chunks for the new generation; `INSERT OR REPLACE INTO catalog_sets`; delete other generations. No `BEGIN`/`COMMIT`. Every statement under 100,000 bytes. A chunk never splits a surrogate pair.
- CLI: `<file.jsonc> [--out <file.sql>]` or `--remove <set id>`. Refuses input or output inside a git work tree (a `.git` file or folder in any ancestor, after `realpath`). Prints errors as `line N, path: message`, exit 1, writes nothing. On success prints the dry run (set id, name, version, counts and names per kind, warnings, SQL size), writes the SQL with mode 0600, and prints `npx wrangler d1 execute dnd-intake --remote --file=<absolute path, shell-quoted>` and a note that the database is briefly unavailable while it loads. The script never runs wrangler.

- [ ] **Step 1:** failing tests: statement sizes; round trip of a set with `'`, `;`, `--`, emoji-free non-ASCII names through a miniflare D1 and `d1CatalogStore`-style join equals `JSON.stringify(set)`; second import with fewer chunks leaves no old rows; running all statements except the pointer leaves the old version served.
- [ ] **Step 2:** implement `sql.ts`, run, commit.
- [ ] **Step 3:** failing CLI tests in a temporary folder: refusal inside a git tree, error output and no file, dry run text, file mode, printed command quoting a path with a space and an apostrophe.
- [ ] **Step 4:** implement, run, commit.

### Task 4: The page

**Files:**
- Create: `src/private-catalog/access.ts`, `src/creator/entry.ts`, `src/creator/page-catalog.ts`, `test/private-catalog-page.test.ts`
- Modify: `public/the-dungeon-games/creator/index.html`, `creator.css`, `src/creator/client.ts` (smallest possible edits), `scripts/build-site.ts` (creator entry becomes `src/creator/entry.ts`)

**Interfaces (produces):**

```ts
// access.ts (no DOM)
export type AccessState = "public" | "on" | "rejected" | "unavailable";
export interface Access { state: AccessState; sets: OptionSet[]; linkRejected: boolean }
export function loadAccess(token: string | null, storage: Storage | null, fetcher: typeof fetch): Promise<Access>;
export function forgetAccess(storage: Storage | null, fetcher: typeof fetch): Promise<void>;
// page-catalog.ts
export function pageCatalog(): Catalog;              // srdCatalog() until set
export function usePageSets(sets: OptionSet[]): boolean; // mergeSets([SRD_SET, ...sets]); false and SRD only on a throw, logs nothing
```

**Behaviour.**
- First `<script>` in `<head>`, before Turnstile: if the hash matches `^#invite=(.*)$`, keep the rest in `window.__btsInvite` and `history.replaceState` to path plus search.
- `loadAccess`: no token and no marker: no request, `public`. Token: POST with the bearer header. `200`: set marker, `on`. `401` with a token: `linkRejected`, then if the marker exists retry by cookie; without a usable cookie `rejected`. `401` by cookie: remove marker, `rejected`. Other status, network error or bad JSON: `unavailable`, marker kept.
- `entry.ts`: when a request is needed, show `Loading` in the step heading, await it, `usePageSets`, then `await import("./client")` (esbuild keeps one bundle). A public visitor imports at once.
- `client.ts`: `const cat = pageCatalog();`. A `hashchange` to `#invite=` (handled in `entry.ts`) strips the fragment, exchanges the token and reloads.
- `setupTurnstile` must render whether the Turnstile script arrives before or after `client.ts` runs.
- Messages, exact: on: `Extra options are on for this device.` with a button `Turn them off` (calls `forgetAccess`, reloads); link rejected: `That link is not valid. You can still build a character here.`; unavailable: `Your link could not be checked. Reload to try again.` They go in one element in the page that is empty and hidden otherwise, and are announced through the existing `say`, not a second live region.
- Send step: when `sheet.className` is not in `CLASSES` (`src/config.ts`), hide the form and show `The site form cannot take this class. Download your character note and send it to your DM.` next to the existing download button.
- Nothing fetched is written to storage. `assertPublic` in the build stays.

- [ ] **Step 1:** failing `loadAccess` tests, one per branch, with a fake fetch and storage; assert no fetch at all for a public visitor and that storage holds only the marker.
- [ ] **Step 2:** implement, run, commit.
- [ ] **Step 3:** failing tests: a draft saved with a private set's spell only, loaded with `srdCatalog()`, lists the set in `missingSets` and `saveDraft` is not called (storage bytes equal); the built creator bundle's esbuild metafile has no input under `test/` or `docs/` and the output holds no `ember:`; the head script precedes the Turnstile script; the class message condition.
- [ ] **Step 4:** implement the page wiring, run `npm test`, `npm run typecheck`, `npm run build`, commit.

### Task 5: Docs (lead)

- [ ] README: layout lines and a short "Private option sets" section.
- [ ] `docs/private-catalog.md`: owner steps (migrate, deploy, token, write, import, run, revoke, remove) with exact commands.
- [ ] Cross-repo audit: plugin repo needs no code; record N/A for config and the plugin.
