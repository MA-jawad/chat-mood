// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkSelectorHealth, extractText, readHeader, readItems, readMentions } from './dom';
import { buildMessages, chatIdFor, type RawRow } from './parse';

// Vitest runs from the project root.
const FIXTURE = readFileSync(join(process.cwd(), 'src/adapters/whatsapp/__fixtures__/chat-1to1.html'), 'utf8');
const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = local(2026, 12, 5, 12, 0);

beforeEach(() => {
  document.body.innerHTML = FIXTURE;
});

const main = () => document.querySelector('#main')!;
const rows = () => readItems(main()).filter((i): i is RawRow => i.kind === 'row');

describe('readHeader', () => {
  it('reads the contact name', () => {
    expect(readHeader(document)?.contactName).toBe('Asha Rao');
  });

  it('returns null when no chat is open', () => {
    document.body.innerHTML = '<div id="app"><div id="side"></div></div>';
    expect(readHeader(document)).toBeNull();
  });
});

describe('readItems', () => {
  it('returns rows and date dividers in DOM order', () => {
    const kinds = readItems(main()).map((i) => (i.kind === 'divider' ? `divider:${i.text}` : i.dataId.slice(0, 4)));
    expect(kinds).toEqual([
      'divider:Wednesday',
      'AC98',
      'AC6D',
      'divider:Yesterday',
      'AC92',
      'ACD9',
      '3EB0',
      '3EB0',
      'divider:Today',
      'ACB4',
      'ACB1',
      'ACAA',
      'ACAB',
      'ACAC',
      'ACAD',
    ]);
  });

  it('flags virtualized and system rows', () => {
    const r = rows();
    expect(r[0]).toMatchObject({ virtualized: true, isMessage: false });
    expect(r.at(-1)).toMatchObject({ virtualized: false, isMessage: false });
  });

  it('reads sender signals: tails and delivery ticks', () => {
    const byId = Object.fromEntries(rows().map((r) => [r.dataId.slice(0, 4), r]));
    expect(byId.AC6D).toMatchObject({ tail: 'in', hasStatusIcon: false });
    expect(byId.AC92).toMatchObject({ tail: 'out', hasStatusIcon: true });
    expect(byId.ACD9).toMatchObject({ tail: null, hasStatusIcon: true });
    expect(byId.ACAB).toMatchObject({ tail: null, hasStatusIcon: true, hasMedia: true });
  });

  it('extracts body text only: emoji alt, multi-span, no quoted text, no link preview, no forward header', () => {
    const texts = rows().map((r) => r.text);
    expect(texts).toContain('Morning! Yes, all good 🙂');
    expect(texts).toContain('Traffic update: ring road is closed until noon');
    expect(texts).toContain('Great to hear!');
    expect(texts).toContain('Try this https://example.com/dal');
    expect(texts).toContain('1. Milk\n2. Eggs');
    expect(texts.join(' ')).not.toMatch(/Forwarded|Easy Dal Recipe|was deleted/);
  });

  it('does not treat link-preview thumbnails as media', () => {
    const link = rows().find((r) => r.text?.startsWith('Try this'));
    expect(link?.hasMedia).toBe(false);
  });

  it('reads the meta time for rows without pre-plain-text', () => {
    const photo = rows().find((r) => r.dataId.startsWith('ACAA'));
    expect(photo).toMatchObject({ prePlainText: null, metaTime: '11:20 am', hasMedia: true, text: null });
  });
});

describe('fixture → Message objects', () => {
  it('builds the expected messages', () => {
    const contactName = readHeader(document)!.contactName!;
    const r = buildMessages(readItems(main()), { chatId: chatIdFor(contactName), contactName, now: NOW });

    expect(r.messages.map((m) => [m.sender, m.text, m.timestamp])).toEqual([
      ['them', 'Did you get home ok?', local(2026, 12, 2, 21, 41)],
      ['me', 'Morning! Yes, all good 🙂', local(2026, 12, 4, 8, 5)],
      ['me', 'Traffic update: ring road is closed until noon', local(2026, 12, 4, 8, 6)],
      ['them', 'Great to hear!', local(2026, 12, 4, 10, 15)],
      ['them', 'Try this https://example.com/dal', local(2026, 12, 4, 10, 16)],
      ['them', '1. Milk\n2. Eggs', local(2026, 12, 5, 9, 30)],
      ['them', '[media]', local(2026, 12, 5, 11, 20)],
      ['me', '[media]', local(2026, 12, 5, 11, 25)],
      ['them', '[media] Look at this view', local(2026, 12, 5, 11, 30)],
    ]);
    expect(r.messages.every((m) => m.chatId === chatIdFor('Asha Rao') && m.platform === 'whatsapp')).toBe(true);
    expect(r.skipped).toMatchObject({ virtualized: 1, system: 1, 'no-content': 1 });
  });
});

describe('extractText', () => {
  it('skips aria-hidden parts and uses emoji alt text', () => {
    const el = document.createElement('span');
    el.innerHTML = 'Hi <img class="emoji" alt="👋"><span aria-hidden="true">10:00 am</span>';
    expect(extractText(el)).toBe('Hi 👋');
  });
});

describe('checkSelectorHealth', () => {
  it('reports nothing for a healthy chat or when no chat is open', () => {
    expect(checkSelectorHealth(document)).toEqual([]);
    document.body.innerHTML = '<div id="app"></div>';
    expect(checkSelectorHealth(document)).toEqual([]);
  });

  it('names the broken selector', () => {
    main().querySelectorAll('[data-testid="conversation-info-header-chat-title"]').forEach((e) => e.removeAttribute('data-testid'));
    main().querySelectorAll('[data-testid="conversation-info-header-chat-title-name"]').forEach((e) => e.removeAttribute('data-testid'));
    main().querySelectorAll('[data-testid="conversation-info-header"]').forEach((e) => e.removeAttribute('data-testid'));
    main().querySelectorAll('[data-pre-plain-text]').forEach((e) => e.removeAttribute('data-pre-plain-text'));
    expect(checkSelectorHealth(document).map((i) => i.key)).toEqual(['headerTitle', 'prePlainText']);
  });

  it('reports missing message bubbles', () => {
    main().querySelectorAll('[data-testid="msg-container"]').forEach((e) => e.removeAttribute('data-testid'));
    expect(checkSelectorHealth(document).map((i) => i.key)).toEqual(['msgContainer']);
  });
});

describe('readMentions', () => {
  it('reads name (symbols kept for matching later) and lid from mention spans, ignoring quoted ones', () => {
    // Synthetic structure based on a redacted group dump (2026-12-06).
    document.body.innerHTML = `
      <div data-testid="msg-container" id="c">
        <div data-testid="quoted-message"><span data-testid="selectable-text"><span data-plain-text="@Quoted" data-app-text-template="999@lid">@Quoted</span></span></div>
        <span data-testid="selectable-text" id="body">hi <span data-plain-text="@°•○● Sam Patel" data-app-text-template="{{123456789@lid}}">@°•○● Sam Patel</span> and
          <span data-plain-text="@Priya">@Priya</span></span>
      </div>`;
    const c = document.getElementById('c')!;
    expect(readMentions(document.getElementById('body')!, c)).toEqual([
      { name: '°•○● Sam Patel', lid: '123456789' },
      { name: 'Priya', lid: null },
    ]);
  });
});
