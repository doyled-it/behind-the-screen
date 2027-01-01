# SRD character creator: design

Issue: #18. Gate D is open: every choice marked "level 1 default, owner to confirm" was taken while the owner was away.

## Intent

Players build a character on the public campaign site, on a phone, without a paid account or shared books. The result is a PC note that the plugin reads and a submission through the site's existing character intake. The owner decided on 2026-12-31 that the creator is public, with SRD 5.2.1 content plus the campaign's own peoples. That replaces the earlier private-only decision.

## Goals

- Levels 1 to 5, all 12 SRD classes, each with its SRD subclass from level 3.
- Rules numbers that match the SRD: ability scores and modifiers, proficiency, HP, AC, initiative, saves, skills, passive Perception, speed, spell slots, spell save DC and attack bonus, class resources.
- A sheet a player can read and print at the table, with the text of their features, traits, feats and spells.
- A PC note that passes `schemas/pc.schema.json`, and an intake submission that uses the existing fields, validation and limits.
- Phone first, keyboard usable, progress kept on the device across reloads.

## Non-goals

- Levels 6 to 20, multiclassing, rolled hit points, rolled or point-bought ability scores.
- Any rules content outside SRD 5.2.1. No hidden or gated content route.
- Accounts, server-side character storage, analytics.
- A change to the intake endpoint, the stored record or the plugin.

## Anti-goals

The creator fails if it shows a wrong number, shows rules text that is not the SRD's, invents rules for a campaign people, or loses what a player typed.

## Approaches

1. **Static page in the site's existing stack, data extracted from the official SRD PDF (chosen).** Plain TypeScript bundled the way the site's other tools are, no new dependency. A script turns the official PDF into typed JSON for long text (features, traits, feats, spells). Short numeric tables are written by hand and tested. Cost: the extraction script and careful tests.
2. **A UI framework.** Simpler state handling in the screens. It adds a dependency and a second way of building pages to a small site.
3. **A community SRD dataset.** Less typing. These sets often mix in content that is not in the SRD, carry their own licences and lag behind 5.2.1, so every entry would still need checking against the PDF.

## Source and licence

- Source: System Reference Document 5.2.1, the official PDF at `https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf`, SHA-256 `8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87`, licensed CC-BY-4.0.
- The creator page, the printed sheet and the PC note show the SRD's attribution statement, a note that text is reformatted, and "fifth edition compatible". No other mention of the publisher, and nothing that implies endorsement.
- The SRD data files carry their own licence notice. The site repository's licence does not apply to them.
- Every option set records a `source` and `licence`. A test fails on any option without one. Another set can be added later as more data with its own source; the engine reads options, not books.

## Content

| Set | Contents |
| --- | --- |
| Species | Dragonborn, Dwarf, Elf, Gnome, Goliath, Halfling, Human, Orc, Tiefling, with their lineages and ancestries |
| Backgrounds | Acolyte, Criminal, Sage, Soldier, plus a custom background built by the SRD's "Creating a Background" rules |
| Feats | The SRD origin feats, general feats and fighting style feats |
| Classes | All 12, levels 1 to 5, with the SRD subclass at level 3 and the choices they call for (skills, expertise, orders, weapon mastery, invocations, metamagic and so on) |
| Spells | Every SRD spell of level 0 to 3, with class lists |
| Gear | SRD weapons (for weapon mastery and attack lines) and armour |

## Campaign peoples

The site publishes names and flavour for the peoples of each district, but no game traits for them. The creator therefore separates the two:

- **People** is who the character is in the world. It is a name from the published World page, or free text.
- **Species traits** are the SRD species whose rules the character uses. A people with a matching SRD species preselects it. For any other people the player picks one.

No rules are invented for a campaign people. When the owner writes traits for one, it becomes another species entry with its own source and licence.

## Table rules

The campaign config holds the table's rules. The engine and screens read it.

| Setting | The Dungeon Games |
| --- | --- |
| Ability scores | Standard array only (15, 14, 13, 12, 10, 8) |
| Alignment | Not asked, not shown |
| Starting gear | One token from home instead of equipment |
| Sparks | The casting classes ask for a spark origin, matching the intake form |
| Levels | 1 to 5 |

With token gear the sheet's AC is unarmoured (including Unarmored Defense and Draconic Resilience). A campaign with standard gear gets an armour and shield choice.

## Flow

One step per screen with a progress count, Back and Next: class and level, background, people and species, abilities, skills and features, spells (casters only), character details, sheet, send to the DM.

- A step explains what is missing in words next to the control. Players can move between steps freely; the sheet lists what is still unfinished.
- Changing an earlier choice (class, level, species) drops only the later choices that are no longer allowed, and says so. Reopening a saved character says the same about anything that no longer fits.
- The current step is in the URL. Choices are saved on the device. The spark origin and the secret from the group are kept only for the browser tab and cleared after sending.
- "Start over" clears the saved character, after a confirmation.

## Output

- **PC note.** `bts-type: pc`, `bts-campaign`, `name`, `hp`, `ac`, `level`, `modifier` (initiative), `bts-player`, `bts-class`, `bts-ancestry`, `bts-status: active`. The body holds the sheet. It never holds the spark origin or the secret. Player text is escaped so it cannot add links, embeds, tags, callouts or frontmatter.
- **Intake submission.** The same fields, checks and limits as the intake form, with the computed level, HP, AC, initiative, class, species and background filled in. `species` carries the people and the species traits, within the existing length limit. The token is not an intake field; it is in the note and on the sheet.
- **Print.** The sheet prints cleanly from the browser.

## Extension seam

This issue ships one set of rules options (the SRD 5.2.1) plus the campaign peoples. The builder must be able to take another set later without rewriting the engine, so option sets are data, not code paths.

- The engine and screens receive a catalog at run time. A catalog is one or more option sets merged together. A set is plain JSON data and does not have to be compiled into the page.
- Every set states its id, version, sources with their licences, and whether it is public. Every option has a stable namespaced id. SRD ids are the base namespace; ids from any other set carry that set's prefix, and a merge with a duplicate or unprefixed id fails.
- A set can add species, backgrounds, classes, subclasses, feats, spells and equipment. A class with more than one subclass offers a choice at level 3.
- A feature the engine does not model is a name, a source reference, optional rules text and optional numeric effects (hit points, armour class, speed, initiative, darkvision, passive Perception). A set can work with no rules text.
- A saved character records the sets and options it uses. If it refers to a set that is not loaded, the page says which one is missing, keeps the saved data exactly as it was, and changes it only when the player chooses to start over.
- The public build fails if it contains an option from a set that is not marked public.

## Testing

- Engine: unit tests against the SRD's own numbers for each class and level.
- Data: every option has a source and licence; counts and spot values match the SRD; extracted text has no page headers or broken columns.
- Output: exported notes pass the plugin's validator; the submission passes the site's existing validation.
- Screens: phone and desktop, one martial and one caster character, keyboard only, contrast, and a reload part way through.

## Decisions

Each is a level 1 default, owner to confirm.

| # | Decision | Default taken | Alternative |
| --- | --- | --- | --- |
| 1 | Game traits for campaign peoples without SRD species | None invented. Player picks SRD species traits | Owner writes homebrew traits, added as a new set |
| 2 | People names that are not SRD species names | Keep them as flavour labels, as the World page already does | Rename or omit them on the creator |
| 3 | Level range | 1 to 5 | 1 to 3 (smaller), or up to 20 later |
| 4 | Starting gear and AC | Token only, unarmoured AC. The current Build page tells players to pick gear, so the two differ | Offer the armour choice for this campaign too (one config value) |
| 5 | The token | Note and sheet only | Add a token field to the intake and plugin record |
| 6 | Magic from species or feats | Not flagged as a spark; only casting classes are | Flag any character with a cantrip or spell |
| 7 | The D&D Beyond walkthrough | Kept. The creator is linked beside it | The creator replaces it |
| 8 | Custom background | Allowed (it is SRD rules) | Only the four SRD backgrounds |

## Challenge of this design

Review: Self-review by the proposer. The machine's load was too high to start another agent for it.

Strongest form: a static, dependency-free builder whose rules data comes straight from the official PDF can be public with a clear licence, and every number is testable.

1. Text pulled from a two-column PDF can splice a sidebar or table into a feature, and players would read a wrong rule. Check: tests for page furniture and length bounds, and a reviewer sample against the PDF.
2. Hand-written class tables will contain slips. Check: tests state the SRD value for each class at each level, and spell counts and slots are cross-checked against the extracted tables where possible.
3. Levels 1 to 5 across 12 classes is a large surface for a first version. A shallow pass would break the main promise. If it cannot all be tested, lower the maximum level (it is one config value) before cutting checks.
4. Token gear gives a fighter AC 11 or 12, which differs from what a player sees in the current walkthrough. Decision 4 puts this to the owner.

Conceded: points 1 and 2 shape the tests. Recommendation unchanged.
