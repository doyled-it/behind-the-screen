<!-- diataxis: explanation -->
# Site hub: design

Status: written by the `site-hub` lead on 2026-12-31 for issue [#17](https://github.com/doyled-it/behind-the-screen/issues/17). The owner was away, so every call below is a "level 1 default, owner to confirm".

## Intent

dnd.doyled-it.com becomes the Behind the Screen showcase: what the plugin does, guides, the vault standard and the owner's campaigns. It serves two readers. The owner's players need their campaign and the character form quickly. A visiting DM needs to understand in one screen what Behind the Screen does.

## Goals

- Players reach their links from the first screen, on a phone too.
- A DM can say what the plugin does after reading the headline and one sentence.
- Guides and the vault standard page are built from the repository docs.
- Release status is stated truthfully and changed in one place.
- Every existing URL keeps working.

## Non-goals

A dark theme, search, analytics, accounts, changes to any existing campaign page or form, a release, and a deploy.

## Anti-goals

- A second, hand-written copy of the guides that drifts from the repo.
- Any claim of a release, a listing, users or numbers that do not exist.
- A new tracker, script or third-party request.
- Any content from a real vault. Screenshots and examples are the invented fixture and template content.

## Constraints

The site repository keeps its current stack: static pages, a TypeScript build step, Cloudflare Pages, deployed by hand. No dependency is added. The hub look is neutral; each campaign keeps its own skin. Fifth-edition wording implies no endorsement by the publisher of the rules, and SRD 5.2.1 attribution appears where SRD material does.

## Approaches

### Getting the docs into the site

| Approach | Trade-off |
| --- | --- |
| Pinned copy with the source commit recorded, refreshed by a sync command (chosen) | The build works offline and gives the same output every time. Someone has to run the sync. |
| Fetch from GitHub during the build | Always current, but the build depends on the network and can publish an unreviewed change. |
| Git submodule | Pins one commit, while the docs sit on several branches until they merge. |

### Building the front page

A hand-written page with a few build-time slots (chosen) keeps the current stack and keeps the copy readable in one file. Generating the whole page from TypeScript would hide the copy in code.

## Design

### Pages

| URL | Content |
| --- | --- |
| `/` | Front page |
| `/guides/` | Guide index |
| `/guides/pre-session/`, `/guides/post-session/`, `/guides/ai-drafting/`, `/guides/encounter-difficulty/` | Guides |
| `/vault-standard/` | The vault standard |

All existing URLs, including the campaign pages, their forms and `/campaigns/`, stay as they are.

### Front page, in order

1. A short bar for players: campaign page, character form, anonymous note.
2. Name, one sentence, release status, "Read the guides" and a link to the source, and one real screenshot.
3. Three panels in the shape of a DM screen: before the session, at the table, after the session. The plugin does nothing at the table, and the middle panel says so.
4. What is in it, each with a link to its guide.
5. What stays in your vault.
6. Campaigns.
7. Footer: license, SRD attribution and a line stating no affiliation with or endorsement by Wizards of the Coast.

### Campaign cards

The existing campaign card stays. Published bundles add to it at build time: a bundle whose campaign id matches an existing card adds a "Shared notes" link to it, and any other bundle gets its own card. With no bundle, nothing about published campaigns appears.

### Guides from the repo docs

The site keeps a manifest with, for each page: the source path, the git ref, the commit it was copied from, a checksum of the copy, the headings left out, and the screenshots to show. A sync command copies the files from a local clone of this repository and updates the commits. A check mode lists the pages whose source has changed. A test fails when a copy was edited by hand.

Every built page names its source file and commit, and names each section it leaves out with a link to the full document. Relative links point to this repository on GitHub at the pinned commit, or to the matching site page.

Sections left out are the ones for plugin authors and for checks only the owner can run. Where leaving one out would hide a limit, the page states the limit. The AI guide says it has been tested only against a stub server and fake programs.

The renderer covers the Markdown these docs use: headings, lists, tables, fenced code, quotes, links and inline styles. It escapes all text, and the build fails on syntax it does not understand.

### Status in one place

One small file in the site repository holds the release state, its label and its sentence. The front page and every guide read it. At release, edit that file and sync the docs from `main`.

### When the sources change

The walkthrough, AI and difficulty docs are on branches that are still in review. The site pins those commits now. After they merge, point the manifest at `origin/main` and sync. A change to one of these docs reaches the site only through a sync.

### Accessibility

One `h1` per page, landmarks, a skip link, visible focus, text contrast of 4.5:1, targets about 44 px on touch, tables that scroll inside their own focusable region, and screenshots with text alternatives and fixed dimensions. The new pages run no JavaScript.

## Decisions (level 1 default, owner to confirm)

| # | Decision | Default | Other choice |
| --- | --- | --- | --- |
| 1 | What leads the front page | Behind the Screen, with the players' bar above it | The campaign first |
| 2 | Guides for work still in review | Publish now, labelled in development | Wait until each branch merges |
| 3 | Developer sections in the docs | Leave out and say so on the page | Publish the files whole |
| 4 | Site name | "Behind the Screen", with "D&D tools by doyled-it" above it | Keep "D&D Tools" |
| 5 | Published campaigns | Listed by name on the front page; their pages stay out of search indexes | Do not list them |
| 6 | Link to this repository | Yes, from the front page and guides | No link |

## Stress test

Review: Self-review by the proposer. Reason: the lead's brief limits helper sessions to the implementation and review workers.

Strongest form: the site shows the real docs at a recorded commit, so it cannot quietly drift or overstate, and players lose nothing.

1. Branches in review may change behaviour. Consequence: the site describes something that differs from the release. The status label, the commit on each page and the check mode limit this. Nothing is deployed without the owner.
2. A home-made renderer can mangle a document silently. The build fails on unsupported syntax, and a test renders every pinned doc.
3. Leaving sections out is a form of editing. It could hide an unrun check. Revised: each page names what it left out, and the AI page states the limit.
4. The players' bar and the pitch compete for a phone's first screen. The screen check measures both at 375 by 667.
5. The front page is indexed, so a published campaign's name can appear in search. Accepted as decision 5, for the owner to confirm.

Recommendation: keep the design, with the change in point 3.

## Left to the builder

Exact copy within the truths above, type sizes and spacing on the existing tokens, the module layout in the site repository, and which screenshots each guide shows.
