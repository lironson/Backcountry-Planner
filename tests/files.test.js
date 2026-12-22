import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url);
test('offline list covers every page file', () => {
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const listed = [...sw.slice(sw.indexOf('FILES = ['), sw.indexOf('];')).matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  for (const f of listed) assert.ok(existsSync(new URL(f, root)), f);
  for (const d of ['js', 'css', 'icons', 'fonts']) for (const f of readdirSync(new URL(d, root))) if (!f.endsWith('.txt')) assert.ok(listed.includes(`${d}/${f}`), `${d}/${f} is not in sw.js`);
});
