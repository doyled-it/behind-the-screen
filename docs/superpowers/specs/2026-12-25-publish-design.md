<!-- diataxis: explanation -->
# Spoiler-controlled publishing: design

Issue: doyled-it/behind-the-screen#16. Status: design written by the lead while the owner is away. Every decision marked **Level 1 default, owner to confirm** is a default the lead chose and built on. The owner decides gate D (design) and gate U (approval) on return.

## Goal

A DM runs one command in Obsidian. The plugin exports the player-visible notes of the active campaign to a versioned JSON bundle. A static site build turns bundles into public campaign pages. Nothing is public unless the campaign opted in and the note opted in. A leak publishes the owner's secrets to the internet, so every step fails closed: when the code cannot tell, the text is removed.

## Threat model

Private content must never reach the bundle or the built site. The paths a secret can take:

1. A note that is not player-visible is exported.
2. A `bts-gm` block, a comment, a code block or a disallowed frontmatter key survives inside a visible note.
3. A link or embed names a private note (its title or path).
4. An attachment belonging to a private note is copied.
5. A campaign the DM never meant to publish is exported (second campaign, no opt-in).
6. The bundle carries HTML or script that runs on the public site.
7. A local report or timestamp written next to the bundle carries private titles.

## Decisions

All of these are **Level 1 default, owner to confirm** unless marked "from the standard".

| # | Decision | Default |
|---|---|---|
| 1 | Campaign opt-in | The campaign note sets `bts-publish: true` (the YAML boolean, nothing else). Any other value, or no key, exports nothing. This adds one optional key to `schemas/campaign.schema.json`, which the standard's additive rule allows (`bts-standard` stays `1`). The key is never written into the bundle. |
| 2 | Note visibility | From the standard: a note is exported only when `bts-visibility` is exactly the string `players`. No inheritance. |
| 3 | Which notes belong | A note belongs to the campaign when `resolveCampaign` returns it via `bts-campaign` or via its folder. The "only campaign in the vault" fallback does not count, so a stray note with no tie is never published. A note without a known `bts-type`, with unparseable frontmatter, or whose campaign cannot be resolved is not exported. |
| 4 | Session zero | A `session-zero` note is never exported, even with `players`. It holds lines and veils. |
| 5 | Block hiding | From the standard: `bts-gm` callouts are removed at any depth. Extension: any callout whose type starts with `bts-` is removed, so a future private callout type is safe by default. A removed callout runs to the first blank line that is not inside it (see "Body sanitiser"). |
| 6 | Other removals | Obsidian comments `%% %%`, HTML comments `<!-- -->`, every fenced code block (any language, so `dataview`, `dataviewjs`, `statblock`, `encounter`, `tracker` and Templater blocks all go), inline Dataview (`` `= ` `` and `` `$= ` ``) and Templater `<% %>` tags. Unterminated comments and fences remove everything to the end of the note. A note whose `%%` markers are not in clean closed pairs is left out whole (see the sanitiser section). |
| 7 | Frontmatter | A per-type allowlist of scalar keys (see below). Links, `aliases`, `tags`, HP and AC and every unlisted key are dropped. Values must be strings (at most 200 characters) or finite numbers. |
| 8 | Links to private notes | **Dropped entirely** (text and target), not rendered as plain text. A link with no alias would otherwise print the private title. A link counts as public only when it resolves unambiguously to a note in this export. Section links to the same note (`[[#Heading]]`) are dropped too, because the heading may sit in a removed block. |
| 9 | Embeds | Nothing is transcluded. An embed of an exported note becomes a plain internal link. Every other embed (private note, image, PDF, audio, heading or block embed) is dropped. |
| 10 | Attachments | None in v1. Image and file embeds are dropped. Including an attachment later needs proof it belongs only to exported notes. |
| 11 | Markdown links | `http` and `https` links are kept. Links to a vault path resolve like wikilinks. Every other scheme (`obsidian:`, `file:`, `javascript:`, `data:`, relative paths that do not resolve) is dropped with its text. Bare `obsidian://` URLs are removed. |
| 12 | Delivery | The command shows the report in a confirmation modal. On Export the bundle is saved as a browser download, `<bts-id>.bundle.json`, so nothing is written into the vault. The report is shown, never written to a file. |
| 13 | Bundle contents | No vault paths, no timestamps, no plugin version. Note ids are slugs made from the titles of exported notes. Output is deterministic (same vault, same bytes). |
| 14 | Site routes | Pages live under `/campaigns/<bts-id>/` so they cannot collide with the existing hand-written campaign folders. Pages carry `noindex`. |
| 15 | Site input | `bundles/*.json` in the site repo. The site build fails on any invalid bundle, and on any bundle that still contains a removed construct (`%%`, `<!--`, `[!bts-`, a code fence, `[[`, `obsidian://`). |
| 16 | Dependencies | None added in either repo. The site gets a small safe Markdown renderer that escapes everything. |

## Bundle format, version 1

One JSON file per campaign. Schema: `schemas/publish-bundle.schema.json` (a new file; no note schema changes except the one key in decision 1).

```json
{
  "format": "bts-publish-bundle",
  "version": 1,
  "campaign": { "id": "lantern-coast", "name": "The Lantern Coast", "system": "dnd5e-2024", "status": "active" },
  "home": "the-lantern-coast",
  "notes": [
    {
      "slug": "session-1",
      "type": "session",
      "title": "Session 1",
      "frontmatter": { "bts-session": 1, "bts-played": "2026-05-02" },
      "markdown": "## Recap\n\nThe caravan reached the ford. See [Maro Pell](bts-note:maro-pell)."
    }
  ]
}
```

- `campaign.id` is the campaign note's `bts-id` (must match `^[a-z0-9]+(-[a-z0-9]+)*$`). `name` is the campaign note's file name. `system` and `status` are optional advisory strings. Opting in publishes the campaign's identity; the campaign note's body is published only if the note itself is `players`.
- `home` is the slug of the campaign note when it was exported, otherwise `null`.
- `notes` is sorted by type order (campaign, session, pc, npc, location, faction, thread, loot, event, encounter, creature, table), then `bts-session`, then title. Slugs are unique, lowercase, kebab-case, and `-2`, `-3` break ties.
- `markdown` uses a small subset: ATX headings, paragraphs, lists, blockquotes and non-`bts` callouts as plain blockquotes, `**bold**`, `*italic*`, inline code, rules, and links. A link is `[text](https://...)` or `[text](bts-note:<slug>)`. Anything else is plain text on the site.
- Frontmatter allowlist per type: campaign (none; `system` and `status` live under `campaign`), session (`bts-session`, `bts-status`, `bts-played`, `fc-date`, `fc-end`, `fc-calendar`), pc (`bts-class`, `bts-ancestry`, `bts-role`, `bts-status`, `level`), npc (`bts-role`), location (`bts-kind`), faction (none), thread (`bts-kind`, `bts-status`), loot (`bts-rarity`), event (`fc-date`, `fc-end`, `fc-calendar`, `fc-display-name`), encounter (none), creature (none), table (none). `bts-player`, `bts-lines`, `bts-veils` and `bts-steps-done` appear nowhere.

## Body sanitiser (plugin, `src/core/publish/`)

Pure functions over strings. Order matters and is fixed:

1. Normalise line endings and strip a leading BOM.
2. **Callouts.** A line opens a hidden callout when, after optional indentation and list markers, it has one or more `>` markers followed by `[!bts-...]` (case-insensitive, with optional `-`, `+` or `|metadata`). Let `d` be its `>` count. The following lines are removed while each is either (a) at quote depth `>= d` (empty or not), or (b) at depth `< d` and non-empty while the previous removed line was non-empty (a CommonMark lazy continuation). The block ends at a wholly blank line, or at an empty line at depth `< d`. This drops nested callouts and lazy lines, and it over-removes rather than under-removes.
3. **Comments.** Remove `%%` to the next `%%`, anywhere in the text, including inside code spans and across lines. An unmatched `%%` removes the rest of the note. This applies only to a note that passed the clean-marker check below; the sanitiser still runs its full defence on every note it keeps. Then remove `<!--` to `-->` the same way.
4. **Fences.** Remove from an opening fence line (three or more backticks or tildes, up to three spaces of indent) to the closing fence, or to the end of the note when none closes it.
5. **Inline dynamic content.** Remove `` `= ... ` ``, `` `$= ... ` `` and `<% ... %>` (an unterminated `<%` removes the rest of the line).
6. **Links and embeds** (see decisions 8 to 11) run after the removals, over the whole text without any code-span awareness, so a title inside inline code is still removed.
7. Clean up: drop link reference definitions, trailing block ids (`^s-1a2b3c`), headings left empty, runs of three or more blank lines.
0. **Clean-marker check (runs first, on the raw body).** `commentMarkersClean` in `strip.ts` reuses the comment reader's readings. A body is clean when it has no `%%`, or when under every reading the same set of `%%` are the delimiters, they pair into complete closed pairs, and none is shielded. Shielded means inside fenced, indented or inline code, math, an HTML comment, a Templater tag, a callout opener line, after a backslash, or part of a run of three or more `%`. Anything else is unclean: the note is excluded whole with reason `unclean-comment-markers` and the report says "has %% markers that some readers would treat as literal (in code, math, an indented list, or unpaired); close, move or remove them". It applies to every candidate, the campaign note included (then `home` is null). Links to the left-out note are dropped like links to any private note. A single `%%` typed in a code block therefore leaves the note out; the DM fixes it by closing or removing the marker.

   Two stricter rules apply to any body that contains `%%` (round 5). It is unclean when a backslash directly precedes a backtick, `<`, `$` or `%`, because whether that escapes is ambiguous (the DM removes the backslash or the comment). It is also unclean when an inline code span of any reading crosses a line that opens a fence, because a fence opener interrupts a paragraph and the span may not exist. The sanitiser fails closed on the same two contexts: it removes from the first `%%` to the end of the note.

   Ordinary notes this excludes, deliberately (the check is strict, and easy to relax later by narrowing the `loose` indent reading or the `para` math reading): a `%%` comment on a tab or four-space indented line (a nested list; fix: use two-space indents or move the comment to an unindented line); two dollar amounts in one paragraph around a comment, such as `$5 %% gm %% $10` (fix: move the comment out of the paragraph or write the amounts without `$`); and an empty `%%%%` comment (fix: remove it or put text between the markers).
8. **Self-check.** The result must contain none of `%%`, `<!--`, `[!bts-`, `[[`, `![`, a code fence line or `obsidian://`. A note that fails is excluded and listed in the report as `failed-self-check`; it is never written.

**Residual risk.** The `%%` reader enumerates readings of how Obsidian pairs `%%` and removes the union of what every reading hides. The switches so far are fenced code, inline code, indented code (strict and loose), math (`$...$` and `$$...$$`, three pairing rules), HTML comments, Templater tags, callout opener lines, backslash escapes and odd runs of `%`. Notes with unpaired or ambiguous `%%` are now left out (step 0), so an unlisted literal-`%%` context can leak only if the note also looks clean under every enumerated reading: all its `%%` close in pairs, none is shielded in any listed way, and yet Obsidian treats one of them as literal for a reason not on the list. The math switch has three pairing rules: plain, `$$` closing anywhere, and pandoc style (an opening `$` needs a non-space after it, a closing `$` needs a non-space before it and no digit after it). The list is not proof that no other context exists. Comment pairing that Obsidian might limit to one line or one paragraph is not modeled: a note such as `%%` / `x` / `%% SECRET %%` / `y` / `%%` pairs across lines here and would read differently under such a reader. Obsidian documents multi-line comments, so this is judged unlikely. The mitigation for what remains is that the DM reads the report and the bundle preview before saving. The sanitiser also never throws: a failure on one note leaves that note out as `failed-self-check` and does not stop the export.

Link resolution follows Obsidian: a path-form target matches by full path (case-insensitive, `.md` optional); a bare name matches by file name. If several notes in the vault share the name, the one in the source note's own campaign folder wins, and a tie drops the link. Aliases in `aliases` frontmatter are not used for resolution.

## Report and confirmation

`buildExport` returns `{ bundle, report }`. The report lists each exported note with counts (callouts, comments, code blocks, dynamic snippets, links and embeds dropped, frontmatter keys dropped), each note in the campaign that was left out and why (`private`, `session-zero`, `unknown-type`, `frontmatter-error`, `not-tied-to-campaign`, `failed-self-check`), and any campaign-level refusal (`not-opted-in`, `duplicate-id`, `missing-id`, `no-active-campaign`). The report names private notes by path for the DM and never echoes removed text. The modal shows the report and two buttons, Export and Cancel. Cancel writes nothing.

## Site side

- `bundles/*.json` are read at build time. `src/publish/` holds a strict validator (version, ids, shapes, key allowlist, limits), the safe Markdown renderer and the page templates.
- Escaping: every string from a bundle is HTML-escaped on output, including titles, frontmatter values, link text and attribute values. Only `http(s):` and `bts-note:` link targets are emitted. Links to an unknown slug render as text. The renderer never emits raw HTML from Markdown.
- Pages: `/campaigns/` (index of bundles), `/campaigns/<id>/` (home, grouped list of notes) and `/campaigns/<id>/<slug>/`. With no bundles, no `campaigns/` output is written and the existing pages are unchanged.
- No server code, no new Cloudflare resources, no database. `dist/` is the only output.
- The site re-checks the tripwire list (decision 15) and fails the build on a hit.

## Cross-repo surface

| Slice | behind-the-screen | site repo |
|---|---|---|
| Contract | `schemas/publish-bundle.schema.json`, bundle types, golden fixture | Strict validator, a copy of the golden fixture |
| Producer | `src/core/publish/` (sanitiser, links, export, report) | N/A |
| Command and UI | `export-publish-bundle` command, confirmation modal | N/A |
| Consumer | N/A | `src/publish/`, `scripts/build-campaigns.ts`, build step |
| Styles | N/A | `public/campaigns/campaigns.css` using `/theme.css` tokens |
| Tests | Adversarial vault fixture, leak assertions | Fixture and injection bundles, `SECRET-` scan of `dist/` |
| Docs | `docs/vault-standard.md` (`bts-publish`), AGENTS.md | README and AGENTS.md section, `bundles/README.md` |
| Config and deploy | N/A | N/A. The owner deploys by hand. This work does not deploy. |
| Deferred | Attachments, creature statblocks, tables, nicer rendering | Hub links (issue #17) |

## Test plan

Fixtures use invented content only. Every private string starts with `SECRET-`. The adversarial vault (`fixtures/vaults/publish/`) has: an opted-in campaign and a second campaign without opt-in; players and private notes in one folder; `bts-gm` callouts, nested and lazy; an `[!bts-secret]` callout; comments in one line and across lines; HTML comments; Dataview, Templater and statblock code blocks; unterminated fences and comments; links and embeds to private notes, with and without aliases; an ambiguous same-name note across campaigns; images; `obsidian://` links; odd frontmatter (`Players`, `[players]`, `"players"` with trailing space, duplicate keys, a BOM, CRLF, a quoted `bts-visibility`). Assertions: no `SECRET-` anywhere in the bundle text, the exact bundle matches a golden file, a vault with no opt-in exports nothing, and the export is deterministic. Unit tests cover each sanitiser step on its own. On the site, a bundle with `<script>`, attribute-breaking titles and `javascript:` links must come out escaped, bundles with tripwire constructs must fail the build, and the built `dist/` is scanned for `SECRET-`.

## Challenges (self-review by the proposer)

Review: Self-review by the proposer. The owner is away and the lead has a tight memory budget, so no fresh agent was launched; the gate R reviewer is the independent check.

Restated: the design stops leaks by combining opt-in, a fixed-order sanitiser that removes more rather than less, a tiny output format, and a second tripwire on the site.

1. *Over-removal hurts readability.* Dropping links instead of printing plain text loses sentence parts. Accepted: the cost is a missing phrase, the benefit is no leaked title. The report shows counts so the DM can fix the note.
2. *The sanitiser could disagree with Obsidian about where a block ends.* The lazy-continuation rule removes through the next blank line. This can over-remove a paragraph that follows a callout without a blank line. Accepted, and the standard's note advice (all GM text in one callout at the top level) avoids it.
3. *A bundle format change breaks old sites.* `version` is checked first and the site fails the build on an unknown version, so a new bundle never renders half-understood.
4. *The site repo is private but bundles are public pages.* Committing bundles to a private repo is fine. The risk is the DM exporting the wrong campaign; the confirmation modal names the campaign and the counts first.
5. *Dropped Dataview-driven pages.* Sessions that rely on a Dataview block show nothing there. Accepted for v1.

Concessions: the allowlist is small, which is a product cost (no HP, no AC, no statblocks in v1). Revised recommendation: keep the design, confirm decisions 1, 4 and 8 with the owner first.

## Screen gate (S)

Run on 2026-12-25 by the lead. The site was built from the golden bundle (`fixtures/publish/lantern-coast.bundle.json`, copied into a scratch `bundles/` folder that was removed afterwards), served from `dist/` with `python3 -m http.server` on 127.0.0.1 under `env -i HOME=<scratch>`, and viewed in Orca's browser. Nothing was deployed and Cloudflare was not touched. The site has no dark theme, so only the light theme was checked.

| Check | Result |
|---|---|
| Campaigns index at 375 px (`publish-screens/phone-index.png`) | Pass. One card, readable, no horizontal scroll (scroll width 375). |
| Campaign home at 1200 px (`publish-screens/desktop-home.png`) | Pass. Breadcrumb, one h1, notes grouped by type, sessions in order with dates. |
| Note page at 1200 px (`publish-screens/desktop-note.png`) | Pass. Metadata card, headings, internal and external links, a quoted callout. Dropped links leave plain gaps only. |
| Note page at 375 px (`publish-screens/phone-note.png`) | Pass. Metadata card stacks, text wraps, no horizontal scroll. |
| Scroll width equals client width on index, home, a session and an event at 375 px | Pass. |
| Private markers | No `SECRET` string in any of the 20 built pages (also asserted by `test/publish-golden.test.ts`). |

Defect found and fixed during the check: a note body that opens with its own title as a level 1 heading repeated the title under the page h1. The site now drops that first heading when it equals the title.

Left for the owner: a look at the visual design (type scale, colour, the empty gaps where a link was dropped). A later issue (site hub) integrates these pages into the hub navigation.

## Review gate (R)

Four rounds on prepared diffs of both repos, each told to hunt for private content in the bundle and for HTML injection on the site. Probe files were temporary and deleted. Findings and fixes:

| Round | Reviewer | Result |
|---|---|---|
| 1 | Opus 4.8, high | One Critical leak: a `%%` inside a code fence or span flipped comment pairing, so a trailing GM comment showed. Two Minors (campaign name and title length and control characters; site control characters). Site XSS, href schemes, prototype keys, path traversal, link and embed resolution, gating and opt-in all held. All fixed. |
| 2 | Sonnet 5.5, high | Round 1 fixes confirmed. Independent oracle fuzz found residual readings where an HTML comment, a Templater tag, a callout line or an earlier code span shields a `%%`, and a site and plugin disagreement over ZWJ emoji. Fixed by reading `%%` under every combination of those switches and removing the union. |
| 3 | Opus 4.8, high | Own oracle with different conventions, 200,000 random notes plus exhaustive walks. No live leak. Two more shield contexts (indented code, math), a `RangeError` on a 600 KB note, a 4.6 s worst case. All fixed; `render` also guards each note so one throw leaves out that note, never the export. |
| 4 | Sonnet 5.5, high | Round 3 fixes confirmed, differential fuzz new against old (about 3 million notes) found no regression. One residual: an escaped `$` still closed a math span. Fixed. |

Outcome: no open finding. The residual risk paragraph in the sanitiser section stands (an unlisted Obsidian context that treats `%%` as literal could still flip pairing). The committed oracle test (`tests/publish/comment-oracle.test.ts`) shares conventions with the sanitiser, so it is a regression net, not proof. Round 5 found two further holes (a fence line interrupting an inline span, and an escaped backtick), fixed by the two stricter rules in step 0, and one over-exclusion that is kept on purpose with a clearer report message. Level 1 then decided to refuse any note whose `%%` are not in clean closed pairs; it is done (issue 16). gitleaks found nothing in either repo.

## Cross-repo audit

Producer to consumer path traced from `buildExport` through the golden bundle into `buildCampaigns` and the built `dist/`.

| Slice | Plugin | Site |
|---|---|---|
| Contract | Present: schema, types, golden | Present: validator, byte copy of the golden |
| Producer / consumer | Present: command to download | Present: `bundles/*.json` to `dist/campaigns/` |
| Tests | 420 tests including the adversarial vault and oracle | 150 tests including the golden build and a `SECRET` scan of `dist/` |
| Docs | README, vault standard, AGENTS.md | README, `bundles/README.md` |
| Config and deploy | N/A | N/A, owner deploys by hand |
| Deferred, tracked | Attachments, statblocks | Hub links (#17), dark theme (the site has none) |

The public repo diff has no private path, site name or em dash.

## Gates

D: owner. R: Opus 4.8 at high effort on both diffs, then a Sonnet scoped re-review. S: screen check on the built fixture site. M: merged and released, owner. U: owner approval.
