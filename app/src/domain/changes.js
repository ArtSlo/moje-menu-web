// Zmiany danych jako czyste funkcje (stan, ...) -> nowy stan. Reguły odpowiadają repozytoriom aplikacji na Androida.
import { today as todayDate, addDays, daysBetween, period } from './dates.js';
import { consume, eatersOf, gramsFor, isCooked, mergeBatches, servingsOf, withoutPerson } from './model.js';
import { isSame } from './importer.js';
import { normalized } from './text.js';

const newId = () => crypto.randomUUID();

/** Dodaje lub zastępuje rekordy o tych samych id, zachowując kolejność. */
export function upsert(items, changed) {
  const byId = new Map(items.map((item) => [item.id, item]));
  changed.forEach((item) => byId.set(item.id, item));
  return [...byId.values()];
}
const without = (items, id) => items.filter((item) => item.id !== id);
const update = (items, id, change) => items.map((item) => (item.id === id ? change(item) : item));

// --- Spiżarnia ---

/** Przekształca partie podanych składników; nieistniejące już składniki są pomijane. */
export function editPantry(state, ids, transform) {
  const known = new Set(state.ingredients.map((ingredient) => ingredient.id));
  const edited = new Set([...ids].filter((id) => known.has(id)));
  const changed = [...edited].flatMap((id) => {
    const batches = state.pantry.filter((batch) => batch.ingredientId === id).map(({ grams, expiresOn }) => ({ grams, expiresOn }));
    return mergeBatches(transform(id, batches)).map((batch) => ({ ingredientId: id, ...batch }));
  });
  return { ...state, pantry: [...state.pantry.filter((batch) => !edited.has(batch.ingredientId)), ...changed] };
}
export const addToPantry = (state, batches) =>
  editPantry(state, new Set(batches.map((batch) => batch.ingredientId)), (id, own) => [...own, ...batches.filter((batch) => batch.ingredientId === id)]);
export const consumeAll = (state, grams, date = todayDate()) => editPantry(state, grams.keys(), (id, batches) => consume(batches, grams.get(id), date));

// --- Plan ---

export const savePlan = (state, entries) => ({ ...state, mealPlan: upsert(state.mealPlan, entries) });
export const deletePlanEntry = (state, id) => ({ ...state, mealPlan: without(state.mealPlan, id) });

/**
 * Osoby (null = właściciel telefonu) zjadły posiłek. Gotuje się dla wszystkich naraz, więc pierwsze oznaczenie odejmuje
 * ze spiżarni całość (grams: id -> gramy), a następne już nic. Co zabrano, zapisujemy we wpisie (used), by to oddać.
 */
export function markEaten(state, id, people, grams, date = todayDate()) {
  const entry = state.mealPlan.find((item) => item.id === id);
  if (!entry) return state;
  const eatenBy = [...new Set([...entry.eatenBy, ...people.filter((person) => person != null)])];
  const marked = { ...entry, eaten: entry.eaten || people.includes(null), eatenBy };
  // Rozliczenie bez oznaczonej osoby zostaje, gdy usunięto domownika, który zjadł jako jedyny
  if (isCooked(entry) || entry.used?.length) return savePlan(state, [marked]);
  const used = [];
  const next = editPantry(state, grams.keys(), (ingredientId, batches) => {
    const left = consume(batches, grams.get(ingredientId), date);
    for (const batch of left) {
      const taken = batches.find((before) => before.expiresOn === batch.expiresOn).grams - batch.grams;
      if (taken > 0) used.push({ ingredientId, grams: taken, expiresOn: batch.expiresOn });
    }
    return left;
  });
  return savePlan(next, [used.length ? { ...marked, used } : marked]);
}
export const markMealEaten = (state, entry, recipe, people = eatersOf(entry)) =>
  markEaten(state, entry.id, people, gramsFor(recipe, servingsOfAll(entry)));
const servingsOfAll = (entry) => eatersOf(entry).reduce((sum, person) => sum + servingsOf(entry, person), 0);

/** Oddaje do spiżarni to, co zabrał posiłek; oznaczenie "zjedzone" zostaje. */
export function returnToPantry(state, id) {
  const entry = state.mealPlan.find((item) => item.id === id);
  if (!entry?.used) return state;
  const { used, ...settled } = entry;
  return savePlan(addToPantry(state, used), [settled]);
}

/** Cofa oznaczenie jednej osoby; gdy nikt już nie zjadł, zapasy wracają do spiżarni. */
export function unmarkEaten(state, id, personId) {
  const unmark = (entry) => (personId == null ? { ...entry, eaten: false } : { ...entry, eatenBy: entry.eatenBy.filter((other) => other !== personId) });
  const next = { ...state, mealPlan: update(state.mealPlan, id, unmark) };
  const entry = next.mealPlan.find((item) => item.id === id);
  return entry && !isCooked(entry) ? returnToPantry(next, id) : next;
}

/**
 * Kopiuje days dni od from na okresy zaczynające się w targets, z zachowaniem układu dni i porcji.
 * replace usuwa posiłki z całych okresów docelowych. Zwraca {added, removed}: wystarcza, by zmianę zastosować i cofnąć.
 */
export function planCopy(state, from, days, targets, replace) {
  const inPeriod = (start) => {
    const dates = new Set(period(start, days));
    return state.mealPlan.filter((entry) => dates.has(entry.date));
  };
  if (targets.some((target) => Math.abs(daysBetween(from, target)) < days)) throw new RangeError('Okres docelowy nachodzi na źródłowy');
  const removed = replace ? [...new Set(targets.flatMap(inPeriod))] : [];
  const added = targets.flatMap((target) => inPeriod(from).map(({ used: _, ...entry }) => (
    { ...entry, id: newId(), eaten: false, eatenBy: [], date: addDays(target, daysBetween(from, entry.date)) })));
  return { added, removed };
}
export const replacePlan = (state, removed, added) => {
  const gone = new Set(removed.map((entry) => entry.id));
  return savePlan({ ...state, mealPlan: state.mealPlan.filter((entry) => !gone.has(entry.id)) }, added);
};

// --- Składniki ---

/** Zapisuje składniki; zmieniona cena, której w historii jeszcze nie ma, dostaje dzisiejszą datę. */
export function saveIngredients(state, changed, history = [], date = todayDate()) {
  const before = new Map(state.ingredients.map((ingredient) => [ingredient.id, ingredient]));
  let points = [...state.priceHistory, ...history];
  for (const { id, price } of changed) {
    if (!price || isSame(price, before.get(id)?.price)) continue;
    const latest = priceHistoryOf({ priceHistory: points }, id)[0];
    if (latest && latest.amount === price.amount && latest.grams === price.grams) continue;
    points = [...points.filter((point) => point.ingredientId !== id || point.date !== date), { ingredientId: id, date, ...price }];
  }
  return { ...state, ingredients: upsert(state.ingredients, changed), priceHistory: points };
}
/** Od najnowszej ceny. */
export const priceHistoryOf = (state, id) =>
  state.priceHistory.filter((point) => point.ingredientId === id).sort((a, b) => (a.date < b.date ? 1 : -1));
export const deletePricePoint = (state, point) =>
  ({ ...state, priceHistory: state.priceHistory.filter((other) => other.ingredientId !== point.ingredientId || other.date !== point.date) });

export const isIngredientUsed = (state, id) => state.recipes.some((recipe) => recipe.items.some((item) => item.ingredientId === id));
export function deleteIngredient(state, id) {
  const other = (item) => item.ingredientId !== id;
  return {
    ...state,
    ingredients: without(state.ingredients, id),
    substituteGroups: state.substituteGroups.map((group) => ({ ...group, members: group.members.filter(other) })),
    pantry: state.pantry.filter(other),
    priceHistory: state.priceHistory.filter(other),
  };
}

export const findByBarcode = (state, code) => state.ingredients.find((ingredient) => ingredient.barcodes.some((barcode) => barcode.code === code));
/** Kod należy tylko do jednego składnika. */
export const addBarcode = (state, id, barcode) => ({
  ...state,
  ingredients: state.ingredients.map((ingredient) => {
    const others = ingredient.barcodes.filter((other) => other.code !== barcode.code);
    if (ingredient.id === id) return { ...ingredient, barcodes: [...others, barcode] };
    return others.length === ingredient.barcodes.length ? ingredient : { ...ingredient, barcodes: others };
  }),
});

// --- Pozostałe rekordy ---

export const saveRecipe = (state, recipe) => ({ ...state, recipes: upsert(state.recipes, [recipe]) });
/** Przepis znika też z planu i zestawów; zapisane listy zakupów pozostają. */
export const deleteRecipe = (state, id) => ({
  ...state,
  recipes: without(state.recipes, id),
  mealPlan: state.mealPlan.filter((entry) => entry.recipeId !== id),
  recipeSets: state.recipeSets.map((set) => (set.recipeIds.includes(id) ? { ...set, recipeIds: set.recipeIds.filter((other) => other !== id) } : set)),
});

export const saveSet = (state, set) => ({ ...state, recipeSets: upsert(state.recipeSets, [set]) });
export const deleteSet = (state, id) => ({ ...state, recipeSets: without(state.recipeSets, id) });
export const findSet = (state, name) => state.recipeSets.find((set) => normalized(set.name) === normalized(name));
/** Dopisuje przepisy do zestawu o tej nazwie, a gdy go nie ma, tworzy nowy. */
export function addToSet(state, name, recipeIds) {
  const set = findSet(state, name) ?? { id: newId(), name: name.trim(), recipeIds: [] };
  return saveSet(state, { ...set, recipeIds: [...new Set([...set.recipeIds, ...recipeIds])] });
}

export const saveGroup = (state, group) => ({ ...state, substituteGroups: upsert(state.substituteGroups, [group]) });
export const deleteGroup = (state, id) => ({ ...state, substituteGroups: without(state.substituteGroups, id) });

export const savePerson = (state, person) => ({ ...state, people: upsert(state.people, [person]) });
/** Usuwa osobę i jej porcje, a także posiłki, których nie je już nikt inny. */
export const deletePerson = (state, id) => ({
  ...state,
  people: without(state.people, id),
  mealPlan: state.mealPlan.map((entry) => (id in entry.portions ? withoutPerson(entry, id) : entry)).filter((entry) => eatersOf(entry).length),
});

export const saveList = (state, list) => ({ ...state, shoppingLists: upsert(state.shoppingLists, [list]) });
export const deleteList = (state, id) => ({ ...state, shoppingLists: without(state.shoppingLists, id) });
export const editList = (state, id, change) => ({ ...state, shoppingLists: update(state.shoppingLists, id, change) });

// --- Import ---

/** Dodaje lub zastępuje rekordy wyliczone przez planImport. */
export function applyImport(state, data) {
  const people = upsert(state.people, data.people);
  const known = new Set(people.map((person) => person.id));
  const entries = data.mealPlan.map((entry) => Object.keys(entry.portions).filter((id) => !known.has(id)).reduce(withoutPerson, entry));
  const next = {
    ...saveIngredients(state, data.ingredients, data.priceHistory),
    substituteGroups: upsert(state.substituteGroups, data.substituteGroups),
    recipes: upsert(state.recipes, data.recipes),
    shoppingLists: upsert(state.shoppingLists, data.shoppingLists),
    people,
    recipeSets: upsert(state.recipeSets, data.recipeSets),
    mealPlan: upsert(state.mealPlan, entries),
    goal: data.goal ?? state.goal,
  };
  return editPantry(next, new Set(data.pantry.map((batch) => batch.ingredientId)), (id) => data.pantry.filter((batch) => batch.ingredientId === id));
}
