// Chat Mood: redacted Telegram Web A (web.telegram.org/a/) DOM dump for writing selectors. READ-ONLY.
// Paste into the Telegram Web tab's DevTools console with a chat open. The JSON is logged and
// copied to the clipboard. It contains structure only:
// - tags, class names (digits → 9), roles and a few enum-like attributes (data-entity-type…);
// - every other attribute value (ids, hrefs, titles, aria-labels, data-*…) reduced to its shape:
//   digit runs → 9, any other run → x ("message-12345" → "x9", "#-1001234" → "#-9");
// - every text is replaced by a token ‹t1›, ‹t2›… (the same text gets the same token, so you can
//   see that a sender name repeats without seeing it). Only times ("14:32", "2:05 PM") and date
//   words (Today, Yesterday, weekdays, months) and the word "You" are kept, with digits as 9;
// - text starting with "@" shows as "@‹tN›" (a mention or username, content hidden).
// No names, usernames, phone numbers, message text or ids survive.
(() => {
  const MAX_DEPTH = 14;
  const MAX_CHILDREN = 14;
  const LAST_MESSAGES = 18;

  // Values kept as-is only for these attributes (enums / structure, never user data).
  const KEEP = new Set(['role', 'dir', 'type', 'data-entity-type', 'data-testid', 'contenteditable', 'aria-hidden', 'data-tab']);
  const shape = (v) => String(v).replace(/\p{N}+/gu, '9').replace(/[^9@#\-{}<>:/.]+/gu, 'x').slice(0, 40);
  const cls = (v) => String(v).replace(/\d+/g, '9').slice(0, 200);

  const WORDS = new Set(
    'today yesterday monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec am pm edited you'.split(' '),
  );
  const tokens = new Map();
  const redactText = (t) => {
    const text = t.replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (/^\d{1,2}[:.]\d{2}(\s?[ap]\.?m\.?)?$/i.test(text)) return text.replace(/\d/g, '9'); // a time
    const words = text.toLowerCase().split(/[\s,.:]+/).filter(Boolean);
    if (words.length && words.every((w) => WORDS.has(w) || /^\d+$/.test(w))) return text.replace(/\d/g, '9'); // a date
    if (!tokens.has(text)) tokens.set(text, `‹t${tokens.size + 1}›`);
    return (text.startsWith('@') ? '@' : '') + tokens.get(text);
  };

  const attrs = (el) => {
    const out = {};
    for (const a of el.attributes) {
      if (a.name === 'style') continue;
      if (a.name === 'class') out.class = cls(a.value);
      else if (a.name === 'id') out.id = shape(a.value);
      else out[a.name] = KEEP.has(a.name) ? a.value.slice(0, 40) : shape(a.value);
    }
    return out;
  };

  const skeleton = (node, depth = 0) => {
    if (node.nodeType === 3) return redactText(node.nodeValue || '');
    if (node.nodeType !== 1) return null;
    const el = node;
    const tag = el.tagName.toLowerCase();
    const out = { tag, ...attrs(el) };
    if (tag === 'img' || tag === 'video' || tag === 'canvas' || tag === 'svg') return out; // media: structure only
    if (depth >= MAX_DEPTH) {
      out.more = '…';
      return out;
    }
    const kids = [...el.childNodes].map((c) => skeleton(c, depth + 1)).filter((c) => c !== null);
    if (kids.length > MAX_CHILDREN) out.children = [...kids.slice(0, MAX_CHILDREN), `…+${kids.length - MAX_CHILDREN}`];
    else if (kids.length) out.children = kids;
    return out;
  };

  const count = (sel) => {
    try {
      return document.querySelectorAll(sel).length;
    } catch {
      return 'bad selector';
    }
  };

  // Candidate selectors, only counted: helps me see which exist without guessing.
  const probes = [
    '#MiddleColumn', '.MiddleHeader', '.ChatInfo', '.fullName', '.MessageList', '.messages-container',
    '.message-date-group', '.sticky-date', '.Message', '.Message.own', '[data-message-id]', '[id^="message"]',
    '.message-content', '.text-content', '.message-title', '.sender-title', '.message-time', '.MessageMeta',
    '.EmbeddedMessage', '.message-subheader', '.media-inner', '.Photo', '.Video', '.Audio', '.Document', '.sticker-media',
    'a.text-entity-link', '[data-entity-type]', '.Composer', '#editable-message-text', '.ActionMessage',
    'html.theme-dark', 'body.theme-dark',
  ];

  const middle = document.querySelector('#MiddleColumn') ?? document.querySelector('main') ?? document.body;
  const header = middle.querySelector('.MiddleHeader') ?? middle.querySelector('header');
  const list = middle.querySelector('.MessageList') ?? middle.querySelector('.messages-container');
  const msgs = [...middle.querySelectorAll('[data-message-id], .Message')].filter(
    (el, i, all) => !all.some((o) => o !== el && o.contains(el)),
  );
  const dividers = [...middle.querySelectorAll('.sticky-date, .message-date-group > :first-child')].slice(-3);
  const composer = middle.querySelector('.Composer') ?? document.querySelector('#editable-message-text')?.closest('div');

  const hash = location.hash.slice(1);
  const out = {
    tool: 'chat-mood telegram dump v1',
    path: location.pathname,
    hashShape: hash ? hash.replace(/\d+/g, (d) => (d.startsWith('100') && hash.startsWith('-') ? '100+' : '') + `9×${d.length}`) : null,
    htmlClass: cls(document.documentElement.className),
    bodyClass: cls(document.body.className),
    probes: Object.fromEntries(probes.map((p) => [p, count(p)])),
    header: header ? skeleton(header) : null,
    listShape: list ? { tag: list.tagName.toLowerCase(), ...attrs(list), childCount: list.children.length } : null,
    dividers: dividers.map((d) => skeleton(d)),
    messages: msgs.slice(-LAST_MESSAGES).map((m) => skeleton(m)),
    composer: composer ? { tag: composer.tagName.toLowerCase(), ...attrs(composer) } : null,
    distinctTexts: tokens.size,
  };
  const json = JSON.stringify(out, null, 1);
  console.log(json);
  copy(json);
  console.log(`Copied (${json.length} characters). Paste it back to Claude.`);
})();
