# Intake sync

Players fill in a character form on the DM's intake site. The site keeps a short-lived signed copy of each character. The plugin collects those copies into PC notes in your active campaign. The site never writes to your vault, and the plugin never reads the site's database.

The design is in `docs/superpowers/specs/2026-12-25-intake-sync-design.md`.

## Set up

1. Get a connection string from whoever runs the intake site. It starts with `bts-intake1.`.
2. Run the command **Set up intake connection**, paste the string into the password field and press Save.
3. The plugin tells you where the token went. If the app has Obsidian secret storage (Obsidian 1.11.4 and later), the token is kept there, outside your vault. Otherwise it is saved in plain text in the plugin's `data.json`.

The site address, campaign id and the site's public signing key are saved in the plugin settings. They are not secret.

## The plain text warning

`data.json` sits in your vault's configuration folder, in `plugins/behind-the-screen/`. It travels with Obsidian Sync, git or a cloud folder if that configuration folder is synced. If the token is in `data.json`, exclude that file from sync, and never publish it in a public repository. The token can only read and delete your campaign's pending, short-lived character copies, but treat it like a password.

## Token life cycle

- The site admin creates one token per campaign and gives you the connection string once. The site stores only a hash of the token.
- To change or fix the connection, run **Set up intake connection** again, or press Remove to clear it.
- If you think the token leaked, ask the site admin to revoke it and issue a new one. Revoking is one line of SQL on the site. Then paste the new connection string.

## Pull characters

Run **Pull new characters from the intake site**. It needs a connection, and an active campaign whose id is the connection's campaign, so characters can never land in the wrong campaign.

The plugin asks the site for pending records, then checks each one. A record is rejected if its signature does not match the pinned key, if it was signed for another campaign, or if its content is not the exact expected shape. Rejected records are listed with the reason, never written and never acknowledged.

You see a dry run first. Each character is one of:

- **create**: a new note at `<campaign folder>/pcs/<name>.md`.
- **unchanged**: that note already exists with identical text, for example after a crash between writing and acknowledging. It is acknowledged without a write.
- **conflict**: a note already exists there and differs. The report shows the difference. It is kept unless you tick Replace for it.
- **rejected**: see above.

Press Apply to write. Nothing is written on Cancel. Before each write the plugin reads the note again and skips it if it changed since the plan.

A pull returns at most 50 records, oldest first. If more are waiting, run the command again after Apply.

## What is pulled and deleted

A pull never deletes anything on the site. After Apply, the plugin tells the site the ids it wrote or found identical, and the site deletes those copies at once. A declined or rejected record stays on the site until it expires, 30 days after it was submitted. If the acknowledgement fails, the notes are still written, and the next pull plans them as unchanged and tries again.

The notes use only keys the `pc` schema already has. Player text goes into the note through an escaping writer, so it cannot add links, embeds, tags, callouts, templates or code fences, or change the frontmatter. The player's name is saved only in `bts-player`, which the vault standard never publishes. No `bts-visibility` is set, so the note is private by default.

## Known limit

Obsidian does not let a plugin stop its HTTP calls from following redirects. The plugin only calls the exact pinned address, so a redirect needs the site operator to cause it. If you do not control the site and do not trust its operator, ask for a token that you can revoke, and revoke it when in doubt.

## Revoking

Ask the site admin to revoke your token (the site README has the SQL), then run **Set up intake connection** with the new string. To stop using intake at once, press Remove in that modal.
