/**
 * WhatsApp DOM reading. Strictly read-only: queries, text and layout reads only.
 * Never click, focus, scroll, type, or mutate the page here.
 */
import { DIVIDER_MAX_LENGTH, ICON_PATTERNS, MENTION_LID_RE, SELECTORS, STATUS_ARIA_LABELS, type SelectorKey } from './selectors';
import type { Mention } from '@/lib/schemas';
import type { RawItem, RawRow } from './parse';
import { isDarkColor } from '@/lib/color';

// ---------------------------------------------------------------------------
// Selector helpers (first selector in the list that matches wins)
// ---------------------------------------------------------------------------

function safeQueryAll(root: ParentNode, selector: string): Element[] {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return []; // unsupported selector in this engine
  }
}

export function query(root: ParentNode, key: SelectorKey): Element | null {
  for (const sel of SELECTORS[key]) {
    const [el] = safeQueryAll(root, sel);
    if (el) return el;
  }
  return null;
}

export function queryAll(root: ParentNode, key: SelectorKey): Element[] {
  for (const sel of SELECTORS[key]) {
    const els = safeQueryAll(root, sel);
    if (els.length) return els;
  }
  return [];
}

/** All elements matching any selector of the key (union, not first-wins). */
function queryAny(root: ParentNode, key: SelectorKey): Element[] {
  return safeQueryAll(root, SELECTORS[key].join(','));
}

function matchesAny(el: Element, key: SelectorKey): boolean {
  return SELECTORS[key].some((sel) => {
    try {
      return el.matches(sel);
    } catch {
      return false;
    }
  });
}

/** True if `el` is inside (or is) an excluded sub-tree (quoted message, link preview, forward header) below `boundary`. */
function isExcluded(el: Element, boundary: Element): boolean {
  for (let e: Element | null = el; e && e !== boundary; e = e.parentElement) {
    if (matchesAny(e, 'excludedContent')) return true;
  }
  return false;
}

function iconTitles(root: ParentNode): string[] {
  return safeQueryAll(root, 'svg title').map((t) => (t.textContent || '').trim());
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/**
 * Visible text of an element: emoji <img> become their alt text, <br> becomes a newline,
 * list items start on a new line with their marker ("1. " from data-pre-plain-text),
 * and aria-hidden sub-trees (e.g. the time stamp spacer) are skipped.
 */
export function extractText(el: Element): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      out += node.nodeValue ?? '';
      return;
    }
    if (node.nodeType !== 1) return;
    const e = node as Element;
    if (e.getAttribute('aria-hidden') === 'true') return;
    const tag = e.tagName.toLowerCase();
    if (tag === 'img') {
      out += e.getAttribute('alt') || e.getAttribute('data-plain-text') || '';
      return;
    }
    if (tag === 'br') {
      out += '\n';
      return;
    }
    if (tag === 'li') {
      out = out.replace(/[ \t ]+$/, '');
      if (out && !out.endsWith('\n')) out += '\n';
    }
    const marker = e.getAttribute('data-pre-plain-text');
    if (marker && !marker.startsWith('[')) out += marker;
    e.childNodes.forEach(walk);
  };
  walk(el);
  return out
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export interface ChatHeader {
  main: Element;
  contactName: string | null;
}

export function readHeader(doc: ParentNode): ChatHeader | null {
  const main = query(doc, 'main');
  if (!main) return null;
  const title = query(main, 'headerTitle');
  const name = title ? extractText(title) : '';
  return { main, contactName: name || null };
}

/** Element the badge host goes after: the chat header inside the open-chat panel. */
export function findBadgeAnchor(doc: ParentNode): Element | null {
  const main = query(doc, 'main');
  return main ? query(main, 'badgeAnchor') : null;
}

/** Group chat: a group-only marker in the panel, or incoming messages from names other than the header's. */
export function isGroupChat(main: Element, otherSenderCount: number): boolean {
  return otherSenderCount > 0 || !!query(main, 'groupMarker');
}

/** WhatsApp's light/dark theme: explicit markers first, then the header's background color. */
export function readTheme(doc: Document): 'light' | 'dark' {
  if (query(doc, 'darkThemeMarker')) return 'dark';
  const view = doc.defaultView;
  if (view) {
    for (let e: Element | null = findBadgeAnchor(doc) ?? query(doc, 'main'); e; e = e.parentElement) {
      const dark = isDarkColor(view.getComputedStyle(e).backgroundColor);
      if (dark !== null) return dark ? 'dark' : 'light';
    }
    if (view.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  }
  return 'light';
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function outermost(els: Element[]): Element[] {
  const set = new Set(els);
  return els.filter((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
    return true;
  });
}

function readAlign(container: Element, panel: Element | null): 'left' | 'right' | null {
  if (!panel) return null;
  const b = container.getBoundingClientRect();
  const p = panel.getBoundingClientRect();
  if (!b.width || !p.width) return null; // no layout (hidden tab, test DOM)
  const left = b.left - p.left;
  const right = p.right - b.right;
  if (Math.abs(left - right) < 8) return null;
  const rtl = (container.ownerDocument?.documentElement.getAttribute('dir') || '').toLowerCase() === 'rtl';
  const side = left < right ? 'left' : 'right';
  return rtl ? (side === 'left' ? 'right' : 'left') : side;
}

export function readRow(row: Element, panel: Element | null = null): RawRow {
  const base: RawRow = {
    kind: 'row',
    dataId: row.getAttribute('data-id') || '',
    virtualized: !!query(row, 'virtualized'),
    isMessage: false,
    prePlainText: null,
    metaTime: null,
    text: null,
    hasMedia: false,
    tail: null,
    hasStatusIcon: false,
    align: null,
    quotedAuthor: null,
    mentions: [],
  };
  if (base.virtualized) return base;

  const container = query(row, 'msgContainer');
  if (!container) return base;

  const pre = queryAll(container, 'prePlainText').find((e) => !isExcluded(e, container)) ?? null;
  const textScope = pre ?? container;
  const textEl = outermost(queryAll(textScope, 'selectableText')).find((e) => !isExcluded(e, container)) ?? null;
  const text = textEl ? extractText(textEl) : '';

  const meta = query(container, 'msgMeta');
  const metaTitles = meta ? iconTitles(meta) : [];
  const metaLabels = meta
    ? safeQueryAll(meta, '[aria-label]').map((e) => (e.getAttribute('aria-label') || '').trim().toLowerCase())
    : [];
  const hasStatusIcon =
    metaTitles.some((t) => ICON_PATTERNS.status.test(t)) ||
    metaLabels.some((l) => (STATUS_ARIA_LABELS as readonly string[]).includes(l));
  const metaTime = meta?.textContent?.match(/\d{1,2}[:.]\d{2}(?:\s*[ap]\.?\s?m\.?)?/i)?.[0] ?? null;

  const mediaEls = queryAny(container, 'media').filter((e) => !isExcluded(e, container));
  const mediaIcons = safeQueryAll(container, 'svg title').filter(
    (t) => !isExcluded(t, container) && ICON_PATTERNS.media.test((t.textContent || '').trim()),
  );

  const tail = query(row, 'outgoingMarker') ? 'out' : query(row, 'incomingMarker') ? 'in' : null;
  const quotedAuthorEl = query(container, 'quotedAuthor');

  return {
    ...base,
    isMessage: true,
    prePlainText: pre?.getAttribute('data-pre-plain-text') ?? null,
    metaTime,
    text: text || null,
    hasMedia: mediaEls.length > 0 || mediaIcons.length > 0,
    tail,
    hasStatusIcon,
    align: readAlign(container, panel),
    quotedAuthor: quotedAuthorEl ? extractText(quotedAuthorEl) || null : null,
    mentions: textEl ? readMentions(textEl, container) : [],
  };
}

/** @mention spans in a message body (not in a quoted message): display name + WhatsApp lid. */
export function readMentions(body: Element, boundary: Element): Mention[] {
  const els = outermost(queryAny(body, 'mention')).filter((e) => !isExcluded(e, boundary));
  return els.map((e) => {
    const name = (e.getAttribute('data-plain-text') || extractText(e)).replace(/^\s*@/, '').trim();
    const lid = (e.getAttribute('data-app-text-template') || '').match(MENTION_LID_RE)?.[1] ?? null;
    return { name, lid };
  });
}

/**
 * Read every message row (rendered or not) and the date dividers between them, in DOM order.
 */
export function readItems(main: Element): RawItem[] {
  const rows = outermost(queryAll(main, 'messageRow'));
  const first = rows[0];
  if (!first) return [];
  const panel = query(main, 'messageList');

  // The list is the panel's child that contains the rows; its children are rows and dividers.
  let list: Element | null = null;
  if (panel && panel.contains(first)) {
    let e: Element = first;
    while (e.parentElement && e.parentElement !== panel) e = e.parentElement;
    if (e.parentElement === panel) list = e;
  }
  if (!list) return rows.map((r) => readRow(r, panel));

  const items: RawItem[] = [];
  const rowSet = new Set(rows);
  for (const child of Array.from(list.children)) {
    const childRows = rowSet.has(child) ? [child] : rows.filter((r) => child.contains(r));
    if (childRows.length) {
      for (const r of childRows) items.push(readRow(r, panel));
      continue;
    }
    const text = extractText(child);
    if (text && text.length <= DIVIDER_MAX_LENGTH) items.push({ kind: 'divider', text });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Selector health check
// ---------------------------------------------------------------------------

export interface HealthIssue {
  key: SelectorKey | 'senderSignals';
  tried: readonly string[];
}

/** Report key selectors that find nothing while a chat is open. Empty when no chat is open. */
export function checkSelectorHealth(doc: ParentNode): HealthIssue[] {
  const main = query(doc, 'main');
  if (!main) return [];
  const issues: HealthIssue[] = [];
  const issue = (key: SelectorKey) => issues.push({ key, tried: SELECTORS[key] });

  if (!query(main, 'headerTitle')) issue('headerTitle');
  if (!query(main, 'badgeAnchor')) issue('badgeAnchor');
  const panel = query(main, 'messageList');
  if (!panel) issue('messageList');

  const rows = outermost(queryAll(main, 'messageRow'));
  if (!rows.length) {
    // An empty new chat has no rows; a panel full of text without rows means the selector broke.
    if (panel && (panel.textContent || '').trim().length > 200) issue('messageRow');
    return issues;
  }

  const rendered = rows.filter((r) => !query(r, 'virtualized'));
  const containers = rendered.map((r) => query(r, 'msgContainer')).filter((c): c is Element => !!c);
  if (rendered.length && !containers.length) issue('msgContainer');
  if (containers.length && !containers.some((c) => query(c, 'prePlainText'))) issue('prePlainText');
  if (containers.length && !containers.some((c) => query(c, 'msgMeta'))) issue('msgMeta');
  if (
    containers.length >= 3 &&
    !containers.some((c) => {
      const row = c.closest('[data-id]') ?? c;
      return query(row, 'outgoingMarker') || query(row, 'incomingMarker');
    })
  ) {
    issues.push({ key: 'senderSignals', tried: [...SELECTORS.outgoingMarker, ...SELECTORS.incomingMarker] });
  }
  return issues;
}
