<!-- diataxis: how-to -->
# Draft with a model (optional)

Both walkthroughs can ask a model to turn your rough notes into a recap, a thread update, an NPC update or a few scene ideas. It is off until you turn it on. With it off, nothing in the plugin changes and nothing leaves your device. The design is `docs/superpowers/specs/2026-12-31-ai-optional-design.md`.

A draft only fills a field you can still edit. The model never writes a note, and nothing is sent until you press **Send** on a screen that shows the whole request.

## Turn it on

You need Obsidian 1.11.4 or later. Below that the settings screen says to update and everything else works as before.

1. Open Settings, then Community plugins, then **Behind the Screen**.
2. Under **Optional AI**, pick a provider in **AI drafting**.
3. Fill in the fields for that provider (below).
4. Read the line that says where your notes go, then switch on **Send my notes there**. Without it no Draft button appears.

| Provider | Needs | Works on a phone |
|---|---|---|
| Anthropic API | A key and a model name. The model starts as `claude-sonnet-5-6`. | Yes |
| OpenAI-compatible API | A key, a base URL and a model name. | Yes |
| Local model | A base URL and a model name. A key is optional. | Yes, if the model is reachable from the phone |
| Claude Code | The `claude` program, signed in. | No |
| Pi | The `pi` program, set up. | No |

Default addresses are `https://api.anthropic.com`, `https://api.openai.com/v1` and `http://localhost:11434/v1` (Ollama; LM Studio uses port 1234).

### Addresses

A base URL must start with `https`, or with `http` for this device (`localhost`, `127.0.0.1` or `[::1]`). Plain `http` to any other machine needs the **Allow unencrypted connection** switch, because your notes and key would travel unencrypted. A base URL cannot hold a user name, a password, a query or a fragment.

### Keys

Paste the key into **API key** and press **Save key**. The field is never filled in again and the key is never shown. A saved key belongs to the address it was saved for. If you change the address, enter the key again; the old one is not sent to the new address. **Remove key** clears it.

One risk to know about: if the server you chose answers a request with a redirect to another host, or to plain `http`, Obsidian's request function may follow it, and your notes and key could go to that address, which the send screen never showed. The send screen shows the address you set, not where a redirect leads. Only point the plugin at servers you trust.

### Claude Code and Pi

Leave **Program** blank to find `claude` or `pi` on your path and in the usual install folders, or give a name or a full path. Before every run the plugin asks the program for its version and refuses anything older than the version the safety flags were checked against (Claude Code 2.1.358, Pi 1.12.0). It accepts only the program's exact version line (`2.1.358 (Claude Code)` or `1.12.0`), so a pre-release or a different program is refused. That first run uses `--version` and gets no notes. On Windows the plugin does not search folders at the drive root, only your path and your own `.local/bin`.

The program's own settings and environment variables can change where it sends your notes, so the line on the settings screen names the program, not the final host. The send screen shows everything the plugin hands to the program. The program also adds a few lines of its own that are not shown, such as the model name, the date and the temporary folder it runs in (on Windows that folder path holds the account name). Windows `.cmd` and `.bat` files are refused because they need a shell, so a Pi installed with npm does not work on Windows.

For Pi, **Model** is optional and is written `provider/model`. Changing it changes who receives your notes, so consent lapses.

## Draft a field

1. Open a walkthrough and go to a step with a text box, for example **Log and recap**.
2. Type rough notes, or leave the box empty.
3. Press **Draft with** and the provider's name.
4. Read the request. It shows where it goes, the model and everything that will be sent. Press **Send**, or **Cancel** to stop with nothing sent.
5. Read the draft. Press **Replace my text**, **Add below my text** or **Discard**. With an empty box the choices are **Use draft** and **Discard**.

The send screen appears before every send. There is no "do not ask again".

A player recap is player-visible, so the result screen reminds you to check it for secrets. An NPC update or thread update is added to the open part of the note, where players may also read it, so the result screen warns for those too. Your GM notes go to the model so it can write the recap, and the request shows them.

Cancelling an API request stops waiting, but the request has already left and may still be billed. Cancelling a program stops it and everything it started. Quitting Obsidian while a program runs stops it at once and removes its temporary folder.

## What is sent

One fixed instruction per kind of draft, then the campaign name, the session number and name, the text in the box, and a few labelled blocks.

| Draft | Also sent |
|---|---|
| Log | Nothing else. |
| Player recap | What you wrote under "What happened". |
| NPC update | The NPC's name and "What happened". |
| Thread update | The thread's name and "What happened". |
| Seeds for next time | "What happened". |
| Strong start, scenes, secrets | Last session's recap and the names of open threads. |

Note paths are never sent. The only text copied out of a note is last session's recap.

Your notes can hold text aimed at the model. The instruction tells the model that blocks are material, not orders, but that is a mitigation. The two real defences are that the model gets no tools and that its answer is cleaned before it reaches the box: code formatting, HTML and template tags, links, embeds, headings and hidden text are removed, and the result is capped at 20,000 characters. Your own text in the box is never changed, but hidden characters (control characters, zero-width and direction marks, tag characters and other invisible code points) are removed from everything before it is sent, so the request you read is exactly what leaves. The same characters are removed from replies.

## Where settings and keys live

- Provider choice, addresses, models, program paths and consent live on this device only (Obsidian's local storage under `bts-ai`). They are not in `data.json`. A shared or synced vault cannot turn AI on or point the plugin at another address or program. You set it up once per device.
- Keys live in Obsidian's secret storage. Other installed plugins can read saved secrets. This plugin does not claim they are encrypted or that they do not sync, because Obsidian's guide does not say.
- The key is read to check that one is saved, and is sent only when you press Send, in the `Authorization` header and nowhere else. It is removed from any error text and from a reply before they are shown.

## Left out on purpose

Codex and OpenCode are not offered. This feature only runs a program that can be started with no tools, and neither has a documented switch that removes them. Either can be added later if it gains one. The reasons are in the design document.

## Try it without a provider

A local stub answers in both API shapes with a fixed invented draft. It listens on this device only and logs each request's path and whether an Authorization header was present, never its value.

1. In a terminal, from the repository root, run `node scripts/ai-stub-server.mjs --port 8787`. Add `--delay 3000` to see the waiting screen.
2. In Settings, choose **Anthropic API**, set **Base URL** to `http://127.0.0.1:8787`, keep the model, type `not-a-real-key` into **API key** and press **Save key**.
3. Switch on **Send my notes there** and draft a field.

For the OpenAI shape choose **Local model** with **Base URL** `http://127.0.0.1:8787/v1` and any model name.

## Checks no one has run yet

No real provider, key, model or harness program was used while building this. Everything was tested against a stub server and fake programs. These checks need you. Never put a real key in a command; type it into the settings screen.

1. Anthropic. In **AI drafting** choose **Anthropic API**. Type your key into **API key** and press **Save key**. Switch on **Send my notes there**. Run **Behind the Screen: Run post-session walkthrough**, go to **Log and recap**, type one line, press **Draft with Anthropic**, and read the request. Confirm the body has no `tools` field and the key is not shown. Press **Send** and confirm a plain-text draft comes back and your provider's dashboard shows one request.
2. OpenAI-compatible. Choose **OpenAI-compatible API**, keep the base URL, type a model name you have access to, save a key, switch on consent and repeat the draft from step 1. Confirm the body has `store` set to `false` and no `tools` field.
3. Ollama. In a terminal run `ollama serve`, then in a second one `ollama pull llama3.2`. Choose **Local model**, keep `http://localhost:11434/v1`, type `llama3.2` as the model, switch on consent and draft. Repeat for LM Studio with its server running and the base URL `http://localhost:1234/v1`.
4. Claude Code. Run `claude --version` and confirm it prints `2.1.358 (Claude Code)` or a later version. Then run this in a terminal. It uses your signed-in account and spends a few tokens.

   ```
   cd "$(mktemp -d)" && printf 'Say hello in five words.' | CLAUDE_CODE_DISABLE_ATTACHMENTS=1 ENABLE_CLAUDEAI_MCP_SERVERS=false CLAUDE_CODE_DISABLE_ARTIFACT=1 CLAUDE_CODE_SKIP_PROMPT_HISTORY=1 claude -p --output-format stream-json --verbose --system-prompt 'Reply in plain text.' --tools "" --disallowedTools "*" --strict-mcp-config --safe-mode --disable-slash-commands --no-session-persistence --permission-mode dontAsk --no-chrome --settings '{"disableAllHooks":true}' | head -n 1
   ```

   Confirm the line has `"tools":[]` and `"mcp_servers":[]`. If either lists anything, stop and do not turn Claude Code on. Then choose **Claude Code** in the settings, leave **Program** blank, switch on consent, draft a field and confirm a draft comes back.
5. Pi. Run `pi --version` and confirm 1.12.0 or later. Then run this and confirm it prints `0`. It uses the model set up in Pi.

   ```
   cd "$(mktemp -d)" && printf 'Say hello in five words.' | pi -p --mode json --no-tools --no-extensions --no-mcp --no-skills --no-prompt-templates --no-context-files --no-themes --no-session --no-approve --offline --system-prompt 'Reply in plain text.' --append-system-prompt '' | grep -c -E 'tool_execution_|toolcall_|toolCall'
   ```

   Then choose **Pi** in the settings, switch on consent, draft a field and confirm a draft comes back.
6. A phone. Install the built plugin in a vault on a phone. Open Settings, then Behind the Screen, and confirm **AI drafting** lists no Claude Code and no Pi. Choose **Anthropic API**, type the key on the phone, switch on consent, and draft a field. Keys and consent do not carry over from the computer, so this also checks that.
7. A second synced device. With sync on, set up AI on the first device. Open the same vault on the second device and confirm **AI drafting** is **Off** and no Draft button shows. On the first device run `grep -c "bts-ai" "<vault>/.obsidian/plugins/behind-the-screen/data.json"` with your vault's folder in place of `<vault>` and confirm it prints `0`.
