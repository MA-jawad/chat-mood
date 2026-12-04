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
- `src/lib/schemas.ts`: Zod schemas `Message` and `Card`
- `src/assets/tailwind.css`: Tailwind entry, injected into the badge's shadow root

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

Current phase: **0 (done, awaiting go-ahead for Phase 1)**
