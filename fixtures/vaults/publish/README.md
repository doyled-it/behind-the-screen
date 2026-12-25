# Publish fixture vault

Adversarial vault for the publish exporter. Everything in it is invented.

- `campaigns/lantern-coast` opts in with `bts-publish: true`. It holds notes that must be exported, notes that must stay private, and notes with hostile bodies or odd frontmatter.
- `campaigns/dry-harbor` does not opt in. Every note in it holds `SECRET-` text, and some are marked `players`.
- Every private string starts with `SECRET-`. Every string that must appear in the bundle starts with `PUBLIC-`.
- Some files carry a byte order mark or CRLF line endings on purpose. Do not run a formatter over this folder.
