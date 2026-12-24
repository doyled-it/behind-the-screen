# Behind the Screen: design

Status: approved by the owner, 2026-12-24. Written by the overview program's level 1 during the project walk-through.

## Intent

The owner runs D&D campaigns from an Obsidian vault and a player site at dnd.doyled-it.com. The prep for the first campaign is done, but there is no help with the work that repeats every session. Before a session, the DM has to work out what to prep. After it, the DM has to capture what happened and feed it back into the world: NPCs, threads, loot and the calendar. The owner wants guided pre-session and post-session walkthroughs. They should work for every campaign under dnd.doyled-it.com, fit the D&D Obsidian plugins DMs already use, and be usable by other DMs.

## Goals

- **Guided walkthroughs.** A pre-session prep walkthrough and a post-session walkthrough, inside Obsidian, that update the vault's notes as they go.
- **Standard vault structure.** A documented layout and frontmatter that the walkthroughs rely on and that works with Fantasy Statblocks, Initiative Tracker, Calendarium and Dataview. Ships as a template vault.
- **Multi-campaign.** One vault per campaign, or several campaigns in one vault; the walkthroughs know which campaign they act on.
- **Player intake to vault.** A character submitted on the player site arrives in the vault as a PC note without copy and paste.
- **Character creator.** An SRD-only character creator on the site (CC-BY-4.0 content plus homebrew peoples), replacing D&D Beyond book sharing. This is issue #5 on the current intake site.
- **Public site.** dnd.doyled-it.com shows off the tools, hosts guides, and publishes the owner's campaigns with spoiler control. Only what the DM marks player-visible is published.
- **Encounter balance.** Encounters that are hard but not overwhelming, improving on Initiative Tracker's difficulty rating. It follows the current (2024) encounter-building guidance and handles homebrew villains, monsters, environments and hazards. Estimated challenge for homebrew stat blocks follows the published creation guidance and shows its reasoning. The output is a difficulty read with what drives it and suggested dials (numbers, HP, terrain, lair actions), written into the encounter for Initiative Tracker to run. Added by the owner at approval.
- **Optional AI.** The walkthroughs work fully without a model. A DM can opt in with an API key, a local model, or a coding harness and subscription they already have (Claude Code, Codex, OpenCode, Pi). The model can then draft recaps, open threads and NPC updates from rough notes or a transcript.

## Non-goals

- A virtual tabletop, combat runner or dice roller (encounter balancing is in scope; running the fight stays with Initiative Tracker). Existing plugins do these, and Behind the Screen links to them.
- Hosting other DMs' campaigns. Other DMs run their own vaults and can publish them with the same tools.
- Copyrighted non-SRD content in the creator or the template vault.

## Anti-goals

- Nothing leaves the vault unless the DM chose a model or marked content for publishing.
- No spoilers published by default. A note is private unless marked player-visible.
- No lock-in. Every artifact is plain Markdown and frontmatter that works without the plugin.

## Prior art

The Obsidian community list already has campaign managers: RPG Manager, Campaign Codex, TTRPG Campaign Manager and the TTRPG Tools family. Behind the Screen differs on three points:

- walkthroughs that write into the notes, plugins and calendar a DM already uses, before and after the session, rather than an entity database;
- interoperating with the established plugins instead of replacing them;
- the player-site link (intake, creator, spoiler-controlled publishing).

The prior-art check (`docs/research/2026-12-24-prior-art.md`, issue #7) found one plugin with a guided prep flow: Strong Start, which keeps its state under a single `lazyCampaign` key and does not interoperate with the other plugins. The owner decided on 2026-12-24 that Behind the Screen supersedes it, with a one-time importer (`strong-start-import`). A test of the current versions (report section 5.7) found Fantasy Statblocks and Initiative Tracker mostly sound, and the owner decided to keep both as integration targets, with warnings for the two traps the test found and a tripwire in the table test.

## Approaches considered

1. **Obsidian plugin plus site (chosen by the owner).** The plugin runs the walkthroughs in the DM's vault, and the site is the showcase, guides and campaigns. This fits where the notes already live, and other DMs install it from the community list.
2. **Web app first.** Campaigns live on the site with DM accounts and export to Obsidian. This is easier for DMs without Obsidian, but notes live in two places and the owner's workflow is already Obsidian. Not chosen.
3. **Templates only.** Templater and Dataview with a guide. Fast and shareable, but there is no guided flow and no intake sync. Not chosen. The template vault survives as part of approach 1.

## Decided by the owner

- An Obsidian plugin and a standard vault structure, in a new public repo (`doyled-it/behind-the-screen`) with the template vault.
- dnd.doyled-it.com shows off the tools, hosts guides and holds the owner's campaigns. It grows out of `dungeon-games-intake`.
- `the-dungeon-games` stays the owner's private campaign vault and becomes the first vault on the standard structure.
- Campaign pages are public with spoiler control.
- Optional AI through a key, a local model, or a coding harness and subscription.
- The name is Behind the Screen.

## Calls made by level 1 (check these)

- **Plugin stack.** TypeScript using the Obsidian plugin API, tested with Vitest against a fixture vault. Walkthroughs are step-by-step modals that write to notes, and each step can be skipped.
- **Harness support.** Mirrors fourfold: the plugin calls a local CLI (`claude -p`, `codex exec`, `opencode run`, `pi`) on desktop when the DM picks a harness, or an OpenAI-compatible or Anthropic endpoint with a key kept in Obsidian's local plugin data. On mobile, keys only.
- **Intake to vault.** The site stores each submission as a signed record (Cloudflare D1 or KV). The plugin pulls new submissions with a per-campaign token and writes PC notes. The site never writes to the vault directly.
- **Publishing.** The plugin exports player-visible notes to a JSON bundle, and the site builds campaign pages from it. Spoiler control is a frontmatter flag (`visibility: players`) plus per-block hiding.
- **Releases and site.** Releases go through GitHub releases and the Obsidian community submission, after a review gate. The site stays on Cloudflare, like the current intake site.

## Left to the builder

The exact frontmatter schema, walkthrough step lists (drafted with the owner), the creator's data model from the SRD, and the publish bundle format.
