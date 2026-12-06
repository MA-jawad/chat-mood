// Fails if any built text file would be rejected by Chrome's UTF-8 check: invalid UTF-8
// (including encoded lone surrogates), a byte-order mark, or a Unicode noncharacter
// (U+FDD0–U+FDEF, U+xFFFE/U+xFFFF) — Chrome's base::IsStringUTF8 rejects those too, with
// "Could not load file … It isn't UTF-8 encoded."
// Usage: node tools/check-output-encoding.mjs [dir…]   (default: .output/chrome-mv3 .output/edge-mv3)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const TEXT = new Set(['.js', '.mjs', '.css', '.html', '.json', '.txt', '.svg', '.map']);
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['.output/chrome-mv3', '.output/edge-mv3'];
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function isNoncharacter(cp) {
  return (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe;
}

const problems = [];
let scanned = 0;
let nonAscii = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path);
      continue;
    }
    if (!TEXT.has(extname(name))) continue;
    scanned++;
    const bytes = readFileSync(path);
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) problems.push(`${path}: starts with a byte-order mark`);
    let text;
    try {
      text = decoder.decode(bytes);
    } catch {
      problems.push(`${path}: not valid UTF-8 (or contains an encoded lone surrogate)`);
      continue;
    }
    for (let i = 0; i < text.length; i++) {
      const cp = text.codePointAt(i);
      if (cp > 0xffff) i++;
      if (cp > 0x7f) nonAscii++;
      if (cp >= 0xd800 && cp <= 0xdfff) {
        problems.push(`${path}: lone surrogate U+${cp.toString(16).toUpperCase()} at ${i}`);
      } else if (isNoncharacter(cp)) {
        problems.push(`${path}: noncharacter U+${cp.toString(16).toUpperCase()} at ${i}: …${JSON.stringify(text.slice(Math.max(0, i - 40), i + 10))}…`);
      }
    }
  }
};
for (const dir of dirs) {
  if (!existsSync(dir)) {
    console.error(`missing build directory: ${dir} (run the build first)`);
    process.exit(2);
  }
  walk(dir);
}
if (problems.length) {
  console.error(`Chrome would reject these files as "not UTF-8 encoded":\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`Encoding OK: ${scanned} text files valid UTF-8, no BOM, no lone surrogates, no noncharacters (${nonAscii} non-ASCII characters, e.g. JSX text) in ${dirs.join(', ')}.`);
