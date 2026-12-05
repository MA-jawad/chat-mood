/**
 * @mention detection, from message text (site-agnostic, no DOM). A mention shows up in the text
 * as "@" + the mentioned person's display name or phone number, so a message mentions me when it
 * contains "@<one of my names>" followed by a non-name character.
 */
import type { Message } from './schemas';

/** Invisible formatting characters WhatsApp may put around mentions (bidi isolates, zero-width). */
const INVISIBLE = /[​-‏⁠-⁯﻿]/g;

function normalize(text: string): string {
  return text.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** "Jawad, +91 90000 00000" → ["jawad", "+91 90000 00000"]. A leading "@" is ignored. */
export function parseMyNames(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,;\n]/)
        .map((n) => normalize(n).trim().replace(/^@+\s*/, ''))
        .filter((n) => n.length >= 2),
    ),
  ];
}

/** True if `text` @mentions any of `names` (from parseMyNames). */
export function mentionsAny(text: string, names: readonly string[]): boolean {
  if (!names.length || !text.includes('@')) return false;
  const t = normalize(text);
  return names.some((name) => {
    // Phone numbers may be written with or without spaces.
    const pattern = /^\+?[\d ]+$/.test(name)
      ? name.replace(/ /g, '').split('').map(escapeRegExp).join(' ?')
      : escapeRegExp(name);
    return new RegExp(`@ ?${pattern}(?![\\p{L}\\p{N}])`, 'u').test(t);
  });
}

/** Set `mentionsMe` on messages from others (my own messages never mention me). */
export function markMentions(messages: Message[], names: readonly string[]): Message[] {
  if (!names.length) return messages;
  return messages.map((m) => (m.sender === 'them' && mentionsAny(m.text, names) ? { ...m, mentionsMe: true } : m));
}
