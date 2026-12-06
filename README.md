# Chat Mood

A private browser extension for Chrome (and Edge) that adds a small badge to the top of a chat on **WhatsApp Web**. The badge shows an emoji and a one-line reminder of how your last conversation with that person went, so you don't misjudge the tone next time. Example: *😫 Ravi was stressed about results; you reassured him.*

Click the badge to see a short summary, any open follow-up ("Follow up: send the notes"), and a **Re-analyse** button.

Only you see the badge. All analysis runs **on your own computer** with Chrome's built-in Gemini Nano model.

## Privacy design

- **On-device AI.** Analysis uses Chrome's built-in [Prompt API](https://developer.chrome.com/docs/ai/prompt-api) (Gemini Nano), running locally in an offscreen extension page. There are no servers and no cloud APIs.
- **No network calls.** The extension never sends chat data anywhere. The production bundles contain no `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or `EventSource` code. Keep it that way.
- **Read-only on the chat page.** It never sends, clicks, types into or changes anything on WhatsApp Web. The only DOM change is mounting its own badge, inside a closed Shadow DOM. The one exception: the first time a chat is opened, it scrolls the message list up to read recent history, then puts the scroll position back exactly. You can turn this off in the popup, and it stops as soon as you touch the page.
- **What is stored:**

  | Where | What | Lifetime |
  |---|---|---|
  | `chrome.storage.local` | `settings`, and one **card** per chat: mood, emoji, one-liner, summary (≤ 400 chars), open loop, confidence, analyzer/model name, and a marker of the last analysed message (id + timestamp) | Until you click "Delete all Chat Mood data" or uninstall |
  | `chrome.storage.session` | Messages not yet analysed (max 300 per chat), deleted once analysed | In memory only, cleared when the browser closes |
  | IndexedDB `chat-mood-debug` | Raw messages and analysis runs | **Only in debug mode, which is OFF by default** |

  | IndexedDB `chat-mood-feedback` | Your 👍/👎 ratings, **anonymised before saving**: card text with names replaced (Me / Person1… / Group) and phone numbers, emails and URLs masked; mood, correction, language tag, chat type, analyzer, model, prompt version. The analysed conversation (anonymised the same way) only if you turn on "Save anonymised conversation with feedback" | Until "Delete all" or uninstall |

  Raw message text is never written to disk unless you turn debug mode on.
- **Feedback leaves your device only if you export it** (popup → "Export feedback (JSON)") and send the file yourself.
- **Chat ids are hashes.** WhatsApp Web doesn't expose phone numbers, so a chat is identified by a hash of the contact's display name.
- **Group chats** get a card too: the group's overall vibe, what it's talking about, and anything that needs you (questions, @mentions of you, replies to your messages). Members shown as phone numbers reach the model as "Unsaved contact N". Groups use only the newest 80 messages, at most once every 5 minutes, and never scroll back through history. Turn them off with "Include group chats".
- **Your name for @mentions** (popup) and the WhatsApp ids learned from mentions of you are stored in `settings` on this device only.

## Requirements

- **Chrome desktop 138 or newer** (Windows, macOS, Linux or ChromeOS Chromebook Plus) with Gemini Nano available. Check `chrome://on-device-internals`.
- **About 22 GB free disk space** on the Chrome profile's drive (Chrome removes the model if free space drops below about 10 GB).
- **GPU with more than 4 GB VRAM**, or 16 GB RAM and 4+ CPU cores.
- The model downloads once (a few GB) when you click **Download AI model** in the popup.
- Edge loads the extension, but its on-device model support may differ.
- If the model is unavailable, the popup shows why and Chat Mood falls back to simple keyword heuristics. These cards are labelled `[stub]`.

Gemini Nano officially supports English, Japanese, Spanish, German and French. In live testing it understood English and romanised Telugu-English (Tenglish) chats; Hinglish is covered by the eval page. Output is always in English.

## Testers

Non-developers: see **[TESTERS.md](TESTERS.md)** for installing a release zip, rating cards and sending feedback.

## Developer setup

Requires Node.js 20+.

```powershell
git clone https://github.com/<you>/chat-mood.git
cd chat-mood
npm install          # also runs `wxt prepare`
npm run build        # Chrome build → .output/chrome-mv3
npm run build:edge   # Edge build   → .output/edge-mv3
```

Load it into Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick `.output/chrome-mv3`.
3. Open the Chat Mood popup. Under **AI status**, click **Download AI model** and keep the popup open until it says *Ready*.
4. Open [WhatsApp Web](https://web.whatsapp.com) and open a 1:1 chat.

After rebuilding, click the reload icon on `chrome://extensions` and reload the WhatsApp tab.

Other commands:

| Command | What it does |
|---|---|
| `npm run dev` / `npm run dev:edge` | Watch and rebuild. It never opens a browser; load the unpacked build yourself. |
| `npm test` | Run the unit tests (Vitest; the Prompt API is mocked) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run zip:all` | Chrome and Edge zips in `.output/` |
| `npm run check:network` | Fail if a built bundle contains a network API |
| `npm run check:encoding` | Fail if a built file isn't valid UTF-8 for Chrome (also runs after every build) |

**Releases:** bump `version` in `package.json`, commit, then push a tag `v<version>`. GitHub Actions builds both zips and attaches them to a GitHub Release. CI runs typecheck, tests, both builds, the encoding check and the network check on every push and pull request.

**Eval page:** in the popup, click **Open eval page** (or open `chrome-extension://<id>/eval.html`) and then **Run eval**. It runs 20 built-in synthetic conversations (16 one-to-one, 4 groups; English, Hinglish, Tenglish) through the on-device model and shows accuracy and latency.

### Project layout

```
src/
  adapters/whatsapp/   selectors.ts (all WhatsApp DOM selectors), parsing, read-only DOM reader, watcher
  content/             site-agnostic orchestrator + history backfill
  background/          message buffer, analysis triggers, card store, offscreen AI host
  ai/                  Gemini Nano analyzer, prompt + few-shots, JSON schema, eval dataset
  analysis/            Analyzer interface + stub heuristics
  ui/badge/            React badge rendered in a closed Shadow DOM
  entrypoints/         content script, background, popup, offscreen document, eval page
  lib/                 Zod schemas, config, storage helpers
```

`CLAUDE.md` has the detailed design notes and rules.

### Test data

All fixtures, few-shot examples and eval conversations are **synthetic**. Never commit real chat HTML, debug exports or screenshots of real chats. To check WhatsApp's DOM structure, use a redacted DOM dump: structure only, with text replaced by placeholders.

## Roadmap

| Phase | | Status |
|---|---|---|
| 0 | Setup: WXT scaffold, schemas, hello-world content script | ✅ |
| 1 | Read WhatsApp messages (read-only adapter) | ✅ |
| 2 | Badge in Shadow DOM at the top of the chat | ✅ |
| 3 | Buffer, analysis triggers, card storage, history backfill | ✅ |
| 4 | On-device AI with Gemini Nano (Prompt API in an offscreen document) | ✅ |
| 4b | Group chats: group vibe, @mentions and replies to you, follow-ups | ✅ |
| 5 | Evaluation with testers: 👍/👎 feedback, stats, anonymised export, release zips (0.5.1) | ✅ tooling (testing ongoing) |
| 6 | Telegram and Gmail adapters | |
| 7 | Own distilled models (e.g. a WebLLM fallback) | |
| 8 | Package and share | |
