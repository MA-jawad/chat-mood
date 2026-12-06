// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = readFileSync(join(process.cwd(), 'tools/redacted-dump-gmail.js'), 'utf8');

// Synthetic Gmail-like page (invented people, addresses, subject and bodies).
const PAGE = `<a href="https://accounts.google.com/SignOutOptions" aria-label="Google Account: Sam Patel (sam.patel@example.com)"></a>
<div role="main">
 <h2 class="hP" data-thread-perm-id="thread-f:1789012345678901234" data-legacy-thread-id="18c9af3b2e1d4c5a">Quarterly budget review</h2>
 <div class="adn" data-message-id="#msg-f:1789012345678900001" data-legacy-message-id="18c9af3b2e1d0001">
  <span class="gD" email="ravi.kumar@example.org" name="Ravi Kumar">Ravi Kumar</span>
  <span class="g2" email="sam.patel@example.com" name="Sam Patel">me</span>
  <span class="g3" title="Dec 5, 2026, 10:32 AM">10:32 AM (2 hours ago)</span>
  <div class="a3s" dir="ltr">Hi Sam, please send the budget by Friday. Call me on +91 90000 00000.
   <div class="gmail_signature" data-smartmail="gmail_signature">Ravi Kumar | Finance</div>
   <div class="gmail_quote"><div class="gmail_attr">On Thu, Sam Patel &lt;sam.patel@example.com&gt; wrote:</div><blockquote class="gmail_quote">old secret text</blockquote></div>
  </div>
 </div>
</div>
<div role="dialog"><form><div name="to"><span email="ravi.kumar@example.org" data-hovercard-id="ravi.kumar@example.org">Ravi Kumar</span></div>
<input name="subjectbox" value="Re: Quarterly budget review"><div g_editable="true" contenteditable="true" role="textbox">draft reply text</div></form></div>`;

describe('tools/redacted-dump-gmail.js', () => {
  it('outputs structure only: no names, addresses, subject or body text', () => {
    window.happyDOM.setURL('https://mail.google.com/mail/u/0/#inbox/FMfcgzQXJWDsKxyzabcdef');
    document.title = 'Inbox (3) - sam.patel@example.com - Gmail';
    document.body.innerHTML = PAGE;
    const json = (0, eval)(SRC);
    for (const secret of ['Sam', 'Patel', 'Ravi', 'Kumar', 'example', 'Quarterly', 'budget', 'Friday', '90000', 'Finance', 'secret', 'draft', '1789012345', '18c9af3b', 'FMfcgz']) {
      expect(json, secret).not.toContain(secret);
    }
    const out = JSON.parse(json);
    expect(out.probes['[data-message-id]']).toBe(1);
    expect(out.probes['.gmail_quote']).toBe(2);
    expect(out.messages[0].senders).toEqual(['E2', 'E1']); // ravi, then me (E1 = account, first seen in the title)
    expect(out.accountSources.documentTitle).toEqual(['E1']);
    const tree = JSON.stringify(out.messages[0].tree);
    expect(tree).toContain('"data-message-id":"#msg-f:9"');
    expect(tree).toContain('"data-smartmail":"gmail_signature"');
    expect(tree).toContain('"me"');
    expect(tree).toContain('Dec 9, 9999, 99:99 AM');
    expect(JSON.stringify(out.compose)).toContain('not read (editable)');
    expect(JSON.stringify(out.compose)).toContain('"name":"to"');
    expect(JSON.stringify(out.subject)).toContain('"data-thread-perm-id":"thread-f:9"');
  });
});
