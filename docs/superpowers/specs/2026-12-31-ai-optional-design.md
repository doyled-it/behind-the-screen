# Optional AI: design

Status: draft for gate D. Written by the `ai-optional` lead (issue #13). The owner has not seen it. Every choice marked "level 1 default, owner to confirm" was settled by the lead on its recommendation and needs the owner's yes before the issue passes D and U.

This work is stacked on the pre-session draft (PR #37, itself on PR #32). It plugs into the `DraftProvider` seam those two walkthroughs already use.

## Intent

A DM who wants help can have a model turn rough notes or a transcript into a recap, a thread update or an NPC update. The DM picks who does it: the Anthropic API, an OpenAI-compatible API, a model on their own machine, or a coding harness they already pay for. A DM who wants none of this sees no change at all.

## Goals

- Off by default. With no provider set, both walkthroughs behave exactly as before.
- Nothing is sent without three things: a chosen provider, consent for that destination, and a press of Send on a screen that shows the whole payload.
- A draft only fills a field the DM can edit. The provider never writes a note.
- Keys never sit in the vault, a URL, a log or an error message.
- Works on a phone with the API and local providers.

## Non-goals

- Chat, agents, tool use, streaming output, image input, embeddings.
- Drafting anything outside the two walkthroughs.
- A "test connection" button or a model list fetched from a provider. Both are calls the DM did not ask for.
- Managing harness logins. The harness keeps its own.

## Anti-goals

- A model call the DM did not press Send on.
- A harness run that can read a file, run a command or reach a tool, whatever the note text says.
- Model output that fetches a remote resource or runs code when the note is opened.
- A synced or shared vault that can redirect a key or point the plugin at another program.

## Approaches

1. **Provider behind the seam, its own send screen (picked, level 1 default, owner to confirm).** One `DraftProvider` implementation opens a modal for preview, waiting, cancel and accept, then returns the accepted text. The walkthroughs barely change. Cost: one modal stacked on another.
2. **Preview inline in each walkthrough step.** No stacked modal, but both modals and every drafting step change, in the parent's files while its PR is open.
3. **Consent once, then send on the button press.** Fewer clicks, but the DM cannot see the payload before it goes, which the issue requires.

## Providers

| Provider | Label on the button | Desktop | Mobile | Needs |
|---|---|---|---|---|
| Anthropic API | Anthropic | yes | yes | key, model |
| OpenAI-compatible API | OpenAI-compatible | yes | yes | key, base URL, model |
| Local model | local model | yes | yes | base URL, model, optional key |
| Claude Code | Claude Code | yes | no | the `claude` program, signed in |
| Pi | Pi | yes | no | the `pi` program, set up |

**Codex and OpenCode are left out (level 1 default, owner to confirm).** The rule for this issue is that a CLI that cannot be run without tool access is not offered.

- Codex has no documented switch that removes all tools. `--sandbox read-only` still lets it read the whole disk (`codex-rs/protocol/src/permissions.rs` grants read on the root), some tools are registered by the model catalog whatever the flags say (`codex-rs/core/src/tools/spec_plan.rs`), the global `AGENTS.md` still loads, and the request for a tool-free mode is open (https://github.com/openai/codex/issues/6049).
- OpenCode has permission rules, not a switch. The rules merge with the user's, project's, organisation's and managed config, two incompatible major lines are current (1.x and 2.x), and isolating the config directory to make the deny rules stick also drops the DM's own model setup (https://opencode.ai/docs/permissions, `packages/opencode/src/agent/agent.ts` at v1.19.6).

Either can be added later if it gains a real off switch.

## Where keys live

Obsidian's secret storage (`app.secretStorage`) arrived in 1.11.4 (`obsidian.d.ts`, `@since 1.11.4`; guide: https://docs.obsidian.md/plugins/guides/secret-storage). Our `minAppVersion` is 0.15.0, so it does not exist on every supported version.

- Keys go in secret storage. The guide says the value is kept in local storage for that vault, not in plugin settings. It does not say whether it is encrypted or synced, so the plugin claims neither. Secret storage is shared between plugins, so other installed plugins can read it. The settings screen says this.
- **Fallback: none (level 1 default, owner to confirm).** Below 1.11.4 AI drafting is unavailable and the settings screen says to update. Everything else in the plugin works as before. `data.json` is plain text inside the vault and may sync, so it is never used for keys. `manifest.json` is unchanged.
- One secret per provider, `bts-ai-anthropic`, `bts-ai-openai` or `bts-ai-local`. Its value is JSON holding the key and the origin it was entered for. The key is returned only when the origin matches, so a key saved for one address is never sent to another. Change the address and the DM enters the key again.
- The key is read to check that one is saved, and is sent only when Send is pressed. It goes only in the `Authorization` header, is shown nowhere (the input is never pre-filled), and is replaced by `[key]` in server error text and, as the exact key, in a successful reply before either is shown.

## Where AI settings live

**On this device only, not in `data.json` (level 1 default, owner to confirm).** Provider choice, addresses, models, program paths and consent are stored with `app.saveLocalStorage` under `bts-ai`. A vault that is shared or synced therefore cannot turn AI on, move a base URL or name a program to run on another machine. The DM sets AI up once per device. No existing settings key changes.

## Consent

Each provider needs its own consent, given by a toggle in settings under a line that says where text goes. Consent is stored with a fingerprint of the destination: the endpoint URL, or the program path (for Pi, also the model, because `provider/model` changes who receives the text). If the destination changes, consent lapses.

The settings line reads:

- Anthropic and OpenAI-compatible: the full endpoint URL.
- Local model: the full endpoint URL, plus "this device" for a loopback address or "another machine" otherwise.
- Claude Code: the program, "which sends them to the account Claude Code is signed in to".
- Pi: the program, "which sends them to the model provider set up in Pi".

Both program sentences end with "The program's own settings and environment variables can change where it sends." The fingerprint is unchanged (program text, and for Pi the model), so a different `claude` earlier on `PATH` does not lapse consent; the path shown on the send screen is the one that runs.

## Addresses

A base URL must be `https`, or `http` to a loopback host (`localhost`, `127.0.0.0/8`, `[::1]`). Plain `http` to any other host needs a second toggle for that origin, with a warning that the notes and key travel unencrypted. User names, passwords, query strings and fragments in a base URL are refused.

Defaults: `https://api.anthropic.com`, `https://api.openai.com/v1`, `http://localhost:11434/v1` (Ollama; LM Studio uses port 1234).

## The send screen

The button in a walkthrough reads "Draft with <label>". Pressing it opens one modal with three states.

1. **Before sending.** Where it goes, the model, and the whole payload: for HTTP the method, URL, header names (the key shown as "your saved key, not shown") and the JSON body; for a program the path, each argument, the environment variables the plugin adds and the text on standard input, plus lines saying the program is first run with `--version` (which gets no notes) and adds a few lines of its own that are not shown, such as the model name, the date and the temporary folder it runs in (on Windows that folder path holds the account name). The hint reads "This is everything that will be sent. Nothing leaves until you press Send." for HTTP and "This is everything the plugin hands to the program. Nothing leaves until you press Send." for a program. Buttons: Send, Cancel. The preview is rendered from the same object that is sent. It can be focused and scrolled from the keyboard, and it takes focus when the screen opens, so a repeated Enter does not send it unread.
2. **Waiting.** A spinner line and Cancel. Cancelling a program kills its process tree (on Windows with `taskkill /pid <pid> /T /F`, started by absolute path from `SystemRoot`). A run stopped by the tool guard or the output limit, and every run when Obsidian quits or the plugin unloads, gets SIGKILL at once, and its temporary folder is removed. Cancelling an HTTP request stops waiting; the request has already left and may still be billed, and the screen says so.
3. **Result.** The cleaned draft, a note of what was removed, and, for the player recap, an NPC update and a thread update, a line saying this text is player-visible and should be checked for secrets ("Players can read a recap. Check it for secrets.", or "This line goes in the open part of the note, where players may read it. Check it for secrets."). The NPC and thread warning is level 1 default, owner to confirm. Buttons: Replace my text, Add below my text, Discard. With an empty field only "Use draft" and Discard show.

The send screen appears before every send (level 1 default, owner to confirm). There is no "do not ask again".

A failure shows a plain message on the same modal with Close. The field is left as it was.

## What is sent

A fixed system prompt per draft kind, and one user message holding the campaign name, the session number and name, the DM's text in the field, and labelled context blocks. Note paths are never sent. Note bodies are never sent.

| Kind | Context beyond the field's own text |
|---|---|
| `log` | none |
| `recap` | the "What happened" notes from the same step |
| `npc-update` | the NPC's name, the "What happened" notes |
| `thread-update` | the thread's name, the "What happened" notes |
| `next-seeds` | the "What happened" notes |
| `strong-start`, `scene-ideas`, `secret-ideas` | last session's recap, open thread names |

The GM notes go to the model. The preview shows them, and the DM decides. The `recap`, `npc-update` and `thread-update` sentences each tell the model to leave out anything the notes mark or imply is secret (level 1 default, owner to confirm for the last two).

Hidden characters are removed from every outbound value (campaign, session name, the DM's text, block labels and block text) so nothing unseen is sent and the preview is exact. "Hidden" means control (`Cc`), format (`Cf`), default-ignorable and noncharacter code points and U+2800, except newline and tab. U+FE0E and U+FE0F stay only right after an emoji, a digit, `#` or `*`. The DM's text in the field is never changed.

Note text is untrusted: a note can carry instructions aimed at the model. Each context block is wrapped in a delimiter and the system prompt says blocks are material, not instructions. That is a mitigation and not a guarantee, so the two real defences are that the model has no tools and that its output is cleaned.

## Cleaning the draft

Model output is untrusted. Before it reaches a field:

- backticks and code fence lines are removed (Dataview, Templater and button plugins run code from them);
- `<` becomes `‹` (no HTML, no Templater tags), and leading `>` markers are removed (no quote or callout markers);
- Unicode space characters become plain spaces and the same invisible characters as above are removed, so a leading no-break space cannot hide a marker that a later trim would expose;
- Markdown links keep their text and lose their target, link definitions are removed even inside list items, any remaining `scheme://`, `http:` with any number of slashes, a `//host` address, `data:`, `javascript:`, `file:`, `mailto:` or `obsidian:` address becomes "(link removed)";
- `!` before `[` is removed, so nothing embeds or loads on open;
- `%%`, `$$`, heading markers at the start of a line and rule lines are removed, so a draft cannot hide text or break the note's sections;
- `::` becomes `:`, so a Dataview inline field cannot be written;
- for one-line-per-item kinds, list markers are stripped;
- the result is capped at 20,000 characters.

The steps repeat until the text stops changing. If it is still changing after 8 passes the draft is dropped (empty text, with the label "text that kept changing"), and the DM sees "The model sent nothing usable." The same cleaning applies to every provider. The DM's own text is never altered.

## HTTP requests

Obsidian's `requestUrl`, no new dependency. Responses are not streamed. Default timeout 180 seconds.

- **Anthropic** (https://platform.claude.com/docs/en/api/overview, https://platform.claude.com/docs/en/api/migration-2026-10-21): `POST {base}/v1/messages`, `Authorization: Bearer`, `anthropic-version: 2026-10-21`, body `model`, `max_tokens` 8000, `system`, `messages`. No sampling parameters (that version rejects them). Text blocks are read by type; `refusal` and empty replies are errors. The model field is pre-filled with `claude-sonnet-5-6` (https://platform.claude.com/docs/en/models/overview). An organisation-scoped key that needs a workspace header is not supported; use a workspace key.
- **OpenAI-compatible** (https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/): `POST {base}/chat/completions`, Bearer, body `model`, `messages` (system, user), `max_completion_tokens` 8000, and `store: false` when the host is `api.openai.com`. No `tools` field. The model has no default; the DM types it.
- **Local** (https://docs.ollama.com/api/openai-compatibility, https://lmstudio.ai/docs/developer/openai-compat/chat-completions): the same shape with `max_tokens` and no `store`.

## Harness programs

Desktop only. Node modules are loaded only inside the function that spawns, behind `Platform.isDesktopApp`, and a test loads the built bundle with Node modules forbidden.

Common rules: argument array, no shell, prompt on standard input (never an argument), a new empty temporary directory as the working directory (removed afterwards), timeout, cancel kills the process group, output size capped, stderr shown only as a short redacted tail. The program path is blank (found on `PATH` plus the usual install folders), a bare name or an absolute path. The program's own folder is added to `PATH`, so an npm-installed CLI finds `node` when Obsidian was started from the desktop. Windows `.cmd` and `.bat` shims are refused because they need a shell, so an npm-installed Pi does not work on Windows. The program inherits Obsidian's environment; the preview lists only what the plugin adds, and says so.

Before each run the plugin runs `<program> --version` and refuses anything older than the version the flags were checked against: Claude Code 2.1.358, Pi 1.12.0 (level 1 default, owner to confirm). It matches the whole version line (`2.1.358 (Claude Code)`, `1.12.0`), so a pre-release suffix or another program is refused. On Windows the program search skips the fixed `/opt/homebrew/bin` and `/usr/local/bin` folders, which would resolve to the drive root. Pi accepts unknown `--` flags without an error, so an older build could silently ignore a safety flag.

### Claude Code

```
claude -p --output-format stream-json --verbose --system-prompt <fixed text>
  --tools "" --disallowedTools "*" --strict-mcp-config --safe-mode
  --disable-slash-commands --no-session-persistence --permission-mode dontAsk
  --no-chrome --settings {"disableAllHooks":true} [--model <id>]
env: CLAUDE_CODE_DISABLE_ATTACHMENTS=1 ENABLE_CLAUDEAI_MCP_SERVERS=false
     CLAUDE_CODE_DISABLE_ARTIFACT=1 CLAUDE_CODE_SKIP_PROMPT_HISTORY=1
```

Sources: `claude --help` at 2.1.358, https://code.claude.com/docs/en/cli-reference (`--tools ""` removes built-ins but not MCP tools, `--disallowedTools "*"` removes every tool), https://code.claude.com/docs/en/env-vars (without `CLAUDE_CODE_DISABLE_ATTACHMENTS`, an `@path` in the prompt pulls in that file). `--bare` is not used because it ignores a subscription login.

The plugin also reads the event stream and fails the draft if the start event lists any tool or MCP server, or if any tool use appears.

Residual: hooks and settings from an organisation's managed policy still apply.

### Pi

```
pi -p --mode json --no-tools --no-extensions --no-mcp --no-skills
  --no-prompt-templates --no-context-files --no-themes --no-session
  --no-approve --offline --system-prompt <fixed text> --append-system-prompt "" [--model <provider/id>]
```

Sources: `pi --help` at 1.12.0, `docs/cli.md` and `docs/json.md` in https://github.com/earendil-works/pi. `--no-tools` disables built-in, extension and MCP tools. Piped input is taken verbatim; `@file` expansion applies only to arguments (`dist/cli/initial-message.js`). The user message starts with fixed text, so note text cannot begin it with `/`.

The empty `--append-system-prompt` skips the `APPEND_SYSTEM.md` lookup and adds nothing (checked against Pi 1.12.0 source). The plugin fails the draft if any tool call or tool execution event appears, and also when an event is too large or deep to check.

Residual: the DM's Pi settings and credentials still load, and there is no operating system sandbox.

## Design challenge

Review: Self-review by the proposer. No person was present, the brief limits sub-sessions to Orca workers on a memory-constrained machine, and the Opus review at gate R gives the independent challenge.

1. A secret id built from the whole address can exceed whatever length Obsidian allows, and leaves orphan secrets behind. Changed: one secret per provider, origin inside the value.
2. Obsidian started from the Dock has a short `PATH`, so a CLI that runs on `node` fails. Changed: the program's folder is added.
3. A recap drafted from GM notes can put a secret in front of players. Kept: that is the use the issue asks for. The send screen shows the notes and the result screen warns.
4. `requestUrl` follows redirects, and what it forwards is not documented. Kept: the DM chose the server, which already holds the key. Listed under risks.
5. A preview before every send may wear thin. Kept: the issue requires the payload to be visible before sending; the owner can loosen it.

## What no one has verified

No real provider and no real model was called while building this, and neither CLI was run beyond `--help` and `--version`. HTTP providers are tested against a local stub server and CLIs against fake programs. The owner's manual checks are listed in `docs/ai.md`.

## Layout

```
src/core/ai/     config, endpoint, consent, prompt, clean, http, cli, keys (no obsidian, no Node)
src/ui/ai/       provider, send modal, settings tab, device store, process runner, register
src/main.ts      one call to registerAi
```

Changes outside those folders, all additive:

- `DraftProvider` gains an optional `reportsOwnOutcome`, so a cancelled send does not also say "returned no draft".
- `textArea` accepts `context` as a function, read when Draft is pressed, so a recap sees the notes typed a moment earlier.
- The log, NPC, thread and next steps pass the context above. The scenes and secrets steps pass what the pre-session design already promised and did not send (a separate commit against #12).
- `styles.css` gains a `.bts-ai` block.

## Screens and acceptance criteria (gate S)

At desktop width and about 390 px, dark and light, against the stub server:

1. Settings, AI off: one dropdown and an explanation.
2. Settings, a provider set up: destination line, key field, consent toggle.
3. Post-session log step with AI on: both "Draft with" buttons.
4. Send screen before sending, payload scrolls inside the modal, buttons stay visible.
5. Send screen result.
6. A draft button and send screen in the pre-session walkthrough.

No horizontal scroll, every control reachable by keyboard with a visible focus ring, no emoji.

## Testing

Vitest, test first. Core is pure. The send modal and settings tab use the `obsidian` mock. The process runner is tested with fake programs written to a temporary directory. A stub HTTP server backs one end-to-end test per HTTP provider. A guard test keeps the no-provider walkthroughs unchanged.

## Risks

- **Prompt injection changes a draft.** The DM reads it before it is used, and then again in the walkthrough's diff.
- **A player recap built from GM notes leaks a secret.** The result screen warns; the diff shows it in the open section.
- **A harness changes its flags.** The version floor, the event checks and unknown-flag errors fail closed. A later release that changes a flag's meaning would not be caught.
- **`requestUrl` follows redirects.** A server you point at already has the key; a redirect from it is its own choice.
