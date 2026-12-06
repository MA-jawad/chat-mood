// Fails if a built bundle contains a network API. Chat Mood must never send chat data anywhere,
// and the simplest guarantee is that the shipped code has no way to make a request.
// Usage: node tools/check-no-network.mjs [dir…]   (default: .output/chrome-mv3 .output/edge-mv3)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const PATTERN = /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/;
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['.output/chrome-mv3', '.output/edge-mv3'];

const hits = [];
let scanned = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|mjs|html)$/.test(name)) {
      scanned++;
      const match = readFileSync(path, 'utf8').match(PATTERN);
      if (match) hits.push(`${path}: ${match[0]}`);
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
if (hits.length) {
  console.error(`Network APIs found in the bundle:\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`No network APIs in ${scanned} bundle files (${dirs.join(', ')}).`);
