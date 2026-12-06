// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = readFileSync(join(process.cwd(), 'tools/redacted-dump-telegram.js'), 'utf8');

// Synthetic Telegram-like page (invented names, numbers and text).
const PAGE = `<div id="MiddleColumn"><div class="MiddleHeader"><div class="ChatInfo"><h3 class="fullName">Priya Sharma</h3><span class="status">last seen at 14:05</span></div></div>
<div class="MessageList"><div class="message-date-group"><div class="sticky-date"><span>Today</span></div>
<div id="message-4521" data-message-id="4521" class="Message message-list-item peer-color-3"><div class="message-content"><div class="message-title"><span class="sender-title" title="Ravi Kumar">Ravi Kumar</span></div>
<div class="EmbeddedMessage"><div class="message-title">You</div><p>secret plan at 9876543210</p></div>
<div class="text-content">hey <a class="text-entity-link" data-entity-type="MessageEntityMention" href="https://t.me/jawad_k">@jawad_k</a> call +91 90000 00000<span class="MessageMeta"><span class="message-time">14:32</span></span></div></div></div>
<div id="message-4522" data-message-id="4522" class="Message message-list-item own"><div class="message-content"><img src="blob:https://web.telegram.org/abc-123" alt="Ravi Kumar"><div class="text-content">Ravi Kumar ok</div></div></div>
</div></div><div class="Composer"><div id="editable-message-text" contenteditable="true"></div></div></div>`;

describe('tools/redacted-dump-telegram.js', () => {
  it('outputs structure only: no names, usernames, numbers, ids or message text', () => {
    window.happyDOM.setURL('https://web.telegram.org/a/#-1001234567890');
    document.documentElement.className = 'theme-dark';
    document.body.innerHTML = PAGE;
    let copied = '';
    globalThis.copy = (s) => (copied = s);
    const log = console.log;
    console.log = () => undefined;
    try {
      new Function(SRC)();
    } finally {
      console.log = log;
    }
    for (const secret of ['Priya', 'Sharma', 'Ravi', 'Kumar', 'jawad', 'secret', '9876', '90000', '4521', '1234567', 'hey', 'call', 'last seen', 'abc']) {
      expect(copied, secret).not.toContain(secret);
    }
    const out = JSON.parse(copied);
    expect(out.hashShape).toBe('-100+9×13');
    expect(out.htmlClass).toBe('theme-dark');
    expect(out.probes['.Message.own']).toBe(1);
    expect(out.messages).toHaveLength(2);
    const first = JSON.stringify(out.messages[0]);
    expect(first).toContain('"data-entity-type":"MessageEntityMention"');
    expect(first).toContain('"@‹t');
    expect(first).toContain('"99:99"');
    expect(first).toContain('peer-color-9');
    expect(JSON.stringify(out.dividers)).toContain('Today');
    expect(first).toContain('"You"'); // reply-to-me label is kept
    // The same sender name gets the same token in the title and the text.
    expect(out.distinctTexts).toBeGreaterThan(3);
  });
});
