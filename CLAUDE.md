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
- `src/entrypoints/`: WXT entrypoints (`whatsapp.content.ts`, later `background.ts` and `offscreen/`)
- `src/adapters/<site>/`: one adapter per site; **all DOM selectors for a site live in `src/adapters/<site>/selectors.ts`**
- `src/adapters/whatsapp/`: `selectors.ts` (all selectors), `parse.ts` (pure parsing, no DOM), `dom.ts` (read-only DOM reading + selector health check), `watcher.ts` (MutationObserver, chat switches, dedupe), `__fixtures__/` (fake-content HTML rebuilt from redacted dumps)
- `src/lib/schemas.ts`: Zod schemas `Message` and `Card`
- `src/lib/message-cache.ts`: in-memory per-chat dedupe by message id (never persisted)
- `src/lib/settings.ts`: `showBadge` (default on) and `debugMode` (default off) in `chrome.storage.local` under `settings`
- `src/ui/badge/`: `view.ts` (badge states: loading, placeholder, card, error → display), `Badge.tsx` (React), `badge.css` (Tailwind, injected into a closed shadow root), `mount.tsx` (shadow host, synchronous render), `controller.ts` (state + re-mount + theme, site-agnostic)
- `src/entrypoints/popup/`: toolbar popup with the two settings toggles

## Badge placement
The badge host `<chat-mood-badge>` is inserted in normal flow right after the chat header inside `#main`, aligned right. It pushes the message panel down by its own height instead of overlaying it, so it never covers the header buttons, the input, or messages. `BadgeMount.reserveSpace()` measures the next sibling and grows the host's bottom margin by any overlap (WhatsApp can pull the panel up under the header), re-checked on render, resize (ResizeObserver) and page mutations. Chat switches are detected synchronously in the MutationObserver callback and rendered with `flushSync`, so the previous chat's badge is never painted. If WhatsApp drops the host on re-render, it is re-inserted on the next mutation batch.
- `src/assets/tailwind.css`: Tailwind entry, injected into the badge's shadow root

## WhatsApp Web DOM facts (verified 2026-12-05 from redacted dumps)
- Class names are generated (`x1n2onr6`…) and unstable: select on `data-testid`, roles and `data-*` only.
- Message rows: `[data-id][data-testid^="conv-msg-"]`; `data-id` is a bare hex message id (`3EB0…` 22 chars, `AC…` 32 chars). It does **not** contain the chat JID or a fromMe flag (the old `true_jid_id` format is handled only as a fallback).
- `.message-in` / `.message-out` and `data-icon` on ticks are gone. Sender signals: `tail-out`/`tail-in` (first bubble of a run only), delivery-tick `<svg><title>wds-ic-read</title>` in `msg-meta` (outgoing only), `data-pre-plain-text` name vs header name, bubble alignment.
- Rows are virtualized: off-screen rows keep `data-id` but render `<div data-virtualized="true"><div/></div>`. Only rendered rows can be read.
- `data-pre-plain-text` = `[h:mm am, d/mm/yyyy] Name: ` on the bubble's `.copyable-text`; list items inside a message reuse the attribute with `"1. "`.
- No chat JID anywhere in the DOM (header, sidebar). `chatId` = `wa:name:<hash of normalized contact name>`.
- To re-verify selectors, use a redacted DOM-dump console snippet (structure only, text replaced by placeholders). Never paste raw chat HTML.

## Rules
- **Read-only on chat sites.** Never send, click, type into, or modify anything on the page. The only DOM change allowed is mounting our own Shadow DOM badge host.
- **Never save raw messages to disk**, except in a debug mode that is OFF by default. Only `Card`s are persisted.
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

The browser is never auto-launched. Load `.output/<browser>-mv3` manually via "Load unpacked".

## Phase plan
0. **Setup**: WXT scaffold, Zod schemas, hello-world WhatsApp content script, this file.
1. **Read WhatsApp messages**: adapter that detects the open chat and extracts `Message`s (read-only).
2. **Show badge**: React + Tailwind badge in Shadow DOM at the top of the open chat.
3. **Buffer + storage**: background SW buffers messages, decides when to analyse, and stores `Card`s in `chrome.storage.local`.
4. **On-device AI**: Chrome Gemini Nano Prompt API in an offscreen document; fallback WebLLM.
5. **Evaluation with testers**
6. **Telegram + Gmail** adapters
7. **Own distilled models**
8. **Package and share**

Phase 1 verified on live WhatsApp Web on 2026-12-05 (sender, dates, media, chat switching, no health warnings).
Phase 2 verified on live WhatsApp Web (position, placeholder, expand/collapse, nothing blocked, chat switching, popup toggle). Follow-up fix: the badge reserves space so the message panel always starts fully below it.

Current phase: **3 (in progress)**
