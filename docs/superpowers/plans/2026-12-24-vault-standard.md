# Vault standard implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the vault standard for issue #8: JSON Schemas, a template vault, interop fixtures and the doc page.

**Architecture:** Notes are typed by `bts-type` and tied to a campaign by `bts-campaign`. Each type has a draft-07 JSON Schema. The template vault and fixtures are the test data the schemas must accept or reject. No build tooling lands in this repo; validation runs from a scratch directory with Ajv.

**Tech Stack:** Markdown, YAML frontmatter, JSON Schema draft-07. Ajv and a YAML parser in a scratch directory only.

**Spec:** `docs/superpowers/specs/2026-12-24-vault-standard-design.md`

## Global Constraints

- Our keys carry a `bts-` prefix; never a bare `type` except on creature notes (`statblock: true`).
- Dates are quoted `YYYY-MM-DD` strings; links are quoted wikilinks; omit empty values; keys are lowercase kebab-case.
- `bts-visibility` is `gm` or `players`; absent or any other value is private; no inheritance; block hiding is a `> [!bts-gm]` callout.
- Pinned plugins: Fantasy Statblocks 4.10.3 (f248f4a), Initiative Tracker 13.2.1 (e3b7e08), Calendarium 2.1.0 (388d66d), Dataview 0.5.68 (5ad0994). Source clones are under `/private/tmp/claude-501/s/366052297435/scratchpad/src/{fs,it,cal,dv}`.
- Public repo. No em or en dashes. All content invented and setting-neutral. Nothing from the owner's private vault.
- No plugin binaries, no new dependencies, no build files in the repo.

## Review Focus

- A second campaign in the same vault with same-named notes (`Session 1`) still resolves each note to its own campaign.
- A `players` note with a GM block outside a callout leaks; the session template and the doc must make the safe shape the easy one.
- A note with a typo such as `bts-visiblity` must fail the schema, not pass silently.
- A Fantasy Statblocks layout name with parentheses and Initiative Tracker `sync: false` must each have a failing fixture.
- A creature note keeps bare `type`; an NPC or PC note with bare `type` must fail.

## Tasks

### Task 1: Schemas and interop fixtures (worker A)

**Files:** Create `schemas/common.schema.json`, `schemas/<type>.schema.json` for the 13 types, `fixtures/interop/**`, `fixtures/interop/versions.json`, `template-vault/.obsidian/plugins/{obsidian-5e-statblocks,initiative-tracker,calendarium}/data.json`.

**Interfaces:**
- Consumes: the spec's "Keys by type", "Spoiler control" and "Machine-readable schema" sections.
- Produces: schema `$id`s of the form `https://github.com/doyled-it/behind-the-screen/schemas/<type>.schema.json`; one `valid/` and one `invalid/` folder of frontmatter-bearing notes per plugin fixture group; a scratch validator at `$SCRATCH/validate.mjs` (not committed) that takes a folder and prints pass or fail per note.

- [ ] Write the scratch validator and a failing run over the fixtures (RED).
- [ ] Write the schemas until valid fixtures pass and invalid fixtures fail (GREEN). Unknown `bts-` keys fail; bare `type` fails without `statblock`; enums, link and date patterns per spec.
- [ ] Settings files use keys verified in the plugin source (`sync`, `paths`, `autoParse`, Calendarium `path`). Cite file and line for each in `fixtures/interop/README.md`.
- [ ] Confirm each sample DQL query in the doc parses with Dataview's own parser (scratch build).
- [ ] Commit.

### Task 2: Template vault and multi-campaign fixture (worker B)

**Files:** Create `template-vault/campaigns/<slug>/**`, `template-vault/shared/**`, `template-vault/_templates/**`, `template-vault/.obsidian/snippets/bts-gm.css`, `template-vault/.obsidian/appearance.json`, `fixtures/vaults/multi-campaign/**`, `template-vault/README.md`.

**Interfaces:**
- Consumes: the spec's layout and keys; the Task 1 validator once it lands.
- Produces: the note set in the spec's "Template vault and fixtures" bullet; two campaigns in the fixture vault with a same-named `Session 1` in each.

- [ ] Write notes that follow the spec; no setting terms from any real campaign.
- [ ] Session template keeps all GM material in one foldable `bts-gm` callout; secrets as `- [ ] text ^s-xxxxxx`.
- [ ] Run the Task 1 validator over both vaults; every note passes.
- [ ] Commit.

### Task 3: Doc page (lead)

**Files:** Create `docs/vault-standard.md`; modify `README.md` (link).

- [ ] Write from the spec: layout, keys per type, campaign tie, spoiler control, calendar, the two traps with the fix for each, Strong Start mapping, versioning, Dataview examples (from Task 1), what the standard does not do.
- [ ] Run a dash check and a link check.
- [ ] Commit.

### Task 4: Integration and verification (lead)

- [ ] Merge both worker branches; run the validator over everything and the dash, private-content and secret scans.
- [ ] Push, review package, gate R.
