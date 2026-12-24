# Prior art survey: evidence file

Companion to [2026-12-24-prior-art.md](2026-12-24-prior-art.md). All reads and queries were done on 2026-12-24. Nothing was installed, built or run from any clone. No forge writes were made. Obsidian was not launched.

## 1. How the work was split

| Part | Who | Model and effort |
|---|---|---|
| 1 Competing campaign managers | Level 3 worker `prior-art-part1` | claude-sonnet-5-5, medium |
| 2 Interop formats | Level 3 worker `prior-art-part2` | claude-sonnet-5-5, medium |
| 3 Build or integrate | Level 2 lead (this session) | claude-sonnet-5-5, high |
| 4 Owner's vault plugins | Level 2 lead | claude-sonnet-5-5, high |
| Report and edit pass | Level 2 lead | claude-sonnet-5-5, high |
| Fact-check | Level 3 worker `prior-art-factcheck` | claude-sonnet-5-5, medium (result in section 7) |
| Scratch test of current IT and FS (report 5.7) | Level 3 worker `prior-art-scratch-test` | claude-sonnet-5-5, medium (method in section 8) |

The lead read both workers' notes in full, corrected the gaps it found (Strong Start was missing from part 1; Initiative Tracker's December 2026 calculator work was found during part 2), and re-ran counts it quoted (open pull requests, release counts) before writing.

## 2. Repositories and commits read

Shallow clones (`git clone --depth 1`), each in its own empty scratch directory.

| Repo | Commit | Commit date | Used for |
|---|---|---|---|
| carlonicora/obsidian-rpg-manager | 22dd735 | 2025-12-16 | 3.1 |
| dmderelyn/dnd-campaign-manager | 62de747 | 2026-09-06 | 3.2 |
| wesswart77/obsidian-ttrpg | 4c83705 | 2026-05-24 | 3.3 |
| jareika/zoom-map | 241bb1d | 2026-12-16 | 3.4 |
| jareika/ttrpg-tools-time | 3ed2bbf | 2026-12-14 | 3.4 |
| jareika/TTRPG-Tools-Publish | e3591ba | 2026-12-06 | 3.4 |
| jareika/obsidian-ttrpg-soundboard | f7e1713 | 2026-11-18 | 3.4 |
| jareika/ttrpg-tools-controls | c1ab3ba | 2026-09-11 | 3.4 |
| jareika/ttrpg-tools-screen | 916a0b3 | 2026-08-15 | 3.4 |
| jareika/Simple-Timeline | d7de845 | 2026-08-15 | 3.4 |
| Obsidian-TTRPG-Community/fantasy-statblocks | f248f4a | 2026-01-21 | 4.1, 5.1 |
| Obsidian-TTRPG-Community/initiative-tracker | e3b7e08 | 2026-12-14 | 4.2, 5.2 |
| javalent/calendarium | 388d66d | 2025-09-26 | 4.3 |
| blacksmithgu/obsidian-dataview | 5ad0994 | 2025-04-08 | 4.4 |
| javalent/Javalents-Plugins (docs repo) | bb3a2c1 | 2024-05-03 | 4.1 (docs lag source) |
| wickedcreativesystems/encounter-builder | 201d422 | not recorded | 5.4, 6.2 |
| wickedcreativesystems/quick-initiative | 0210080 | not recorded | 5.4, 6.2 |
| leethobbit/obsidian-strong-start-plugin | 20c0b49 | 2026-07-20 | 3.5, 6.2 |
| obsidian-ttrpg-community/player-facing-notes | 2637177 | not recorded | 6.2 |
| majsnic/OneDnD-Character-sheet | 639ef5c | not recorded | 5.1, 6.2 |
| guykahalani/the-dm-compendium | 4e1b67b | not recorded | 5.1, 6.2 |
| obsidianmd/obsidian-releases `community-plugins.json` (3,832,629 bytes, 12,134 entries) | raw, master | fetched 2026-12-24 | 3.6, 6.2 |

Znorgaard/azer and bmcclung055/obsidian-dragon-glass were read as README only through `gh api repos/<r>/readme`.

The private vault was read as the brief allows: `manifest.json` of each of 19 plugins under `.obsidian/plugins`, and `data.json` of `obsidian-5e-statblocks` for field names. Initiative Tracker has no `data.json` there. No notes, values, names or code from the vault were copied. The vault path is deliberately not stated in the report.

## 3. `gh` queries (all 2026-12-24)

**Plugin metadata.**
- `gh repo view <repo> --json stargazerCount,isArchived,licenseInfo,pushedAt,issues,latestRelease` for each repo in section 2 and for the competitors in report 3.6.
- `gh api repos/<repo> --jq .open_issues_count` for RPG Manager (37 including pull requests; 34 issues by `gh repo view`), Campaign Codex (3), Fantasy Statblocks (72 including pull requests) and Initiative Tracker (24 including pull requests).
- `gh release list -R <repo> -L 100` for RPG Manager, Campaign Codex, TTRPG Campaign Manager, Fantasy Statblocks and Initiative Tracker. Counts after the owner's versions (the vault is about 31 months behind, 2024-05 to 2026-12): `gh release list -R Obsidian-TTRPG-Community/initiative-tracker -L 100` gave 15 releases after v13.0.10; the Fantasy Statblocks list gave 22 after v4.3.5 (4.4.0, 4.4.1, 4.4.2, 4.5.0, 4.6.0, nine 4.7.x, 4.8.0, 4.8.1, 4.9.0, 4.9.1, four 4.10.x).
- `gh release view <tag> -R Obsidian-TTRPG-Community/initiative-tracker` for 13.0.19, 13.0.20, 13.0.21, 13.1.0, 13.1.1, 13.2.0, 13.2.1.
- `gh api repos/<repo>/commits?per_page=30` for Fantasy Statblocks (last maintainer commit 2025-09-27, last non-bot commits 2026-01-21) and Initiative Tracker (author counts, Dec 2026).
- `gh pr list -R Obsidian-TTRPG-Community/fantasy-statblocks --state open -L 100 --json number,author,createdAt,reviewDecision,comments`: 15 open pull requests, none with comments or a review decision.

**Issues.**
- `gh issue list -R Obsidian-TTRPG-Community/fantasy-statblocks --state open|closed -L 100` and the same for initiative-tracker.
- `gh issue view <n> --json title,state,body,comments` for FS #328, #385, #388, #413, #466, #469, #480, #493, #502, #508, #509, #511, #518, #525, #535, #536, #539, #553 and IT #215, #224, #240, #275, #276, #280, #289, #305, #306, #313, #321, #324, #325, #326, #337, #339, #348, #354, #358, #359.
- For RPG Manager: `gh issue view` for #323, #324, #329, #339, #340, #344, #354, #364, #365. For Campaign Codex: #14, #15, #16. For ttrpg-tools-screen: #6, #7.

**Others.** `gh search repos "rpg manager obsidian"` (no useful output); `gh repo list jareika -L 40`; `gh repo list Obsidian-TTRPG-Community -L 40`.

## 4. How each headline number was taken

| Number in report | How obtained |
|---|---|
| FS 57 open issues, 511 stars, MIT | `gh repo view` |
| FS 15 open pull requests | `gh pr list --state open` (rerun for the report; earlier note said "about 15", derived) |
| FS latest 4.10.3, 2026-01-21 | `gh release list` |
| IT 18 open issues, 234 stars, GPL-3.0, latest 13.2.1 on 2026-12-14 | `gh repo view`, `gh release list` |
| IT 13.1.0 "brings the Community Edition work into the original Initiative Tracker" | CHANGELOG.md at e3b7e08 (the release page was not found by `gh release view v13.1.0`; the tag form without `v` worked) |
| Owner versions IT 13.0.10 (2024-05-02), FS 4.3.5 (2024-05-05) | vault manifests plus release dates from `gh release list` |
| RPG Manager gap 2023-12-21 to 2025-12-16 | `gh release list -L 100` |

## 5. Unknown, unverified or inferred

Marked UNKNOWN in the report unless noted here.

1. RPG Manager "2.x rewrite" (named in the brief): no description found.
2. Campaign Codex "player-facing site export": claimed in its listing, not found in source at 62de747.
3. Whether Strong Start, Azer, Dragon Glass and the scan list in report 3.6 have real step-by-step flows beyond their README text. Only Strong Start was read in depth.
4. `jareika/ttrpg-tools-dice` was not read. The Jareika docs site (ttrpg-tools-obsidian.org) was not fetched.
5. The official docs site for Fantasy Statblocks and Initiative Tracker (plugins.javalent.com) is a JavaScript shell with no readable content. Source and the 2024 docs repo were used.
6. Initiative Tracker `tracker` code block parameters were not read.
7. Effect of the top-level `xp` parameter of an `encounter` block: validated, no reader found.
8. Whether Initiative Tracker's `dnd5e-55` XP-per-CR table (imported from the 2014 file) matches the 2024 DMG for low CRs: not diffed.
9. Whether Calendarium accepts a JavaScript Date from an unquoted ISO `fc-date`; whether `fc-calendar` accepts arrays (the docs say yes, the source calls `.trim()`).
10. Whether any other plugin uses a `bts-` prefix: not searched exhaustively.
11. Which Initiative Tracker bug fixes landed in which release: closure dates and release notes were used; no fix was tested.
12. Resolved: the owner confirmed on 2026-12-24 (through level 1) that the Wicked Creative Systems plugins are not their own work. Earlier this was UNKNOWN.
13. Whether Fantasy Statblocks can import a layout from a file we ship (the data.json shape is known; the import route was not read).
14. Commit dates for the Wicked Creative, Player Facing Notes, OneDnD and DM Compendium clones were not recorded.
15. All "chunks" cost figures in report 5.5 are the lead's estimates, not measurements.
16. Inference, not fact: that some of the owner's reported wonkiness comes from the 2024 plugin versions in the vault. We could not test it.

## 6. Rule compliance

- No em or en dashes in either file (checked by grep before commit).
- Examples are invented. Settings from the owner's vault appear only as field names and plugin versions.
- Only public `gh` reads. No stars, comments or issues.

## 7. Fact-check result

Worker `prior-art-factcheck` (claude-sonnet-5-5, medium) checked 43 claims against clones at the commits above and public `gh` reads on 2026-12-24. Full table: not committed (scratch file); summary here.

- 39 confirmed (line numbers within 0 to 2 lines). Covered Initiative Tracker difficulty (10), Fantasy Statblocks (6), Calendarium and Dataview (5), issue and release claims in section 5, and competitor numbers in section 3. The summary table agrees with the body.
- 1 wrong: report 5.3 said the vault was "19 months behind"; it is about 31 months (2024-05 to 2026-12). Fixed. The release counts (15 IT, 22 FS) were confirmed.
- 3 partly wrong, all fixed: (a) 13.1.1 and 13.2.0 were dated 2026-12-14; they are 2026-12-09 and 2026-12-12; (b) the XP-per-CR table also holds a 0.25 key, so the "only 0.125 and 0.5" remark was reworded; (c) RPG Manager #365 asks whether the README Discord still exists, not whether the project is alive; the claim now says that and section 3.7 cites the release gap instead.
- Also tightened: "closed on 2026-12-08 or later" became "closed on 2026-12-08".
- Not checked by the fact-checker: Campaign Codex source lines, Jareika repos beyond star count, Wicked Creative and vault claims (the vault is off limits to the checker), the 3.6 scan table, and the wording of the 13.1.0 "six calculators" change note.

## 8. Scratch test of Initiative Tracker 13.2.1 and Fantasy Statblocks 4.10.3 (report section 5.7)

Run 2026-12-24 after the owner asked to test before deciding. Level 3 worker `prior-art-scratch-test`, claude-sonnet-5-5, medium. The raw results table and screenshots stay in the lead's scratchpad and are not committed. Findings in the report are generic: no vault note text, creature, NPC or player names, or setting values.

**Method.**
- The vault was copied with `rsync`, excluding `.git` and `.obsidian/workspace*`, into a scratchpad folder outside the real vault. In the copy only: a 68 MB code index folder was removed, and `community-plugins.json` was set to the two plugins under test (the other 17 off).
- Release assets (`main.js`, `manifest.json`, `styles.css`) came from `gh release download` (tags `13.2.1` and `4.10.3`, without `v`) into empty directories, were checked (manifest versions 13.2.1 and 4.10.3), then copied over the old plugin folders in the copy. Nothing downloaded was built or run.
- Obsidian was launched from the roadmap skill's sandbox block: `env -i HOME=<scratch>` with the HOME check, a stamp, and a final `find` of the real home. The profile was `--user-data-dir=<scratch>/obsidian-profile`, with `obsidian.json` pre-seeded to register the copy. The window title showed Obsidian 1.15.0 (the owner's own instance is 1.15.1).
- Three changes to the block were needed. (1) `--use-mock-keychain --password-store=basic`: without them the scratch home has no login keychain, the app hangs on the loading screen, and macOS shows "A keychain cannot be found to store Obsidian Key" on the owner's screen. That dialog did appear for the owner during the first launches (reported by level 1 and fixed at once). (2) `TMPDIR`, `USER` and `LANG` added to the `env -i` line, with `HOME` unchanged. (3) `--remote-debugging-port` bound to 127.0.0.1 plus flags against background throttling, so the instance could be driven over the DevTools protocol, because synthetic clicks into a background window did not land. `--restore-window` was refused (it would have taken the owner's screen).
- The owner's running instance was never targeted. Every sandboxed instance's command line showed the scratch `--user-data-dir`.
- Limits: no real mouse or keyboard events. State changes went through the plugins' own objects (`saveSettings`, `saveMonster`, `executeCommandById`) or DOM clicks on their buttons.

**Real-home change listing.** The sandbox block's `find "$HOME" -newer <stamp>` ran after each of 13 launches (including the ones that hung). The home directory is busy with other tools, so raw listings were 8k to 15k lines, mostly container volume paths. The only paths mentioning Obsidian were the caches of the owner's own running Obsidian (the GPU, Dawn and Local Storage files under the real Obsidian profile folder, which that instance writes continuously) and git files of a separate vault of the owner's, written by that instance's git plugin. There was no `Saved Application State` or `Library/Logs` entry for Obsidian. Verdict: no file under the real home is attributable to the sandboxed instances; the real-profile cache writes cannot be proven unrelated from modification times alone, but each sandboxed instance ran with the scratch profile. The final launch's `find` was stopped early because it was slow on the container volumes, after its listing was written and after the instance had quit.

**Real vault check.** `find <real vault> -newer <stamp taken before the first launch> -not -path '*/.git/*'` returned 0 lines.

**Cleanup.** The instance was quit with `Browser.close` over its own debugging port. No process with `obsidian-profile` in its command line remained. The scratch vault copy, an empty throwaway vault and all 13 scratch home directories were deleted, and a scan of the temp directory for `obsidian-profile` found nothing.

**Not tested, so UNKNOWN.** Mobile and Obsidian Sync behaviour, the layout editor's text fields (FS#535), hover previews (IT#339), players read from note frontmatter, the SRD bestiary lookup (not enabled in the test copy), the "Roll HP" setting through the UI. Whether an upstream issue exists for Initiative Tracker's `sync` default: we found none.

## 9. Scoped re-review of the section 5.7 edits

A Sonnet worker (claude-sonnet-5-5, medium) got the diff and the raw scratch-test results only. It found 10 items: seven claims that went beyond the raw results (issue attributions written as "not reproduced", the "bridge stop working" clause, the title-scan method for the missing upstream issue, the mobile row that mixed in other issues, "we ship no layouts", the narrower "duplicate" claim), one setting value (SRD list off), and one omission in section 7 (Roll HP through the UI). All were fixed. Two review items were kept as written because they record facts from the lead's own session: the keychain dialog on the owner's screen was reported by level 1, and `--restore-window` was refused by the lead. A stale reference in 5.3 ("test in a scratch copy") was also updated.
