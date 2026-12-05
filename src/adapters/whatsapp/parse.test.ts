import { describe, expect, it } from 'vitest';
import {
  buildMessages,
  chatIdFor,
  hashString,
  inferDateOrder,
  messageText,
  parseDate,
  parseDateTime,
  parseDividerDate,
  parseMessageId,
  parsePrePlainText,
  parseTime,
  resolveSender,
  type RawItem,
  type RawRow,
  type SenderSignals,
} from './parse';

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = local(2026, 12, 5, 12, 0); // Saturday 5 Dec 2026, noon

describe('parseMessageId', () => {
  it('accepts the current bare hex format (verified 2026-12-05)', () => {
    expect(parseMessageId('3EB0C9FA1234567890ABCD')).toEqual({ id: '3EB0C9FA1234567890ABCD', fromMe: null, chatJid: null });
    expect(parseMessageId('ACCAF32A75B6990D7D78F56E646BDBC2').fromMe).toBeNull();
  });

  it('parses the legacy fromMe_chatJid_msgId format', () => {
    expect(parseMessageId('true_919000000000@c.us_3EB0ABC')).toEqual({
      id: 'true_919000000000@c.us_3EB0ABC',
      fromMe: true,
      chatJid: '919000000000@c.us',
    });
    expect(parseMessageId('false_120363000000000000@g.us_ABC_919000000000@c.us')).toMatchObject({
      fromMe: false,
      chatJid: '120363000000000000@g.us',
    });
  });
});

describe('parseTime', () => {
  it.each([
    ['10:32 pm', 22 * 60 + 32],
    ['10:32 PM', 22 * 60 + 32],
    ['12:05 am', 5],
    ['12:05 pm', 12 * 60 + 5],
    ['9:41 am', 9 * 60 + 41],
    ['22:32', 22 * 60 + 32],
    ['10.32 p.m.', 22 * 60 + 32],
    ['10:32 a. m.', 10 * 60 + 32],
    ['10:32 pm', 22 * 60 + 32],
  ])('%s', (input, expected) => {
    expect(parseTime(input)).toBe(expected);
  });

  it('rejects impossible times', () => {
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('13:00 pm')).toBeNull();
    expect(parseTime('hello')).toBeNull();
  });
});

describe('parseDate', () => {
  it('uses the given order for ambiguous dates', () => {
    expect(parseDate('04/12/2026', 'dmy')).toEqual({ year: 2026, month: 12, day: 4 });
    expect(parseDate('04/12/2026', 'mdy')).toEqual({ year: 2026, month: 4, day: 12 });
  });

  it('falls back to the other order when the given one is impossible', () => {
    expect(parseDate('12/25/2026', 'dmy')).toEqual({ year: 2026, month: 12, day: 25 });
  });

  it('handles ISO, dots, dashes, 2-digit years and month names', () => {
    expect(parseDate('2026-12-04', 'dmy')).toEqual({ year: 2026, month: 12, day: 4 });
    expect(parseDate('4.12.26', 'dmy')).toEqual({ year: 2026, month: 12, day: 4 });
    expect(parseDate('4-12-2026', 'dmy')).toEqual({ year: 2026, month: 12, day: 4 });
    expect(parseDate('December 4, 2026', 'dmy')).toEqual({ year: 2026, month: 12, day: 4 });
    expect(parseDate('4 Dec 2026', 'mdy')).toEqual({ year: 2026, month: 12, day: 4 });
  });

  it('rejects impossible dates', () => {
    expect(parseDate('31/02/2026', 'dmy')).toBeNull();
    expect(parseDate('nothing', 'dmy')).toBeNull();
  });
});

describe('inferDateOrder', () => {
  it('detects dmy, mdy and ymd from an unambiguous date', () => {
    expect(inferDateOrder(['4/12/2026', '25/11/2026'])).toBe('dmy');
    expect(inferDateOrder(['11/25/2026'])).toBe('mdy');
    expect(inferDateOrder(['2026-12-04'])).toBe('ymd');
  });

  it('returns null when every date is ambiguous', () => {
    expect(inferDateOrder(['4/12/2026', '1/12/2026', 'Today'])).toBeNull();
  });
});

describe('parseDateTime', () => {
  it('parses WhatsApp "[time, date]" in India format', () => {
    expect(parseDateTime('10:32 pm, 04/12/2026', 'dmy')).toBe(local(2026, 12, 4, 22, 32));
  });

  it('parses date-first and 24h variants', () => {
    expect(parseDateTime('04/12/2026, 22:32', 'dmy')).toBe(local(2026, 12, 4, 22, 32));
    expect(parseDateTime('22:32, 12/4/2026', 'mdy')).toBe(local(2026, 12, 4, 22, 32));
  });

  it('does not mistake a dotted date for a time', () => {
    expect(parseDateTime('22:32, 04.12.2026', 'dmy')).toBe(local(2026, 12, 4, 22, 32));
  });

  it('returns null without a date or time', () => {
    expect(parseDateTime('10:32 pm', 'dmy')).toBeNull();
    expect(parseDateTime('04/12/2026', 'dmy')).toBeNull();
  });
});

describe('parsePrePlainText', () => {
  it('parses the example from the brief', () => {
    expect(parsePrePlainText('[10:32 pm, 04/12/2026] Name: ', 'dmy')).toEqual({
      when: '10:32 pm, 04/12/2026',
      senderName: 'Name',
      timestamp: local(2026, 12, 4, 22, 32),
    });
  });

  it('parses the verified shape "[h:mm am, d/mm/yyyy] NAME: "', () => {
    const p = parsePrePlainText('[9:05 am, 4/12/2026] Asha Rao: ', 'dmy');
    expect(p?.senderName).toBe('Asha Rao');
    expect(p?.timestamp).toBe(local(2026, 12, 4, 9, 5));
  });

  it('keeps colons inside the sender name and phone-number senders', () => {
    expect(parsePrePlainText('[9:05 am, 4/12/2026] Dr: Rao: ', 'dmy')?.senderName).toBe('Dr: Rao');
    expect(parsePrePlainText('[9:05 am, 4/12/2026] +91 90000 00000: ', 'dmy')?.senderName).toBe('+91 90000 00000');
  });

  it('ignores list markers that reuse the attribute', () => {
    expect(parsePrePlainText('1. ', 'dmy')).toBeNull();
  });
});

describe('parseDividerDate', () => {
  it('resolves relative dividers against now', () => {
    expect(parseDividerDate('Today', NOW, 'dmy')).toEqual({ year: 2026, month: 12, day: 5 });
    expect(parseDividerDate('YESTERDAY', NOW, 'dmy')).toEqual({ year: 2026, month: 12, day: 4 });
    expect(parseDividerDate('Wednesday', NOW, 'dmy')).toEqual({ year: 2026, month: 12, day: 2 });
    expect(parseDividerDate('Saturday', NOW, 'dmy')).toEqual({ year: 2026, month: 11, day: 28 });
  });

  it('parses absolute dividers and ignores other banners', () => {
    expect(parseDividerDate('25/11/2026', NOW, 'dmy')).toEqual({ year: 2026, month: 11, day: 25 });
    expect(parseDividerDate('3 unread messages', NOW, 'dmy')).toBeNull();
  });
});

describe('resolveSender', () => {
  const base: SenderSignals = {
    tail: null,
    hasStatusIcon: false,
    align: null,
    senderName: null,
    contactName: 'Asha Rao',
    legacyFromMe: null,
  };

  it('uses tails and delivery ticks first', () => {
    expect(resolveSender({ ...base, tail: 'out' })).toBe('me');
    expect(resolveSender({ ...base, hasStatusIcon: true })).toBe('me');
    expect(resolveSender({ ...base, tail: 'in', senderName: 'Someone Else' })).toBe('them');
  });

  it('falls back to sender name vs header, then alignment', () => {
    expect(resolveSender({ ...base, senderName: '  asha  RAO ' })).toBe('them');
    expect(resolveSender({ ...base, senderName: 'Sam Patel', align: 'right' })).toBe('me');
    expect(resolveSender({ ...base, align: 'left' })).toBe('them');
  });

  it('prefers the legacy id prefix when present', () => {
    expect(resolveSender({ ...base, tail: 'in', legacyFromMe: true })).toBe('me');
  });

  it('returns null with no signal', () => {
    expect(resolveSender({ ...base, senderName: 'Sam Patel' })).toBeNull();
  });
});

describe('chatIdFor / hashString', () => {
  it('is stable and normalizes the name', () => {
    expect(chatIdFor('Asha Rao')).toBe(chatIdFor('  asha   rao '));
    expect(chatIdFor('Asha Rao')).toMatch(/^wa:name:[0-9a-f]{14}$/);
    expect(chatIdFor('Asha Rao')).not.toBe(chatIdFor('Asha Rao 2'));
    expect(hashString('abc')).toBe(hashString('abc'));
  });

  it('uses the legacy JID when available', () => {
    expect(chatIdFor('Asha Rao', '919000000000@c.us')).toBe('wa:919000000000@c.us');
  });
});

describe('messageText', () => {
  it('handles text, media and captions', () => {
    expect(messageText(' hi ', false)).toBe('hi');
    expect(messageText(null, true)).toBe('[media]');
    expect(messageText('nice view', true)).toBe('[media] nice view');
    expect(messageText('  ', false)).toBeNull();
  });
});

describe('buildMessages', () => {
  const row = (over: Partial<RawRow>): RawRow => ({
    kind: 'row',
    dataId: 'AC00',
    virtualized: false,
    isMessage: true,
    prePlainText: null,
    metaTime: null,
    text: null,
    hasMedia: false,
    tail: null,
    hasStatusIcon: false,
    align: null,
    ...over,
  });
  const ctx = { chatId: 'wa:name:test', contactName: 'Asha Rao', now: NOW };

  it('group messages: sender name per message, carried over media bubbles; quotes of my messages', () => {
    const items: RawItem[] = [
      row({ dataId: 'G1', prePlainText: '[9:00 am, 4/12/2026] Priya: ', text: 'hi', tail: 'in' }),
      row({ dataId: 'G2', metaTime: '9:01 am', hasMedia: true, align: 'left' }),
      row({ dataId: 'G3', prePlainText: '[9:02 am, 4/12/2026] Arjun: ', text: 'yes', tail: 'in', quotedAuthor: 'You' }),
      row({ dataId: 'G4', prePlainText: '[9:03 am, 4/12/2026] Sam: ', text: 'mine', tail: 'out' }),
    ];
    const r = buildMessages(items, { ...ctx, contactName: 'Goa Trip' });
    expect(r.messages.map((m) => [m.sender, m.senderName, m.quotesMe ?? false])).toEqual([
      ['them', 'Priya', false],
      ['them', 'Priya', false],
      ['them', 'Arjun', true],
      ['me', null, false],
    ]);
  });

  it('learns dmy from an unambiguous date and applies it to ambiguous ones', () => {
    const items: RawItem[] = [
      row({ dataId: 'A1', prePlainText: '[9:00 am, 25/11/2026] Asha Rao: ', text: 'old', tail: 'in' }),
      row({ dataId: 'A2', prePlainText: '[9:00 am, 4/12/2026] Asha Rao: ', text: 'new' }),
    ];
    const r = buildMessages(items, { ...ctx, dateOrder: 'mdy' });
    expect(r.dateOrder).toBe('dmy');
    expect(r.dateOrderFromData).toBe(true);
    expect(r.messages[1]?.timestamp).toBe(local(2026, 12, 4, 9, 0));
  });

  it('uses the remembered order, then the default, when data is ambiguous', () => {
    const items: RawItem[] = [row({ dataId: 'A1', prePlainText: '[9:00 am, 4/12/2026] Asha Rao: ', text: 'x' })];
    expect(buildMessages(items, { ...ctx, dateOrder: 'mdy' }).messages[0]?.timestamp).toBe(local(2026, 4, 12, 9, 0));
    expect(buildMessages(items, ctx).messages[0]?.timestamp).toBe(local(2026, 12, 4, 9, 0));
  });

  it('dates media without pre-plain-text from the preceding divider', () => {
    const items: RawItem[] = [
      { kind: 'divider', text: 'Yesterday' },
      row({ dataId: 'M1', hasMedia: true, metaTime: '11:20 pm', tail: 'in' }),
    ];
    const [m] = buildMessages(items, ctx).messages;
    expect(m).toMatchObject({ id: 'M1', text: '[media]', sender: 'them', timestamp: local(2026, 12, 4, 23, 20) });
  });

  it('counts incoming sender names that differ from the header (group signal)', () => {
    const oneToOne: RawItem[] = [
      row({ dataId: 'A1', prePlainText: '[9:00 am, 4/12/2026] Asha Rao: ', text: 'hi', tail: 'in' }),
      row({ dataId: 'A2', prePlainText: '[9:01 am, 4/12/2026] Sam Patel: ', text: 'yo', tail: 'out', hasStatusIcon: true }),
    ];
    expect(buildMessages(oneToOne, ctx).otherSenderCount).toBe(0);
    const group: RawItem[] = [
      ...oneToOne,
      row({ dataId: 'G1', prePlainText: '[9:02 am, 4/12/2026] Ravi: ', text: 'hey all', tail: 'in', align: 'left' }),
    ];
    expect(buildMessages(group, ctx).otherSenderCount).toBe(1);
  });

  it('counts skipped rows by reason', () => {
    const items: RawItem[] = [
      row({ dataId: 'V', virtualized: true }),
      row({ dataId: 'S', isMessage: false }),
      row({ dataId: 'D', metaTime: '9:00 am', tail: 'in' }), // deleted: no content
      row({ dataId: 'T', text: 'no date anywhere', metaTime: '9:00 am', tail: 'in' }),
      row({ dataId: 'U', prePlainText: '[9:00 am, 4/12/2026] Someone: ', text: 'who?' }),
    ];
    const r = buildMessages(items, ctx);
    expect(r.messages).toHaveLength(0);
    expect(r.skipped).toEqual({
      virtualized: 1,
      system: 1,
      'no-content': 1,
      'no-timestamp': 1,
      'unknown-sender': 1,
      invalid: 0,
    });
  });
});
