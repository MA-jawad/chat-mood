/**
 * Every WhatsApp Web DOM selector and DOM-derived pattern lives in this file.
 *
 * Verified against WhatsApp Web on 2026-12-05 (from redacted DOM dumps):
 * - Class names are generated (e.g. "x1n2onr6") and change between releases. Never select on them.
 * - data-testid attributes are the most stable hooks.
 * - Message rows carry data-id = bare hex message id (e.g. "3EB0…" 22 chars, "AC…" 32 chars).
 *   The legacy "fromMe_chatJid_msgId" format is still handled as a fallback.
 * - Rows are virtualized: off-screen rows keep their data-id but render an empty
 *   <div data-virtualized="true"><div/></div> with no content.
 * - .message-in / .message-out classes no longer exist (kept only as fallbacks).
 *
 * Each key lists selectors in priority order. The first one that matches wins.
 */
export const SELECTORS = {
  /** The open-chat panel. Absent when no chat is open. */
  main: ['#main', '[data-testid="conversation-panel-wrapper"]'],
  /** Contact (or group) name in the chat header. */
  headerTitle: [
    '[data-testid="conversation-info-header-chat-title"]',
    '[data-testid="conversation-info-header-chat-title-name"] span[dir="auto"]',
    'header [data-testid="conversation-info-header"] span[dir="auto"]',
  ],
  /** Scrollable message panel; the list of rows (plus date dividers) is one of its children. */
  messageList: ['[data-testid="conversation-panel-messages"]', '[role="application"]'],
  /** One per message, rendered or virtualized. */
  messageRow: ['[data-id][data-testid^="conv-msg-"]', '[role="row"] [data-id]', '[data-id]'],
  /** Present inside a row whose content is not rendered. */
  virtualized: ['[data-virtualized="true"]'],
  /** The bubble. Rows without one are system rows. */
  msgContainer: ['[data-testid="msg-container"]', '.message-in', '.message-out'],
  /** Element holding "[h:mm pm, dd/mm/yyyy] Name: ". Values not starting with "[" are list markers like "1. ". */
  prePlainText: ['[data-pre-plain-text^="["]'],
  /** Text spans: message body, captions, list items, quoted text. */
  selectableText: ['[data-testid="selectable-text"]', 'span.selectable-text'],
  /** Sub-trees whose text/media must NOT be treated as this message's own content. */
  excludedContent: [
    '[data-testid="quoted-message"]',
    '[data-testid^="link-preview"]',
    '[data-testid="forwarded-header"]',
    '[data-testid*="profile-picture"]',
  ],
  /**
   * Author label of a quoted (replied-to) message, e.g. "You" or "Asha Rao". Verified in the 1:1 dump:
   * quoted-message > … > span[dir=auto] holds the author, and the quoted text is a selectable-text span.
   */
  quotedAuthor: ['[data-testid="quoted-message"] span[dir="auto"]:not([data-testid="selectable-text"])'],
  /**
   * @mention spans in a message body (verified 2026-12-06 from a redacted group dump):
   * data-plain-text = "@" + the mentioned person's display name (may contain symbols/emoji),
   * data-app-text-template = "<id>@lid" (WhatsApp's stable id for that person).
   */
  mention: ['[data-app-text-template*="@lid"]', 'span[data-plain-text^="@"]'],
  /** Time + delivery status at the bottom of a bubble. */
  msgMeta: ['[data-testid="msg-meta"]'],
  /** Bubble tail markers (only on the first bubble of a run). */
  outgoingMarker: ['[data-testid="tail-out"]', '[data-icon="tail-out"]', '.message-out'],
  incomingMarker: ['[data-testid="tail-in"]', '[data-icon="tail-in"]', '.message-in'],
  /** The badge host is inserted right after this element (inside #main, above the message panel). */
  badgeAnchor: ['[data-testid="conversation-header"]', 'header'],
  /** Explicit dark-theme markers. If none match, the theme is read from the header's background color. */
  darkThemeMarker: ['body.dark', 'html.dark', 'html[data-theme="dark"]', 'body[data-theme="dark"]'],
  /** Present only in group chats (sender avatars next to incoming bubbles; seen in the group dump). */
  groupMarker: ['[data-testid="group-chat-profile-picture"]'],
  /** The scrollable message panel, for history backfill (the only place we scroll). */
  scrollPanel: ['[data-testid="conversation-panel-messages"]'],
  /** Elements that indicate media. Matched as a group: any hit counts. */
  media: [
    'img:not(.emoji)',
    'video',
    'audio',
    'canvas',
    '[data-testid*="image"]',
    '[data-testid*="video"]',
    '[data-testid*="audio"]',
    '[data-testid*="ptt"]',
    '[data-testid*="sticker"]',
    '[data-testid*="media"]',
    '[data-testid*="document"]',
    '[data-testid*="gif"]',
  ],
} as const;

export type SelectorKey = keyof typeof SELECTORS;

/** Patterns matched against <svg><title> icon names (not localized, unlike aria-labels). */
export const ICON_PATTERNS = {
  /** Delivery status ticks: only on outgoing messages. Seen: "wds-ic-read". */
  status: /(^|-)(read|check|dblcheck|delivered|sent|pending|clock|status)(-|$)/i,
  /** Icons that indicate a media bubble (voice note, sticker, image, video, document). */
  media: /(^|-)(audio|ptt|mic|microphone|voice|sticker|image|photo|video|camera|document|gif)(-|$)/i,
} as const;

/** Delivery-status aria-labels (English UI). Secondary signal; icon titles are preferred. */
export const STATUS_ARIA_LABELS = ['read', 'delivered', 'sent', 'pending'] as const;

/** Author label WhatsApp shows on a quote of one of my own messages (English UI; lower-case). */
export const SELF_QUOTE_LABELS = ['you'] as const;

/** Extracts the id from a mention's data-app-text-template, e.g. "123456789@lid" → "123456789". */
export const MENTION_LID_RE = /([\w.-]+)@lid\b/;

/** Max length of a non-message row's text for it to count as a date divider ("Today", "4/12/2026"). */
export const DIVIDER_MAX_LENGTH = 40;
