// Chat Mood: redacted WhatsApp Web DOM dump for checking selectors. READ-ONLY.
// Paste into the WhatsApp Web tab's DevTools console with a chat open. The JSON is logged and
// copied to the clipboard. It contains structure only:
// - sender names become Name1, Name2… (the same person keeps the same alias in every field);
// - no message text is output;
// - every attribute value (data-plain-text, aria-label, title, data-app-text-template…) is reduced
//   to its shape (see `shape` below), except a few structural attributes (data-testid, role, dir,
//   data-icon, data-virtualized). No names, numbers, symbols or text survive.
(() => {
  const main = document.querySelector('#main');
  if (!main) return console.log('Open a chat first');
  const names = new Map();
  const alias = (n) => (n ? (names.has(n) || names.set(n, `Name${names.size + 1}`), names.get(n)) : null);
  const SAFE = new Set(['data-testid', 'role', 'dir', 'data-icon', 'data-virtualized']);
  // Keep only "@lid" and the characters @ { } < >. Digit runs become "9"; every other run
  // (letters, symbols, emoji, spaces) becomes "x": "@°•○● Sam Patel" → "@x", "{{123@lid}}" → "{{9@lid}}".
  const shape = (v) =>
    v
      .split('@lid')
      .map((part) => part.replace(/\p{N}+/gu, '9').replace(/[^9@{}<>]+/gu, 'x'))
      .join('@lid')
      .slice(0, 60);
  const attrs = (el) =>
    Object.fromEntries(
      [...el.attributes]
        .filter((a) => !['class', 'style'].includes(a.name))
        .map((a) => [a.name, SAFE.has(a.name) ? a.value : shape(a.value)]),
    );
  const notQuoted = (el) => !el.closest('[data-testid="quoted-message"]');
  const rows = [...main.querySelectorAll('[data-id][data-testid^="conv-msg-"]')]
    .slice(-60)
    .filter((r) => !r.querySelector('[data-virtualized="true"]'))
    .map((r) => {
      const bubble = r.querySelector('[data-testid="msg-container"]');
      const pre = [...r.querySelectorAll('[data-pre-plain-text^="["]')].find(notQuoted);
      const preName = pre?.getAttribute('data-pre-plain-text').match(/\]\s*(.*?)\s*:\s*$/)?.[1] ?? null;
      const body = [...r.querySelectorAll('[data-testid="selectable-text"]')].find(notQuoted);
      const mentions = [...(body?.querySelectorAll('[data-plain-text^="@"], [data-app-text-template*="@lid"]') ?? [])].map((s) => ({
        tag: s.tagName,
        attrs: attrs(s),
        isYou: /^@\s*you$/i.test((s.textContent || '').trim()),
      }));
      const q = r.querySelector('[data-testid="quoted-message"]');
      const qa = q?.querySelector('span[dir="auto"]:not([data-testid="selectable-text"])')?.textContent?.trim();
      return {
        bubble: !!bubble,
        media: !!bubble?.querySelector(
          'img:not(.emoji), video, audio, [data-testid*="image"], [data-testid*="video"], [data-testid*="audio"], [data-testid*="ptt"], [data-testid*="sticker"], [data-testid*="document"]',
        ),
        tail: r.querySelector('[data-testid="tail-out"]') ? 'out' : r.querySelector('[data-testid="tail-in"]') ? 'in' : null,
        ticks: !!r.querySelector('[data-testid="msg-meta"] svg title'),
        preName: alias(preName),
        textHasAt: /@/.test(body?.textContent || ''),
        mentions,
        quote: q ? { authorFound: !!qa, author: qa === 'You' ? 'You' : alias(qa) } : null,
      };
    });
  const out = JSON.stringify(
    { groupMarker: !!main.querySelector('[data-testid="group-chat-profile-picture"]'), senders: names.size, rows },
    null,
    1,
  );
  console.log(out);
  copy(out);
})();
