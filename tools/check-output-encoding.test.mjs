import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const run = (dir) => spawnSync(process.execPath, ['tools/check-output-encoding.mjs', dir], { encoding: 'utf8' });
let dir;
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
const fixture = (name, content) => {
  dir = mkdtempSync(join(tmpdir(), 'chat-mood-enc-'));
  writeFileSync(join(dir, name), content);
  return dir;
};

describe('check-output-encoding', () => {
  it('passes valid UTF-8 with ordinary non-ASCII (emoji, accents)', () => {
    expect(run(fixture('a.js', 'const s = "👍 café";')).status).toBe(0);
  });

  it('fails on a U+FFFF noncharacter (what the minifier made of Dexie)', () => {
    const r = run(fixture('a.js', 'var Mt=`\uFFFF`;'));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('noncharacter U+FFFF');
  });

  it('fails on invalid UTF-8 bytes and encoded lone surrogates', () => {
    expect(run(fixture('a.js', Buffer.from([0x61, 0xff, 0x62]))).status).toBe(1);
    expect(run(fixture('b.js', Buffer.from([0x22, 0xed, 0xa0, 0x80, 0x22]))).status).toBe(1); // CESU-style U+D800
  });

  it('fails on a byte-order mark', () => {
    expect(run(fixture('a.js', Buffer.from([0xef, 0xbb, 0xbf, 0x61]))).status).toBe(1);
  });
});
