import test from 'node:test';
import assert from 'node:assert/strict';
import { count, findTimers, matchesQuery, money, number, parseAmount, recipeAmount, shoppingAmount, weight } from '../app/src/domain/text.js';
import { addDays, dayLabel, isDate, weekStart } from '../app/src/domain/dates.js';
import { consume, costOf, freshness, indexById, mergeBatches, recipeNutrition, withExpiry } from '../app/src/domain/model.js';
import { fitPortions, inSets, ingredientUsage, rankByPantry, substitutions, suggestDay, withIngredients } from '../app/src/domain/meals.js';
import { addMissing, decodeList, encodeList, generateList, normalizeBarcode } from '../app/src/domain/shopping.js';
import { batch, ingredient, item, recipe } from './fixtures.js';

const egg = { name: 'sztuka', grams: 60 };

test('liczby i ilości po polsku', () => {
  assert.equal(number(1.005, 2), '1,01');
  assert.equal(number(12 * 0.0375, 1), '0,4');
  assert.equal(weight(1250), '1,25 kg');
  assert.equal(money(6), '6,00 zł');
  assert.deepEqual([1, 2, 5, 12, 22, 0.5].map((n) => count(n, 'łyżka')), ['1 łyżka', '2 łyżki', '5 łyżek', '12 łyżek', '22 łyżki', '0,5 łyżki']);
  assert.equal(recipeAmount(120, egg), '2 sztuki (120 g)');
  assert.equal(shoppingAmount(130, egg), '130 g (ok. 2,5 sztuki)');
  assert.deepEqual(['1,5', ' 2 000 ', '', 'abc', '-1', '1e3'].map(parseAmount), [1.5, 2000, null, null, null, null]);
});

test('wyszukiwanie ignoruje polskie znaki i kolejność słów', () => {
  assert.ok(matchesQuery('Makaron ze ŚLIWKĄ i łososiem', 'lososiem sliwka'));
  assert.ok(!matchesQuery('Makaron', 'makaron ryż'));
});

test('filtr po składnikach: przepis musi mieć wszystkie wybrane', () => {
  const both = recipe('oba', [item('cebula', 80), item('ryz', 100), item('cebula', 10, { section: 'Sos' })]);
  const rice = recipe('ryz', [item('ryz', 100)]);
  assert.deepEqual(withIngredients([both, rice], []), [both, rice]);
  assert.deepEqual(withIngredients([both, rice], ['ryz', 'cebula']), [both]);
  assert.deepEqual(withIngredients([both, rice], ['ryz', 'inny']), []);
  assert.deepEqual([...ingredientUsage([both, rice])], [['cebula', 1], ['ryz', 2]]);
});

test('minutniki z opisu kroku', () => {
  assert.deepEqual(findTimers('Gotuj 5-7 minut, potem około godzinę i 30 s.').map((t) => t.seconds), [300, 3600, 30]);
  assert.deepEqual(findTimers('Weź 3 słoiki, 2 szklanki i 4 miski'), []);
});

test('daty', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(weekStart('2026-12-20'), '2026-12-14');
  assert.equal(dayLabel('2026-12-20'), 'Niedziela, 20 grudnia');
  assert.deepEqual(['2026-02-29', '2028-02-29', '17.12.2026'].map(isDate), [false, true, false]);
});

test('brak wartości nie jest zerem, a suma jest oznaczona jako niepełna', () => {
  const ingredients = indexById([ingredient('a', { fiber: null }), ingredient('b', { fiber: 4 })]);
  const n = recipeNutrition(recipe('r', [item('a', 100), item('b', 50)], { servings: 2 }), ingredients);
  assert.equal(n.fiber, 1);
  assert.equal(n.partial, true);
  assert.equal(n.kcal, 75);
});

test('koszt liczy składniki bez ceny, ale nie te, których nie kupujemy', () => {
  const ingredients = indexById([ingredient('a', { price: { amount: 6, grams: 1000 } }), ingredient('b'), ingredient('woda', { skipShopping: true })]);
  assert.deepEqual(costOf([item('a', 500), item('b', 10), item('woda', 100)], ingredients), { amount: 3, unpriced: 1 });
});

test('spiżarnia: najpierw krótki termin, przeterminowane na końcu', () => {
  const batches = [{ grams: 100, expiresOn: null }, { grams: 50, expiresOn: '2026-12-01' }, { grams: 80, expiresOn: '2026-12-20' }];
  assert.deepEqual(mergeBatches(consume(batches, 130, '2026-12-17')), [{ grams: 50, expiresOn: '2026-12-01' }, { grams: 50, expiresOn: null }]);
  assert.deepEqual(['2026-12-16', '2026-12-17', '2026-12-20', '2026-12-21', null].map((expiresOn) => freshness({ expiresOn }, '2026-12-17', 3)),
    ['expired', 'soon', 'soon', 'fresh', 'fresh']);
  assert.deepEqual(mergeBatches(withExpiry([{ grams: 100, expiresOn: null }], 40, '2026-12-30')), [{ grams: 40, expiresOn: '2026-12-30' }, { grams: 60, expiresOn: null }]);
});

test('zamienniki według tabeli i kalorii', () => {
  const ingredients = indexById([ingredient('ryż', { kcal: 350 }), ingredient('ziemniaki', { kcal: 70 })]);
  const groups = [{ id: 'g', name: 'Skrobia', members: [{ ingredientId: 'ryż', equivalentGrams: 100 }, { ingredientId: 'ziemniaki', equivalentGrams: 475 }] }];
  assert.equal(substitutions(item('ryż', 50), groups, ingredients)[0].item.grams, 237.5);
  assert.equal(substitutions(item('ryż', 50), groups, ingredients, true)[0].item.grams, 250);
});

test('dopasowanie do spiżarni: zamiennik nie zabiera zapasu potrzebnego gdzie indziej', () => {
  const ingredients = indexById([ingredient('a'), ingredient('b')]);
  const groups = [{ id: 'g', name: 'G', members: [{ ingredientId: 'a', equivalentGrams: null }, { ingredientId: 'b', equivalentGrams: null }] }];
  const [match] = rankByPantry([recipe('r', [item('a', 100), item('b', 100)])],
    { pantry: [batch('b', 150)], groups, ingredients, servings: 1, ignoreSpices: true });
  assert.deepEqual(match.missing, [{ ingredientId: 'a', grams: 100 }]);
  assert.equal(match.available, 1);
});

test('układanie dnia trafia w cel i nie powtarza propozycji', () => {
  const ingredients = indexById([ingredient('a')]);
  const recipes = [300, 600, 900].flatMap((grams) => ['BREAKFAST', 'LUNCH'].map((mealType) => recipe(`${mealType}${grams}`, [item('a', grams)], { mealType })));
  const options = { slots: new Set(['LUNCH', 'BREAKFAST']), goal: { kcal: 1500 }, ingredients };
  const day = suggestDay(recipes, options);
  assert.deepEqual(day.map((meal) => meal.mealType), ['BREAKFAST', 'LUNCH']);
  assert.equal(day.reduce((sum, meal) => sum + meal.recipe.items[0].grams * meal.servings, 0), 1500);
  const ids = new Set(day.map((meal) => meal.recipe.id));
  assert.notDeepEqual(new Set(suggestDay(recipes, { ...options, seen: [ids] }).map((meal) => meal.recipe.id)), ids);
  assert.equal(suggestDay(recipes, { ...options, slots: new Set(['DINNER']) }), null);
});

test('porcje domownika pasują do celu', () => {
  const dish = { kcal: 600, protein: 0, carbs: 0, fat: 0, fiber: null, sugar: null, salt: null, partial: true };
  assert.deepEqual(fitPortions([dish, dish], { kcal: 900 }).reduce((a, b) => a + b), 1.5);
  assert.deepEqual(fitPortions([dish], null), [1]);
});

test('lista zakupów sumuje, odejmuje zapasy i trzyma kolejność działów', () => {
  const ingredients = indexById([ingredient('Ryż'), ingredient('Cebula', { category: 'VEGETABLES' }), ingredient('Woda', { skipShopping: true })]);
  const selections = [{ recipe: recipe('r', [item('Ryż', 100), item('Cebula', 50), item('Woda', 500)]), servings: 2 }];
  const list = generateList('L', selections, ingredients, { pantry: [batch('Ryż', 50)] });
  assert.deepEqual(list.items.map((i) => [i.name, i.grams]), [['Cebula', 100], ['Ryż', 150]]);
  list.items[0].checked = true;
  const more = addMissing(list, [{ ingredientId: 'Ryż', grams: 10 }, { ingredientId: 'Cebula', grams: 5 }], ingredients);
  assert.deepEqual(more.items.map((i) => [i.name, i.grams]), [['Cebula', 100], ['Ryż', 160], ['Cebula', 5]]);
});

test('lista w kodzie QR', async () => {
  const items = [{ name: 'Jaja', category: 'DAIRY', grams: 120, unit: egg }, { name: 'Papier', category: 'OTHER', grams: null, unit: null }];
  const decoded = await decodeList(await encodeList('Zakupy', items));
  assert.equal(decoded.name, 'Zakupy');
  assert.deepEqual(decoded.items.map(({ name, category, grams, unit }) => ({ name, category, grams, unit })), items);
  for (const bad of ['https://example.com', 'MM1:', 'MM1:ABC', 'MM1:!!']) assert.equal(await decodeList(bad), null, bad);
  const long = Array.from({ length: 300 }, () => ({ name: crypto.randomUUID(), category: 'OTHER', grams: null, unit: null }));
  assert.equal(await encodeList('Długa', long), null);
});

test('kody kreskowe: cyfra kontrolna i zapis UPC', () => {
  assert.equal(normalizeBarcode('5901234123457'), '5901234123457');
  assert.equal(normalizeBarcode('036000291452'), '0036000291452');
  assert.equal(normalizeBarcode('5901234123458'), null);
});

test('wybrane zestawy ograniczają przepisy, a bez wyboru są wszystkie', () => {
  const all = ['a', 'b', 'c', 'd'].map((id) => recipe(id, []));
  const pick = (...sets) => inSets(all, sets.map((recipeIds) => ({ recipeIds }))).map(({ id }) => id).join('');
  assert.deepEqual([pick(['c', 'a', 'usunięty']), pick(['a', 'c'], ['a', 'd']), pick([]), pick()], ['ac', 'acd', '', 'abcd']);
});
