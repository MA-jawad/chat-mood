// Chat Mood: redacted Gmail (mail.google.com) DOM dump for writing selectors. READ-ONLY.
// Run it in the Gmail tab (DevTools console, or a script runner): it returns the JSON, logs it,
// and copies it to the clipboard when the console's copy() exists. Structure only:
// - tags, class names (digits → 9; Gmail's are obfuscated, but gmail_quote/gmail_signature are not),
//   roles and a few enum-like attributes;
// - email addresses become E1, E2… (the same address gets the same token everywhere, so you can
//   see who is who without the address). The account's own address is reported only as its token;
// - every other text (names, subjects, bodies, labels, tooltips) becomes ‹t1›, ‹t2›… (same text,
//   same token). Only date/time words, digits shown as 9, and a few UI words (to, me, cc, bcc,
//   ago…) are kept;
// - other attribute values are reduced to their shape (digit runs → 9, other runs → x). Gmail's
//   opaque ids (data-message-id, data-thread-perm-id, legacy ids) keep their prefix: "#msg-f:9";
// - compose/reply bodies (contenteditable) are never descended into.
// No names, email addresses, subjects or body text survive.
(() => {
  const MAX_DEPTH = 16;
  const MAX_CHILDREN = 12;
  const MAX_MESSAGES = 8;

  const KEEP = new Set(['role', 'dir', 'type', 'contenteditable', 'aria-hidden', 'aria-expanded', 'tabindex', 'g_editable', 'data-smartmail']);
  // name="to" etc. on compose fields is structure; span[email][name] holds a person's name.
  const FIELD_NAMES = /^(to|cc|bcc|from|subject|subjectbox|body)$/i;
  const ID_ATTRS = new Set(['data-message-id', 'data-legacy-message-id', 'data-thread-perm-id', 'data-legacy-thread-id', 'data-thread-id', 'data-legacy-last-message-id', 'data-legacy-last-non-draft-message-id']);
  const TEXTLIKE = new Set(['title', 'aria-label', 'alt', 'data-tooltip', 'placeholder', 'data-hovercard-id', 'data-name']);
  const EMAIL_RE = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g;

  const emails = new Map();
  const emailToken = (e) => {
    const key = e.toLowerCase();
    if (!emails.has(key)) emails.set(key, `E${emails.size + 1}`);
    return emails.get(key);
  };
  const shape = (v) => String(v).replace(EMAIL_RE, (e) => emailToken(e)).replace(/\p{N}+/gu, '9').replace(/[^9@#\-{}<>:/.E]+/gu, 'x').slice(0, 40);
  // Opaque ids keep their prefix only: decimal runs → 9, hex runs (8+ with a letter) → h.
  const idShape = (v) =>
    String(v)
      .replace(/[0-9a-f]{8,}/gi, (r) => (/^\d+$/.test(r) ? '9' : 'h'))
      .replace(/\d+/g, '9')
      .slice(0, 40);
  const cls = (v) => String(v).replace(/\d+/g, '9').slice(0, 200);

  const WORDS = new Set(
    'today yesterday monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec am pm ago minute minutes hour hours day days week weeks month months year years to me cc bcc from on at wrote'.split(' '),
  );
  const tokens = new Map();
  const redactText = (t) => {
    const text = String(t).replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (/^[\w.+'-]+@[\w-]+(?:\.[\w-]+)+$/.test(text)) return emailToken(text);
    const words = text.toLowerCase().split(/[\s,.:()<>]+/).filter(Boolean);
    if (words.length && words.every((w) => WORDS.has(w) || /^\d+$/.test(w))) return text.replace(/\d/g, '9');
    if (!tokens.has(text)) tokens.set(text, `‹t${tokens.size + 1}›`);
    return tokens.get(text);
  };

  const attrs = (el) => {
    const out = {};
    for (const a of el.attributes) {
      const n = a.name;
      if (n === 'style' || n.startsWith('js') || n === 'jscontroller' || n === 'jsaction') continue;
      if (n === 'class') out.class = cls(a.value);
      else if (ID_ATTRS.has(n)) out[n] = idShape(a.value);
      else if (n === 'email') out.email = emailToken(a.value);
      else if (n === 'name') out.name = FIELD_NAMES.test(a.value) ? a.value : redactText(a.value);
      else if (TEXTLIKE.has(n)) out[n] = redactText(a.value);
      else if (KEEP.has(n)) out[n] = a.value.slice(0, 40);
      else out[n] = shape(a.value);
    }
    return out;
  };

  const skeleton = (node, depth = 0, maxDepth = MAX_DEPTH) => {
    if (node.nodeType === 3) return redactText(node.nodeValue || '');
    if (node.nodeType !== 1) return null;
    const el = node;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style') return null;
    const out = { tag, ...attrs(el) };
    if (['img', 'svg', 'video', 'canvas', 'iframe'].includes(tag)) return out;
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      out.content = 'not read (editable)';
      return out;
    }
    if (depth >= maxDepth) {
      out.more = `…${el.childElementCount} children`;
      return out;
    }
    const kids = [...el.childNodes].map((c) => skeleton(c, depth + 1, maxDepth)).filter((c) => c !== null);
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
  const probes = [
    'h2[data-thread-perm-id]', '[data-legacy-thread-id]', '[data-message-id]', '[data-legacy-message-id]',
    'span[email]', 'span[email][name]', '[data-hovercard-id]', '.gmail_quote', 'blockquote.gmail_quote', '.gmail_attr',
    '.gmail_signature', '[data-smartmail="gmail_signature"]', '.gmail_extra', 'div[role="main"]', 'div[role="dialog"]',
    'div[role="region"]', '[g_editable="true"]', 'div[contenteditable="true"]', '[name="to"]', 'input[name="to"]',
    '[aria-label*="To"]', 'div[role="listitem"]', 'table[role="presentation"]', 'span[title]', 'img[data-hovercard-id]',
    'body.dark', '[data-theme]', 'a[aria-label*="@"]', 'a[href*="SignOutOptions"]',
  ];

  // The account's own address: where can it be read? (reported as tokens only)
  const accountSources = {
    documentTitle: (document.title.match(EMAIL_RE) ?? []).map(emailToken),
    accountLinkAriaLabels: [...document.querySelectorAll('a[aria-label*="@"], a[href*="SignOutOptions"]')]
      .slice(0, 3)
      .map((a) => (a.getAttribute('aria-label') || '').match(EMAIL_RE)?.map(emailToken) ?? []),
  };

  const main = document.querySelector('div[role="main"]') ?? document.body;
  const subject = main.querySelector('h2[data-thread-perm-id]') ?? main.querySelector('h2');
  const messages = [...main.querySelectorAll('[data-message-id]')].filter((el, _, all) => !all.some((o) => o !== el && o.contains(el)));
  const editors = [...document.querySelectorAll('[g_editable="true"], div[contenteditable="true"][role="textbox"]')];
  // The compose/reply form around each editor: the To field and chips, not the body.
  const composeRoots = editors
    .map((ed) => ed.closest('form') ?? ed.closest('div[role="dialog"]') ?? ed.closest('div[role="region"]') ?? ed.parentElement)
    .filter((r, i, all) => r && all.indexOf(r) === i)
    .slice(0, 2);

  const hash = location.hash;
  const out = {
    tool: 'chat-mood gmail dump v1',
    path: location.pathname.replace(/\d+/g, '9'),
    hashShape: hash ? hash.replace(/[A-Za-z0-9_-]{12,}/g, 'ID').replace(/\d+/g, '9') : null,
    titleShape: redactText(document.title.replace(EMAIL_RE, (e) => emailToken(e))),
    htmlClass: cls(document.documentElement.className),
    bodyClass: cls(document.body.className),
    probes: Object.fromEntries(probes.map((p) => [p, count(p)])),
    accountSources,
    subject: subject ? skeleton(subject, 0, 4) : null,
    messageCount: messages.length,
    messages: messages.slice(-MAX_MESSAGES).map((m) => ({
      expanded: !!m.querySelector('.gmail_quote, [data-smartmail], div[dir]'),
      senders: [...m.querySelectorAll('span[email]')].slice(0, 6).map((s) => emailToken(s.getAttribute('email') || '')),
      tree: skeleton(m),
    })),
    compose: composeRoots.map((r) => skeleton(r, 0, 12)),
    distinctEmails: emails.size,
    distinctTexts: tokens.size,
  };
  const json = JSON.stringify(out, null, 1);
  if (typeof copy === 'function') {
    copy(json);
    console.log(`Copied (${json.length} characters). Paste it back to Claude.`);
  }
  return json;
})();
