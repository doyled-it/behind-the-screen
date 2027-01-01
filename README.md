# Behind the Screen

Guided pre-session and post-session walkthroughs for Dungeon Masters in Obsidian, built on a standard vault structure that works with Fantasy Statblocks, Initiative Tracker, Calendarium and Dataview. Includes encounter balancing that handles homebrew, and optional AI through your own key, a local model or a coding harness.

Early planning. See the [design](docs/superpowers/specs/2026-12-24-behind-the-screen-design.md) and the [roadmap](roadmap/roadmap.json).

## Vault standard

The [vault standard](docs/vault-standard.md) defines the folder layout and frontmatter the walkthroughs rely on. A [template vault](template-vault/) shows it in use.

## Intake

Players can submit characters on your intake site, and the plugin collects them into PC notes. Run **Set up intake connection** once, then **Pull new characters from the intake site**. You get a dry run first, and nothing is written until you press Apply. See [intake sync](docs/intake.md).

## Publishing

The command "Export active campaign for the site" turns the active campaign into one JSON file for the static site. Nothing leaves your vault until you opt in and confirm.

- Opt in by setting `bts-publish: true` (a plain boolean) in the campaign note's frontmatter.
- A note is published only if its `bts-visibility` is exactly `players` and it belongs to the campaign by `bts-campaign` or by folder. Session zero is never published.
- Write every `%%` comment as a closed pair. A note with a lone `%%`, an unclosed comment, or a `%%` inside code, math or an HTML comment is left out whole and listed in the report; close or remove the markers to publish it.
- Wrap anything for the DM alone in a `bts-gm` callout. Those callouts are removed.
- Also removed: `%%` comments, HTML comments, code blocks, Dataview, DataviewJS and Templater text, links to private notes, attachments and frontmatter keys outside the allowlist.
- A window shows a report first: what is exported, what each note lost, and which notes were left out and why. It names notes by path and never repeats removed text. Choose Export or Cancel; Escape cancels.
- Export saves `<campaign-id>.bundle.json` through your browser's download, so it lands in your downloads folder. The plugin never writes into the vault.

## Build and test

Use the Node version in `.nvmrc` (22). Then:

- `npm ci` installs the locked dependencies.
- `npm run dev` rebuilds `main.js` on every change.
- `npm test` runs the Vitest suite.
- `npm run lint` runs ESLint with the Obsidian plugin rules.
- `npm run typecheck` runs `tsc --noEmit`.
- `npm run build` typechecks, then writes a minified `main.js`.
- `npm run format:check` checks formatting with Prettier.

To try the built plugin, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/behind-the-screen/` and enable it under Settings, Community plugins.

`minAppVersion` is `0.15.0`, the same floor as the official sample plugin. The newest API the plugin needs is `FuzzySuggestModal` (0.9.20); `Plugin`, `addStatusBarItem`, `loadData` and `saveData` (0.9.7) are older.

CI runs on every pull request and on pushes to `main`. It runs lint, typecheck, tests and the build, then uploads `main.js`, `manifest.json` and `styles.css` as the `plugin-build` artifact.

## Encounter builder

The [encounter builder](docs/encounter-builder.md) shows how hard a fight reads while you edit it, suggests changes with a before and after, and writes an Initiative Tracker encounter note.

## Encounter rules

The encounter engine rates an encounter against the 2024 XP budget. See [encounter rules](docs/encounter-rules.md).

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE).
