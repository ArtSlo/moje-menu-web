import test from 'node:test';
import assert from 'node:assert/strict';
import { BundleError, decodeBundle, encodeBundle, photoName, selectParts, shareRecipes } from '../app/src/domain/bundle.js';
import { planImport } from '../app/src/domain/importer.js';
import * as change from '../app/src/domain/changes.js';
import { batch, entry, ingredient, item, recipe, state } from './fixtures.js';

const today = '2026-12-17';
const grams = new Map([['ryż', 100]]);
const decode = async (value) => (await decodeBundle(typeof value === 'string' ? value : JSON.stringify(value))).data;

test('zapis i odczyt niczego nie gubi', async () => {
  const data = state({
    ingredients: [ingredient('ryż', { fiber: null, barcodes: [{ code: '1', packageGrams: 400 }], price: { amount: 4, grams: 1000 } })],
    recipes: [recipe('zupa', [item('ryż', 50, { section: 'Sos' })], { servings: 1.5, tags: ['szybkie'] })],
    people: [{ id: 'ola', name: 'Ola', goal: null }],
    mealPlan: [entry('e', { portions: { ola: 2 }, eatenBy: ['ola'], used: [batch('ryż', 5)] })],
    pantry: [batch('ryż', 5), batch('ryż', 7, '2026-12-30')],
    priceHistory: [{ ingredientId: 'ryż', date: today, amount: 4, grams: 1000 }],
  });
  const { used: _, ...plain } = data.mealPlan[0];
  assert.deepEqual(await decode(encodeBundle(data)), { ...data, mealPlan: [plain] });
});

test('plik dostaje najniższą wersję, która mieści dane', () => {
  const version = (data) => JSON.parse(encodeBundle(state(data))).version;
  assert.equal(version({ mealPlan: [entry('e')] }), 1);
  assert.equal(version({ mealPlan: [entry('e', { servings: 0.5 })] }), 2);
  assert.equal(version({ pantry: [batch('a', 1), batch('a', 1, today)] }), 3);
  assert.equal(version({ mealPlan: [entry('e', { portions: { ola: 1 } })] }), 4);
});

test('niepoprawne pliki są odrzucane z powodem', async () => {
  const reason = async (value) => decode(value).then(() => null, (error) => (assert.ok(error instanceof BundleError), error.reason));
  assert.equal(await reason('to nie json'), 'not-a-bundle');
  assert.equal(await reason({ format: 'inny' }), 'not-a-bundle');
  assert.equal(await reason({ format: 'moje-menu', version: 99 }), 'newer-version');
  const broken = (content) => reason({ format: 'moje-menu', version: 1, ...content });
  assert.equal(await broken({ recipes: [recipe('r', [item('brak', 1)])] }), 'corrupted');
  assert.equal(await broken({ ingredients: [ingredient('a', { kcal: -1 })] }), 'corrupted');
  assert.equal(await broken({ mealPlan: [entry('e', { date: '2026-13-01' })] }), 'corrupted');
  assert.equal(await broken({ ingredients: {} }), 'corrupted');
});

test('plik sprzed wersji 1.8: zjedzone dotyczy wszystkich', async () => {
  const { eatenBy: _, ...old } = entry('e', { eaten: true, portions: { ola: 1 } });
  assert.deepEqual((await decode({ format: 'moje-menu', version: 4, mealPlan: [old] })).mealPlan[0].eatenBy, ['ola']);
});

test('zdjęcie o nazwie niezgodnej z treścią jest pomijane', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const name = await photoName(bytes);
  const data = state({ recipes: [recipe('a', [], { photo: name }), recipe('b', [], { photo: 'obce' })] });
  const read = await decodeBundle(encodeBundle(data, new Map([[name, bytes], ['obce', bytes]])));
  assert.deepEqual([...read.photos.keys()], [name]);
  assert.deepEqual(read.data.recipes.map((r) => r.photo), [name, null]);
});

test('eksport części ma komplet składników, a udostępniony przepis nie zdradza cen', () => {
  const data = state({
    ingredients: [ingredient('ryż', { price: { amount: 1, grams: 1 } }), ingredient('inny')],
    recipes: [recipe('zupa', [item('ryż', 1)], { favorite: true })], mealPlan: [entry('e')],
  });
  const plan = selectParts(data, new Set(['mealPlan']));
  assert.deepEqual([plan.ingredients.length, plan.recipes.length, plan.priceHistory.length], [1, 1, 0]);
  const shared = shareRecipes(data, data.recipes);
  assert.equal(shared.ingredients[0].price, null);
  assert.equal(shared.recipes[0].favorite, false);
});

test('scalanie: składnik po nazwie, uzupełnianie luk i trzy sposoby na konflikt', () => {
  const local = state({ ingredients: [ingredient('mój', { name: 'Ryż', fiber: null })], recipes: [recipe('zupa', [item('mój', 100)], { tags: ['x'] })] });
  const incoming = state({
    ingredients: [ingredient('obcy', { name: 'Ryż', barcodes: [{ code: '1', packageGrams: 1 }] })],
    recipes: [recipe('zupa', [item('obcy', 150)])],
  });
  const mine = planImport(incoming, local, 'mine');
  assert.deepEqual(mine.stats.recipes, { added: 0, conflicting: 1, unchanged: 0 });
  assert.equal(mine.toSave.recipes.length, 0);
  assert.equal(mine.toSave.ingredients[0].id, 'mój');
  assert.equal(mine.toSave.ingredients[0].fiber, 1);
  const [theirs] = planImport(incoming, local, 'theirs').toSave.recipes;
  assert.deepEqual([theirs.items[0].ingredientId, theirs.items[0].grams, theirs.tags], ['mój', 150, ['x']]);
  const [both] = planImport(incoming, local, 'both').toSave.recipes;
  assert.equal(both.name, 'zupa (import)');
  assert.notEqual(both.id, 'zupa');
});

test('ponowny import tego samego niczego nie zmienia', () => {
  const data = state({ ingredients: [ingredient('a')], recipes: [recipe('zupa', [item('a', 1)])], pantry: [batch('a', 5)], mealPlan: [entry('e')] });
  const { stats } = planImport(data, data, 'theirs');
  for (const { added, conflicting } of Object.values(stats)) assert.equal(added + conflicting, 0);
});

test('zjedzone: spiżarnia rozlicza się raz i wraca, gdy nikt nie jest oznaczony', () => {
  const start = state({
    ingredients: [ingredient('ryż')], pantry: [batch('ryż', 60, '2026-12-20'), batch('ryż', 100)],
    people: [{ id: 'ola', name: 'Ola', goal: null }], mealPlan: [entry('e', { portions: { ola: 1 } })],
  });
  let s = change.markEaten(start, 'e', [null], grams, today);
  assert.deepEqual(s.pantry, [batch('ryż', 60)]);
  s = change.markEaten(s, 'e', ['ola'], grams, today);
  assert.deepEqual(s.pantry, [batch('ryż', 60)]);
  s = change.unmarkEaten(s, 'e', null);
  assert.deepEqual(s.pantry, [batch('ryż', 60)]);
  s = change.unmarkEaten(s, 'e', 'ola');
  assert.deepEqual(s.pantry, start.pantry);
  assert.equal(s.mealPlan[0].used, undefined);
});

test('usunięcie domownika usuwa jego porcje i posiłki tylko dla niego', () => {
  const s = change.deletePerson(state({
    people: [{ id: 'ola', name: 'Ola' }], mealPlan: [entry('wspólny', { portions: { ola: 1 } }), entry('jej', { servings: 0, portions: { ola: 1 } })],
  }), 'ola');
  assert.deepEqual(s.mealPlan, [entry('wspólny')]);
});

test('kopiowanie planu zeruje „zjedzone” i daje się cofnąć', () => {
  const s = state({ mealPlan: [entry('a', { eaten: true, used: [batch('x', 1)] }), entry('b', { date: '2026-12-24' })] });
  const { added, removed } = change.planCopy(s, '2026-12-14', 7, ['2026-12-21'], true);
  assert.deepEqual(removed.map((e) => e.id), ['b']);
  assert.deepEqual([added[0].date, added[0].eaten, added[0].used], ['2026-12-24', false, undefined]);
  const copied = change.replacePlan(s, removed, added);
  assert.equal(copied.mealPlan.length, 2);
  assert.deepEqual(change.replacePlan(copied, added, removed).mealPlan, s.mealPlan);
  assert.throws(() => change.planCopy(s, '2026-12-14', 7, ['2026-12-17'], true));
});

test('historia cen: jedna cena dziennie, bez powtórzeń', () => {
  const priced = (amount) => ingredient('ryż', { price: { amount, grams: 1000 } });
  let s = change.saveIngredients(state(), [priced(6)], [], '2026-12-01');
  s = change.saveIngredients(s, [priced(6)], [], '2026-12-02');
  s = change.saveIngredients(s, [priced(8)], [], today);
  s = change.saveIngredients(s, [priced(7)], [], today);
  assert.deepEqual(change.priceHistoryOf(s, 'ryż').map((p) => [p.date, p.amount]), [[today, 7], ['2026-12-01', 6]]);
});

test('kod kreskowy należy do jednego składnika', () => {
  const s = change.addBarcode(state({ ingredients: [ingredient('a', { barcodes: [{ code: '1', packageGrams: 5 }] }), ingredient('b')] }), 'b', { code: '1', packageGrams: 9 });
  assert.equal(change.findByBarcode(s, '1').id, 'b');
  assert.equal(s.ingredients[0].barcodes.length, 0);
});

test('zestawy: dopisywanie, usuwanie przepisu, zapis i scalanie po nazwie', async () => {
  let data = state({ recipes: [recipe('a', []), recipe('b', [])] });
  data = change.addToSet(change.addToSet(data, ' Szybkie ', ['a']), 'szybkie', ['b', 'a']);
  assert.deepEqual(data.recipeSets.map(({ name, recipeIds }) => [name, recipeIds]), [['Szybkie', ['a', 'b']]]);
  assert.deepEqual((await decode(encodeBundle(data))).recipeSets, data.recipeSets);
  assert.equal(selectParts(data, new Set(['mealPlan'])).recipeSets.length, 0);

  const incoming = (recipeIds, name = 'SZYBKIE') => state({ recipeSets: [{ id: 'x', name, recipeIds }] });
  const same = planImport(state({ recipeSets: [{ ...data.recipeSets[0], recipeIds: ['b', 'a'] }] }), data, 'mine');
  assert.deepEqual([same.stats.recipeSets.unchanged, same.toSave.recipeSets], [1, []]);
  const [replaced] = planImport(incoming(['b', 'obcy']), data, 'theirs').toSave.recipeSets;
  assert.deepEqual(replaced, { id: data.recipeSets[0].id, name: 'SZYBKIE', recipeIds: ['b'] });
  assert.equal(change.applyImport(data, planImport(incoming(['a'], 'Nowy'), data, 'mine').toSave).recipeSets.length, 2);

  assert.deepEqual(change.deleteRecipe(data, 'a').recipeSets[0].recipeIds, ['b']);
  assert.equal(change.deleteSet(data, data.recipeSets[0].id).recipes.length, 2);
});
