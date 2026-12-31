# SRD Character Creator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A public, phone-first SRD 5.2.1 character creator for levels 1 to 5 on the campaign site, producing a PC note and an intake submission.

**Architecture:** A static page with a pure TypeScript core (data, rules engine, draft state, outputs) and a thin DOM layer. Long rules text is generated from the official SRD PDF by a script; short numeric tables are hand-written and tested. Every choice a character must make is data (`ChoiceSpec`), so screens and engine do not special-case classes.

**Tech Stack:** TypeScript, esbuild, vitest, `pdftotext` for extraction. No new npm dependency.

**Spec:** `docs/superpowers/specs/2026-12-31-srd-creator-design.md`

All code lives in the site repository under `src/creator/`, `scripts/srd/`, `public/the-dungeon-games/creator/` and `test/creator-*.test.ts`. This repository gets only the spec and this plan.

## Global Constraints

- Rules content comes only from SRD 5.2.1, the official PDF, SHA-256 `8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87`, licence CC-BY-4.0. Where this plan and the PDF disagree, the PDF wins and the difference is reported.
- Attribution, verbatim: `This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.` Followed by: `Some text is reformatted and shortened. Fifth edition compatible.` No other mention of the publisher or its product names in the creator.
- Levels 1 to 5. Standard array 15, 14, 13, 12, 10, 8 only. No alignment. One token instead of starting equipment. Each is a campaign config value.
- No rules are invented for campaign peoples.
- No new npm dependency. No analytics. No emoji. No em dashes in code, comments, UI copy or commit messages.
- Player text reaches the DOM only through `textContent` or `value`. Never `innerHTML`.
- The intake endpoint, its validation, its limits and the stored record do not change.
- Test first: watch each test fail before writing the code.

## Review Focus

- A player changes class or lowers the level after making choices: stale picks must not count or appear on the sheet (Task 3 `reconcile`).
- A saved draft is corrupt, from an older shape, or storage throws (private mode): the page starts fresh and still works (Task 4).
- A name holding `[[x]]`, `%%`, `<script>`, a newline, `---` or invisible characters: note frontmatter and body stay intact (Task 4).
- A long people name plus lineage: the `species` field stays within 80 characters (Task 4).
- Two sources grant the same skill or spell (background and class, species and class): it counts once and the screen does not offer it again (Task 3).

## Shared types

`src/creator/types.ts`, written in Task 1 and used by every later task.

```ts
export type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";
export type Skill =
  | "acrobatics" | "animal-handling" | "arcana" | "athletics" | "deception" | "history"
  | "insight" | "intimidation" | "investigation" | "medicine" | "nature" | "perception"
  | "performance" | "persuasion" | "religion" | "sleight-of-hand" | "stealth" | "survival";

export interface Source { id: string; title: string; licence: string; url: string }
export interface Option { id: string; name: string; source: string; text?: string;
  minLevel?: number; requires?: string /* another option id that must be picked */;
  repeatable?: boolean; choices?: ChoiceSpec[]; grants?: Grants }
export interface Grants { skills?: Skill[]; spells?: string[]; cantrips?: string[] }
export type ChoiceFrom =
  | { kind: "options"; options: Option[] }
  | { kind: "skills"; skills: Skill[] | "any" }
  | { kind: "expertise"; skills?: Skill[] }
  | { kind: "skill-or-tool" }
  | { kind: "tool"; tools: string[] }
  | { kind: "language" }
  | { kind: "weapon-mastery"; meleeOnly?: boolean; simpleOrLight?: boolean }
  | { kind: "spell"; classes: string[]; level: number }        // exactly this spell level, 0 is a cantrip
  | { kind: "class-spell"; classes: string[] }                 // any level 1+ the character has slots for
  | { kind: "feat"; categories: ("origin" | "general" | "fighting-style")[] };
export interface ChoiceSpec { id: string; label: string; count: number; from: ChoiceFrom }

export interface Build {
  v: 1; level: number; classId: string; backgroundId: string;
  custom: { name: string; abilities: Ability[]; featId: string; skills: Skill[]; tool: string };
  speciesId: string; lineageId: string; size: string; peopleId: string; peopleName: string;
  base: Partial<Record<Ability, number>>;      // standard array assignment
  bonus: Partial<Record<Ability, number>>;     // background increases
  asi: Partial<Record<Ability, number>>;       // Ability Score Improvement increases
  picks: Record<string, string[]>;             // choice id -> option ids, skills, spells
  armorId: string; shield: boolean;
  player: string; character: string; pronouns: string; age: string; district: string;
  bond: string; want: string; connection: string; token: string; alignment: string;
}
export interface Secrets { spark: string; secret: string }

export interface TextBlock { name: string; text: string }
export interface SpellLine { id: string; name: string; level: number; note?: string }
export interface Sheet {
  level: number; classId: string; className: string; subclassName: string;
  speciesName: string; backgroundName: string; proficiency: number;
  abilities: Record<Ability, { score: number; mod: number; save: number; saveProficient: boolean }>;
  skills: Record<Skill, { bonus: number; proficient: boolean; expertise: boolean }>;
  passivePerception: number; hp: number; hitDice: string; ac: number; acNote: string;
  initiative: number; speed: number; size: string; darkvision: number;
  attacks: { name: string; toHit: number; damage: string; note: string }[];
  spellcasting: null | { ability: Ability; dc: number; attack: number; slots: number[];
    pact: null | { slots: number; level: number }; cantrips: SpellLine[]; prepared: SpellLine[] };
  resources: { name: string; value: string }[];
  traits: TextBlock[]; features: TextBlock[]; feats: TextBlock[];
  armorTraining: string[]; weaponProficiencies: string[]; tools: string[]; languages: string[];
  masteries: string[];
}
```

---

### Task 1: SRD text data, sources and licence

**Files:**
- Create: `scripts/srd/extract.py`, `scripts/srd/README.md`, `src/creator/types.ts`, `src/creator/sources.ts`, `src/creator/data/srd/{spells,class-features,species-traits,feats}.json`, `src/creator/data/LICENSE-SRD.md`
- Modify: `tsconfig.json` (`resolveJsonModule`)
- Test: `test/creator-srd-text.test.ts`

**Interfaces:**
- Produces: `types.ts` as above; `SOURCES: Record<string, Source>` with ids `srd-5.2.1` and `site-world` (the campaign's own names and flavour); `SRD_ATTRIBUTION: string`.
- Produces JSON: `spells.json` `{ source, licence, spells: { id, name, level (0-3), school, classes: string[], castingTime, range, components, duration, concentration: boolean, ritual: boolean, text }[] }`; `class-features.json` `{ source, licence, features: { classId, subclass: boolean, level (1-5), name, text }[] }`; `species-traits.json` `{ source, licence, species: { id, traits: { name, text }[] }[] }`; `feats.json` `{ source, licence, feats: { id, name, category, prerequisite, text }[] }`. Ids are kebab-case names.

- [ ] Write tests: all 12 classes have features at level 1; every class has a subclass feature at level 3; `spells` holds `fireball` (level 3, classes sorcerer and wizard), `guidance` (level 0), `cure-wounds` (level 1); no spell above level 3; nine species; feats include `alert`, `magic-initiate`, `savage-attacker`, `skilled`, `ability-score-improvement`, `grappler`, `archery`, `defense`, `great-weapon-fighting`, `two-weapon-fighting`; no `text` contains `System Reference Document`, a form feed, or a line that is only a page number; every text is between 20 and 6000 characters; every file names source `srd-5.2.1` and licence `CC-BY-4.0`.
- [ ] Run `npx vitest run test/creator-srd-text.test.ts`, expect failure.
- [ ] Write `extract.py <pdf> <outdir>` using `pdftotext`; it verifies the SHA-256 first and is deterministic. The PDF is not committed.
- [ ] Generate, read a sample of at least 20 entries against the PDF, run the test to green, commit.

### Task 2: Rules tables and campaign config

**Files:**
- Create: `src/creator/data/{species,backgrounds,feats,classes,gear,skills,index}.ts`, `src/creator/data/classes/*.ts` as needed, `src/creator/campaign.ts`
- Test: `test/creator-data.test.ts`

**Interfaces:**
- Consumes: Task 1 types and JSON.
- Produces in `data/index.ts`: `SPECIES: Species[]`, `BACKGROUNDS: Background[]`, `FEATS: Feat[]`, `CLASSES: ClassDef[]`, `WEAPONS`, `ARMOR`, `TOOLS: string[]`, `LANGUAGES: string[]`, `SPELLS`, `allOptions(): { id, name, source }[]`.
  - `ClassDef`: `id, name, source, hitDie, saves: [Ability, Ability], primary: Ability[], armorTraining: string[], weaponProficiencies: string[], tools: string[], skillChoice: ChoiceSpec, choices: { level: number; choice: ChoiceSpec }[], cantrips?: number[5], prepared?: number[5], slots?: number[5][], pact?: { slots, level }[5], spellAbility?: Ability, resources: { name, byLevel: (string | null)[5] }[], subclass: { id, name, source, spells: Record<number, string[]> (by class level), choices: { level, choice }[] }, suggested: Record<Ability, number>` (a full standard array assignment).
  - `Species`: `id, name, source, size: string[], speed, darkvision, lineages: Option[], lineageLabel, choices: ChoiceSpec[], hpPerLevel: number`.
  - `Background`: `id, name, source, abilities: Ability[3], featId, skills: Skill[2], tool: string`; plus `CUSTOM_BACKGROUND_ID = "custom"` handled by `Build.custom`.
  - `Feat`: `id, name, source, category, minLevel, requires, repeatable, choices: ChoiceSpec[]`.
- Produces in `campaign.ts`: `CAMPAIGN: CampaignConfig` = `{ slug: "the-dungeon-games", noteTitle: "The Dungeon Games", levels: [1, 5], abilityArray: [15,14,13,12,10,8], alignment: false, gear: "token" | "standard", sparkClasses: string[], peoples: { id, name, source: "site-world", speciesId: string, district: string }[] }`. `sparkClasses` is the intake's caster list, imported, not retyped. `speciesId` is `""` for a people with no SRD species.

- [ ] Write tests: every entry of `allOptions()` has a non-empty `source` present in `SOURCES` with a non-empty licence (walk nested options); the same for peoples; 12 classes, ids matching the intake's class list; hit dice (barbarian 12; fighter, paladin, ranger 10; bard, cleric, druid, monk, rogue, warlock 8; sorcerer, wizard 6); prepared, cantrip and slot arrays for levels 1 to 5 match each class table (state each class's row in the test); every spell id named by a subclass, lineage or option exists in `SPELLS`; each `suggested` uses the array exactly once; every SRD species has a `species-traits` entry; `sparkClasses` equals the intake list.
- [ ] Run, expect failure. Transcribe the tables from the PDF. Run to green. Commit.

### Task 3: Rules engine

**Files:**
- Create: `src/creator/engine/{abilities,choices,derive,reconcile,missing,index}.ts`, `src/creator/build.ts`
- Test: `test/creator-engine.test.ts`

**Interfaces:**
- Consumes: Task 2 exports.
- Produces:
  - `emptyBuild(config): Build`
  - `modifier(score: number): number`, `proficiencyBonus(level: number): number`
  - `choicesFor(build, config): { step: "species" | "background" | "choices" | "spells"; spec: ChoiceSpec; options: Option[] }[]` (options already filtered by level, prerequisite and things the character already has)
  - `derive(build, config): Sheet` (works on a partial build; missing values count as 10 or zero)
  - `reconcile(build, config): { build: Build; dropped: string[] }` (dropped holds labels for the screen; idempotent)
  - `missing(build, secrets, config): { step: StepId; message: string }[]`
  - `StepId = "class" | "background" | "species" | "abilities" | "choices" | "spells" | "details" | "sheet" | "send"`

- [ ] Write tests from complete builds with exact expected numbers, at least: Human Fighter 1 and 5 (Soldier, STR 17, CON 14, DEX 14: HP 12 and 44, AC 12, initiative +2, STR save +5 then +6); Goliath Barbarian 1 and 5 (speed 35 then 45, rages 2 then 3, Unarmored Defense AC); Monk 5 (AC 10 + DEX + WIS, Martial Arts die 1d8, 5 focus points, +10 speed); High Elf Wizard 5 (Sage, INT 19 after the level 4 increase: DC 15, attack +7, slots 4/3/2, 4 cantrips, 9 prepared); Warlock 5 (pact 2 slots of level 3, 5 invocations); Draconic Sorcerer 3 (AC 10 + DEX + CHA, HP includes +3); Dwarf (+1 HP per level); Alert adds proficiency to initiative; Defense adds 1 only in armour; standard gear with each armour category and a shield; Magic Initiate and Skilled choices appear; a level 1 character has no subclass; `reconcile` drops invocations after switching to Fighter and level 4 picks after lowering to level 3; `missing` is empty for each complete build.
- [ ] Run, expect failure. Implement. Run to green. Commit.

### Task 4: Draft storage and outputs

**Files:**
- Create: `src/creator/storage.ts`, `src/creator/output/{text,pc-note,intake}.ts`
- Test: `test/creator-storage.test.ts`, `test/creator-output.test.ts`

**Interfaces:**
- Consumes: Task 3 exports.
- Produces:
  - `loadDraft(local: Storage | null, session: Storage | null, config): { build: Build; secrets: Secrets }`, `saveDraft(local, session, build, secrets): boolean`, `clearDraft(local, session)`, `clearSecrets(session)`. Keys `bts-creator:<slug>` and `bts-creator:<slug>:secrets`. Never throw.
  - `flatten(text): string`, `escapeInline(text): string` (same character set as the plugin's intake note writer)
  - `buildCreatorNote(build, sheet, config): string`
  - `intakeFields(build, secrets, sheet, config): Record<string, string>` and `speciesField(build, sheet): string`

- [ ] Write tests: corrupt JSON, wrong `v`, wrong types and a throwing storage all give `emptyBuild`; secrets are only ever written to the session store; the note's frontmatter has exactly `bts-type, bts-campaign, name, hp, ac, level, modifier, bts-player, bts-class, bts-ancestry, bts-status`, parses with hostile names, and never contains the spark or secret; the body escapes `[[`, `%%`, `<`, and backticks; `intakeFields` of a complete build passes the site's existing intake validator for a martial and a caster; `species` is `Elf (High Elf)` for an elf, `Tabaxi (Human traits)` for a people using another species, and never over 80 characters.
- [ ] Run, expect failure. Implement. Run to green. Commit.

### Task 5: Screens, page and wiring

**Files:**
- Create: `public/the-dungeon-games/creator/{index.html,creator.css}`, `src/creator/client.ts`, `src/creator/ui/*.ts`
- Modify: the site build script (one new client entry), the campaign overview and Build pages (one link each), the README
- Test: `test/creator-page.test.ts`

**Interfaces:**
- Consumes: Tasks 3 and 4, and the site's existing submit, validation-marking and human-check client helpers.

**Behaviour:**
- One step per screen, in the order of `StepId`. The hash holds the step (`#class`). Back and Next, a "Step 3 of 9" count, and a step list to jump between steps. The spells step is skipped for non-casters.
- Native controls only (radio, checkbox, select, `details`). Targets at least 44 px high. Choice lists show how many are picked out of how many ("2 of 4 chosen") and block extra picks by disabling unchecked boxes.
- Long lists (spells, invocations) show name and one line, with the full text in `details`.
- Focus moves to the step heading on step change, not on a re-render after a pick.
- Without JavaScript the page says the creator needs it and links the character intake.
- The sheet step prints: navigation and controls hidden, features expanded.
- The send step shows the intake's stored-copy notice verbatim, the human check and the hidden honeypot. After success it shows the note from `buildCreatorNote` (not the endpoint's note) with a Copy button, and clears the secrets.
- "Start over" asks first.
- The attribution block is in the page HTML, outside the script-rendered area.

- [ ] Write tests: the page holds the attribution text verbatim and no `alignment`; the build script lists the client; the overview and Build pages link `/the-dungeon-games/creator/`; no file under `src/creator/` contains `innerHTML`.
- [ ] Run, expect failure. Implement. `npm test && npm run typecheck && npm run build`, all green. Commit.

### Task 5b: Extension seam

Runs after Task 5 and before Task 6. Implements the spec's "Extension seam".

**Files:** `src/creator/catalog.ts`, `src/creator/engine/*`, `src/creator/storage.ts`, `src/creator/output/*`, `src/creator/ui/*`, `scripts/build-site.ts`, `test/creator-catalog.test.ts`.

**Interfaces:** `OptionSet` (id, name, version, public, sources, option lists), `Catalog` (the merge), `mergeSets(sets: OptionSet[]): Catalog` (throws on duplicate or unprefixed ids), `SRD_SET`, `refOf(catalog, id): string` giving `set:local`, `assertPublic(catalog): void`. Engine functions that read options take the catalog as an argument.

- [ ] Tests first: merge rejects a duplicate id and an unprefixed id from a second set; a JSON round trip of `SRD_SET` gives the same derived sheet; an invented second set (species, subclass, feat with `effects`, no rules text) can be chosen, derived and written to a note; a draft using it loads without it as `missingSets` with storage unchanged; `assertPublic` throws for a set with `public: false`.
- [ ] Implement; the build calls `assertPublic` on the catalog the page ships and fails the build if it throws.
- [ ] Full suite and typecheck; commit.

### Task 6: Verification (lead)

- [ ] Evaluate a model feature: not applicable, no model is involved.
- [ ] Cross-repo audit: export notes for a martial and a caster and run the plugin's `validateNote` on them; check the submission against the site validator and the plugin's payload parser.
- [ ] Screen checks at desktop and phone widths: one martial, one caster, keyboard only, contrast, reload part way, print view. Save screenshots in the site repository.
- [ ] Independent review on a prepared diff package, fixes, scoped re-review.
- [ ] Full check, secret scan, push, two draft PRs linking each other.
