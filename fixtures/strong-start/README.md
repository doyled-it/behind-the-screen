# Strong Start import fixtures

An invented vault used to test the Strong Start importer. Nothing here comes from a real campaign.

- `before/` holds notes as the Strong Start plugin writes them (frontmatter under `lazyCampaign`). It has two campaigns (Ashfall Reach and Tidewater), one note of each of the nine types, and cases the importer must survive: a campaign with no id, unquoted dates and links, a CRLF note, a note with no final newline, an already-standard note, a note that has both `bts-type` and `lazyCampaign`, a plain note, a note under `_templates/`, and a `Malformed/` folder of bad values.
- `after/` holds the same paths after the import. Files the importer leaves alone are copies of `before/`. The importer only adds lines, so every original line is still there.

`tests/import/strong-start/golden.test.ts` plans the import over `before/` and compares each result with `after/`. To change a golden file, fix the planner, regenerate the file, and read it against the Strong Start mapping table in `docs/vault-standard.md`.
