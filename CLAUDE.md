# Chat Mood

## Goal
A Chrome/Edge MV3 browser extension. When I open a chat on WhatsApp Web, it shows a small badge at the top of that chat with an emoji and a one-line summary of how my last conversation with that person went.
Only I can see it. Everything runs locally on my laptop: no servers, no cloud, no network calls carrying chat data.

## Stack
- WXT + TypeScript (MV3, Chrome and Edge)
- React + Tailwind v4 (`@tailwindcss/vite`); the badge is rendered inside a Shadow DOM
- Zod for schemas (`src/lib/schemas.ts`)
- `chrome.storage.local` for storage
- Vitest for tests (`*.test.ts` next to the code, using `WxtVitest` + fake-browser)
- Dev machine: Windows + PowerShell

## Architecture
```
content script   per-site adapter: reads messages from the page, renders the badge
      │
      ▼
background SW    buffers messages, decides when to analyse, routes
      │
      ▼
offscreen doc    on-device AI (Phase 4)
      │
      ▼
card store       chrome.storage.local (Card objects only)
```

## Layout
- `src/entrypoints/`: WXT entrypoints (`whatsapp.content.ts`, `background.ts`, `popup/`, `offscreen/` (hosts the Prompt API), `eval/` (eval page, `eval.html`))
- `src/adapters/<site>/`: one adapter per site; **all DOM selectors for a site live in `src/adapters/<site>/selectors.ts`**
- `src/adapters/whatsapp/`: `selectors.ts` (all selectors), `parse.ts` (pure parsing, no DOM), `dom.ts` (read-only DOM reading + selector health check), `watcher.ts` (MutationObserver, chat switches, dedupe), `__fixtures__/` (fake-content HTML rebuilt from redacted dumps)
- `src/lib/schemas.ts`: Zod schemas `Message`, `Card`, `AnalysedUpTo`, `StoredCard`, `ChatInfo`
- `src/lib/config.ts`: tunables (session gap 3 h, buffer cap 300, count trigger 15, idle 2 min, min interval 30 s, summary ≤ 400 chars, backfill limits)
- `src/lib/protocol.ts`: Zod message protocol content ⇄ background (`chatOpened`, `newMessages`, `chatLeft`, `getChatStatus`, `deleteAllData`; `chatStatus` push)
- `src/lib/sessions.ts`: pure helpers: session split by gap, `isUnanalysed`, buffer merge + cap, backfill goal
- `src/lib/card-store.ts`: `card:<chatId>` → `StoredCard` in `chrome.storage.local`; `CardCache` (in-memory mirror for synchronous lookup)
- `src/lib/buffer-store.ts`: `buffer:<chatId>` (unanalysed messages) and `tabs` (tab → open chat) in `chrome.storage.session` (memory only, cleared on browser exit, not readable by content scripts)
- `src/lib/debug-db.ts`: Dexie/IndexedDB `chat-mood-debug` (raw messages + analysis runs), written only in debug mode
- `src/lib/export.ts`: debug export JSON
- `src/analysis/`: `analyzer.ts` (interface `analyze({contactName, previousCard, sessions}) → {emoji, mood, oneLiner, summary}`, language-agnostic), `stub-analyzer.ts` (Phase 3 heuristics, labelled `[stub]`)
- `src/ai/`: on-device AI. `prompt-api.ts` (LanguageModel typings + old/new API-name compat), `gemini-nano-analyzer.ts` (base session + clone per analysis, retry once, latency log), `prompt.ts` (system prompt, 3 synthetic few-shots, transcript format, JSON schema, Zod output), `moods.ts` (fixed mood list → emoji map; the model never picks emojis), `fit.ts` (drop oldest messages to fit the context window), `runner.ts`, `offscreen-protocol.ts`, `download.ts`, `eval.ts` + `eval-dataset.ts` (20 synthetic conversations: 16 one-to-one + 4 groups), `group-prompt.ts` + `group-analyzer.ts` (group chats), `testing/mock-language-model.ts`
- `src/background/`: `ai-host.ts` (offscreen document host, picks Gemini Nano when available else the stub), `chat-service.ts` (buffering, triggers, analysis, per-chat mutex), `triggers.ts` (pure decisions), `alarm-scheduler.ts` (`chrome.alarms`), `delete-all.ts`
- `src/content/`: `app.ts` (site-agnostic orchestrator: adapter events → background, backfill, badge), `backfill.ts` (history backfill scroller)
- `src/lib/mentions.ts`: @mention detection from message text against "my names" (settings)
- `src/lib/message-cache.ts`: in-memory per-chat dedupe by message id (never persisted)
- `src/lib/settings.ts`: `showBadge` (on), `readHistory` (on), `includeGroups` (on), `myNames` (""), `myLids` ([], learned), `debugMode` (off) in `chrome.storage.local` under `settings`
- `src/ui/badge/`: `view.ts` (badge states: loading, backfill, placeholder, card + pending count, error → display), `Badge.tsx` (React), `badge.css` (Tailwind, injected into a closed shadow root), `mount.tsx` (shadow host, synchronous render), `controller.ts` (state + re-mount + theme, site-agnostic)
- `src/entrypoints/popup/`: toolbar popup: four settings toggles, saved cards list, "Export debug data (JSON)", "Delete all Chat Mood data"

## Badge placement
The badge host `<chat-mood-badge>` is inserted in normal flow right after the chat header inside `#main`, aligned right. It pushes the message panel down by its own height instead of overlaying it, so it never covers the header buttons, the input, or messages. `BadgeMount.reserveSpace()` measures the next sibling and grows the host's bottom margin by any overlap (WhatsApp can pull the panel up under the header), re-checked on render, resize (ResizeObserver) and page mutations. Chat switches are detected synchronously in the MutationObserver callback and rendered with `flushSync`, so the previous chat's badge is never painted. If WhatsApp drops the host on re-render, it is re-inserted on the next mutation batch.
- `src/assets/tailwind.css`: Tailwind entry, injected into the badge's shadow root

## Storage and analysis (Phase 3)
- Raw messages live only in `chrome.storage.session` (`buffer:<chatId>`, deduped by id, capped at 300, removed once analysed) and, in debug mode only, in IndexedDB. `chrome.storage.local` holds only `settings` and `card:<chatId>` (`StoredCard` = Card + `analysedUpTo` {messageId, timestamp, idsAtTimestamp} + analyzer name).
- Card `summary` (≤ 400 chars) is the rolling memory passed to the next analysis together with the new messages grouped into sessions (gap > 3 h starts a new session).
- Triggers (only if messages newer than `analysedUpTo` exist): chat left, tab hidden or closed, 15 unanalysed messages, 2 min without new messages (alarm). At most once per 30 s per chat; earlier triggers are deferred to an alarm.
- Timestamps have minute precision, so "newer than analysedUpTo" = later timestamp, or same timestamp with an id not in `idsAtTimestamp`.
- Group chats (group-only avatar marker, or incoming sender names ≠ header name) get no badge and no analysis when "Include group chats" is off (default on since Phase 4b).

## On-device AI (Phase 4)
- Chrome's Prompt API (`LanguageModel`, Gemini Nano; extensions from Chrome 138). Per the Chrome docs it is exposed to windows/documents, **not to workers**, so the service worker can't call it: the background probes `LanguageModel` in its own scope at startup (logs the result) and otherwise runs analysis in an offscreen document (`offscreen` permission). Background ⇄ offscreen messages carry `target: 'chat-mood-offscreen'`.
- Current API names are `contextUsage`/`contextWindow`/`measureContextUsage`; older `inputUsage`/`inputQuota`/`measureInputUsage` are also handled. Extensions must pass both `topK` and `temperature` or neither (we use 0.2 / 3).
- Officially supported languages are en/ja/es/de/fr; Hinglish/Tenglish are romanised, so input/output are declared `en`. Output is always English.
- The model downloads only from a user click (popup "Download AI model"): `create()` needs user activation while `downloadable`.
- Analyzer selection per analysis: Gemini Nano if `available`, else the labelled stub. A failed AI analysis keeps the previous card and shows the error (no silent fallback to the stub). Previous summaries are passed as memory only to the analyzer that wrote them.
- `StoredCard` records `analyzer` and `model`; AI cards also have `confidence` and optional `openLoop`. "Re-analyse all stub cards" sets `needsReanalysis`; the content script then re-analyses from the messages on screen when that chat is open.
- Bundles contain no network APIs (modulepreload polyfill disabled); keep it that way.
- Build output is ASCII-only (`build.rolldownOptions.output.charset: 'ascii'` in `wxt.config.ts`; Vite 8 minifies with Rolldown/oxc, not esbuild). Chrome rejects a content script containing a Unicode noncharacter (e.g. U+FFFF) as "isn't UTF-8 encoded": that happened in 0.5.0 when Dexie (`String.fromCharCode(65535)`, folded to a raw U+FFFF by the minifier) got bundled into the content script. `npm run build` / `build:edge` now run `tools/check-output-encoding.mjs` afterwards (also in CI and release): fails on invalid UTF-8, BOM, lone surrogates or noncharacters. Keep Dexie out of the content script: shared feedback schemas live in `src/lib/feedback-schema.ts` (no storage code).

## Group chats (Phase 4b)
- Each incoming `Message` carries `senderName` (from `data-pre-plain-text`; carried forward to media bubbles of the same run). `quotesMe` = the quoted message's author label is "You" (`quotedAuthor` selector, English UI). `mentionsMe`: the adapter reads mention spans as `{name, lid}`; the content script (`detectMentions`) flags a mention as mine by learned lid first (`settings.myLids`, max 5), else when the normalised name (symbols/emoji stripped, lower-case) contains every word of one of my names (popup "Your name in group @mentions"). A name match with a lid stores that lid. Without mention spans it falls back to the text after "@". Raw `mentions` are stripped before messages go to the background.
- `GroupAnalyzer` (name `gemini-nano-group`): Gemini Nano with its own system prompt, JSON schema and synthetic few-shots: mood = overall group vibe, oneLiner = topic + anything that needs me, summary = topics + anyone upset/stressed, openLoop = questions/@mentions for me or replies I owe. Transcript lines are `[hh:mm] Name: [mentions you] [replying to you] text`; senders shown as phone numbers become "Unsaved contact N".
- Limits: newest 80 messages per analysis (older buffered ones are dropped), at most one analysis per group per 5 min, no history backfill for groups.

## Feedback and release (Phase 5)
- Badge 👍/👎 (expanded view). 👎 opens an inline form: correct mood (always set, preselected), "one-liner was wrong", optional corrected one-liner. Key/input events stop at the form so WhatsApp never sees them. `Card.rating` marks the card as rated.
- `submitFeedback` → background (`ChatService.submitFeedback`) → IndexedDB `chat-mood-feedback` (`src/lib/feedback.ts`). Records are anonymised **before** storing (`src/lib/anonymise.ts`): names → Me / Person1… / Group (whole names and their words), phones/emails/URLs masked; no chat id or contact name. Fields: card (mood, emoji, oneLiner, summary, openLoop, confidence, madeAt), analyzer, model, `promptVersion`, rating, correction, chat type, language tag (`src/lib/language.ts`, word-list heuristic).
- `PROMPT_VERSION` (`src/ai/prompt.ts`) is stored on every AI card and feedback record: **bump it whenever a system prompt, few-shot, transcript format or schema changes.**
- Conversation text is saved with feedback only while "Save anonymised conversation with feedback" is on: each analysis keeps `{names, anonymised input}` in `chrome.storage.session` (`context:<chatId>`, memory only) for feedback on that card.
- Popup: Stats (ratings, 👍 rate per mood/language/chat type), "Export feedback (JSON)" (`chat-mood-feedback/1`, random per-install tester id). Eval page: "Import feedback files" → combined stats, confusion table, per language / chat type / prompt version (`src/lib/feedback-stats.ts`). "Delete all" clears feedback too.
- Release: version in `package.json` (0.5.1; 0.5.0's zips were rejected by Chrome, see above). `npm run zip:all` → `.output/chat-mood-<v>-chrome.zip` / `-edge.zip`. `npm run check:network` (tools/check-no-network.mjs) fails if a bundle contains a network API. CI (`.github/workflows/ci.yml`): typecheck, tests, both builds, encoding check, network check on every push/PR. Release (`release.yml`): tag `v<version>` (must match package.json) → zips attached to a GitHub Release. Tester instructions: `TESTERS.md`.

## History backfill
The first time a chat with no card (and no earlier backfill) opens, and "Read history on first open" is on, the content script scrolls the message panel up until 2 sessions back, 80 messages, or 7 days (or chat start / 45 s timeout), then restores the scroll position exactly (bottom, or the same message at the same offset). The badge shows "📖 Reading history…". It stops immediately on user wheel/touch/key/pointer input, chat switch, or tab hide, and then does not restore (the user has taken over). Messages read meanwhile are held and sent in one `chatOpened`.

## WhatsApp Web DOM facts (verified 2026-12-05 from redacted dumps)
- Class names are generated (`x1n2onr6`…) and unstable: select on `data-testid`, roles and `data-*` only.
- Message rows: `[data-id][data-testid^="conv-msg-"]`; `data-id` is a bare hex message id (`3EB0…` 22 chars, `AC…` 32 chars). It does **not** contain the chat JID or a fromMe flag (the old `true_jid_id` format is handled only as a fallback).
- `.message-in` / `.message-out` and `data-icon` on ticks are gone. Sender signals: `tail-out`/`tail-in` (first bubble of a run only), delivery-tick `<svg><title>wds-ic-read</title>` in `msg-meta` (outgoing only), `data-pre-plain-text` name vs header name, bubble alignment.
- Rows are virtualized: off-screen rows keep `data-id` but render `<div data-virtualized="true"><div/></div>`. Only rendered rows can be read.
- `data-pre-plain-text` = `[h:mm am, d/mm/yyyy] Name: ` on the bubble's `.copyable-text`; list items inside a message reuse the attribute with `"1. "`.
- Groups (verified 2026-12-06): every text bubble carries `data-pre-plain-text` with that sender's name (4 senders checked); the first bubble of each run has `tail-in`; there is no `aria-label="Name:"` sender label in groups, so bubbles without `data-pre-plain-text` take the sender of their run. @mention spans (verified 2026-12-06) carry `data-plain-text` = "@" + display name (may include decorative symbols/emoji) and `data-app-text-template` = `<id>@lid`. Quoted replies in groups are not yet verified in a dump.
- No chat JID anywhere in the DOM (header, sidebar). `chatId` = `wa:name:<hash of normalized contact name>`.
- To re-verify selectors, use `tools/redacted-dump.js` (paste into the WhatsApp tab's console): structure only, names aliased, every non-structural attribute value reduced to its shape. Never paste raw chat HTML.

## Rules
- **Read-only on chat sites.** Never send, click, type into, or modify anything on the page. The only DOM change allowed is mounting our own Shadow DOM badge host. **The single exception** is history backfill (see above): scrolling the message panel's `scrollTop` and restoring it. Nothing else may ever change the page.
- **No message text or names in console logs** unless Debug mode is on: normal logs show chat ids, counts and status only (`[Chat Mood]` prefix).
- **Never save raw messages to disk**, except in a debug mode that is OFF by default. Only `Card`s (and settings) are persisted in `chrome.storage.local`; unanalysed messages stay in `chrome.storage.session` (memory).
- Keep each site's DOM selectors in one file: `src/adapters/<site>/selectors.ts`.
- Add manifest permissions only when a phase needs them.
- Work one phase at a time. Stop after each phase and wait for the user.
- Use git, with a small commit after each working step.

## Commands (PowerShell)
- `npm run build` builds Chrome into `.output/chrome-mv3`
- `npm run build:edge` builds Edge into `.output/edge-mv3`
- `npm run dev` / `npm run dev:edge` watch and rebuild (no browser auto-launch: `webExt.disabled: true`)
- `npm test` runs Vitest
- `npm run typecheck` runs `tsc --noEmit`
- `npm run zip:all` builds the Chrome and Edge zips; `npm run check:network` checks the builds for network APIs; `npm run check:encoding` checks every built file is Chrome-valid UTF-8 (runs automatically after `build`)

The browser is never auto-launched. Load `.output/<browser>-mv3` manually via "Load unpacked".

## Phase plan
0. **Setup**: WXT scaffold, Zod schemas, hello-world WhatsApp content script, this file.
1. **Read WhatsApp messages**: adapter that detects the open chat and extracts `Message`s (read-only).
2. **Show badge**: React + Tailwind badge in Shadow DOM at the top of the open chat.
3. **Buffer + storage**: background SW buffers messages, decides when to analyse, and stores `Card`s in `chrome.storage.local`.
4. **On-device AI**: Chrome Gemini Nano Prompt API in an offscreen document; fallback WebLLM.
5. **Evaluation with testers**
6. **Telegram + Gmail** adapters (6a Telegram: paused; 6b Gmail)
7. **Own distilled models**
8. **Package and share**

Phase 1 verified on live WhatsApp Web on 2026-12-05 (sender, dates, media, chat switching, no health warnings).
Phase 2 verified on live WhatsApp Web (position, placeholder, expand/collapse, nothing blocked, chat switching, popup toggle). Follow-up fix: the badge reserves space so the message panel always starts fully below it.

Phase 3 verified on live WhatsApp Web (history backfill, cards, N new, groups hidden, privacy check: `chrome.storage.local` holds only `settings` + `card:*`, no message text). Console times stay 24-hour.

Phase 4 verified on live WhatsApp Web (real Gemini Nano cards with correct emojis; understands English + Telugu/Tenglish chats).

Phase 4b (group chats) verified on live WhatsApp Web (sender names, @mentions by name and learned lid, follow-ups for questions to me, group limits, eval, privacy check).

Phase 5 tooling verified live on v0.5.1 (ratings, feedback-form key isolation, stats, conversation toggle off/on, names in message text masked, export clean, eval import, delete all). Tester rollout ongoing.

Phase 6a (Telegram Web A, web.telegram.org/a/) is **paused**: no Telegram test data (no 1:1 chats to dump). `tools/redacted-dump-telegram.js` (+ leak test) is ready for when it resumes; no Telegram selectors were written.

Current phase: **6b (Gmail adapter, mail.google.com)**: waiting for redacted Gmail DOM dumps before writing selectors.
