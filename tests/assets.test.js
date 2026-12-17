// Pilnuje spójności plików, które trzeba dopisywać ręcznie.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBundle } from '../app/src/domain/bundle.js';

const app = fileURLToPath(new URL('../app/', import.meta.url));
const read = (path) => readFileSync(app + path, 'utf8');

test('service worker zapisuje offline wszystkie pliki aplikacji', () => {
  const listed = [...read('sw.js').match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const actual = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(app, `${entry.parentPath}/${entry.name}`))
    .filter((path) => !['sw.js', 'index.html'].includes(path) && !path.endsWith('LICENSE.txt'));
  assert.deepEqual(listed.filter((path) => path !== './').sort(), actual.sort());
});

test('katalog składników jest poprawny i taki sam jak w aplikacji na Androida', async () => {
  const { data } = await decodeBundle(read('data/catalog.json'));
  assert.equal(data.recipes.length, 0);
  assert.ok(data.ingredients.length > 200);
  const android = fileURLToPath(new URL('../../data/src/main/assets/catalog.json', import.meta.url));
  if (existsSync(android)) assert.equal(read('data/catalog.json'), readFileSync(android, 'utf8'));
});
