// Reguły dotyczące pojedynczych rekordów. Kształt danych jest taki jak w pliku wymiany (docs/FORMAT_WYMIANY.md
// aplikacji na Androida): rekordy wskazują składniki i przepisy przez id, brak wartości to null.
import { addDays, compareDates } from './dates.js';

export const MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
/** Kolejność w ciągu dnia: przekąska między obiadem a kolacją. */
const DAY_ORDER = ['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER'];
export const byDayOrder = (a, b) => DAY_ORDER.indexOf(a.mealType) - DAY_ORDER.indexOf(b.mealType);

/** Kolejność działów na liście zakupów. */
export const CATEGORIES = [
  'VEGETABLES', 'FRUITS', 'BREAD', 'MEAT', 'FISH', 'DAIRY', 'FROZEN', 'GRAINS', 'PRESERVES', 'NUTS', 'FATS', 'SAUCES',
  'SPICES', 'SWEETS', 'DRINKS', 'OTHER',
];
export const byCategory = (a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category);

/** Pomija resztki z odejmowania; szczypta soli (0,25 g) nadal się liczy. */
export const NEGLIGIBLE_GRAMS = 0.01;

export const indexById = (items) => new Map(items.map((item) => [item.id, item]));
export const unique = (items, key = (item) => item) => {
  const seen = new Set();
  return items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
};
/** Mapa klucz -> suma wartości. */
export function sumBy(items, key, value) {
  const sums = new Map();
  for (const item of items) sums.set(key(item), (sums.get(key(item)) ?? 0) + value(item));
  return sums;
}

// --- Wartości odżywcze ---
// Błonnik, cukry i sól mogą być nieznane (null). Suma liczy wtedy to, co wiadomo, i jest oznaczona jako niepełna.

export const ZERO = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, salt: 0, partial: false };
export const OPTIONAL_VALUES = ['fiber', 'sugar', 'salt'];

const addOptional = (a, b) => (a == null ? b : a + (b ?? 0));
export const addNutrition = (a, b) => ({
  kcal: a.kcal + b.kcal,
  protein: a.protein + b.protein,
  carbs: a.carbs + b.carbs,
  fat: a.fat + b.fat,
  fiber: addOptional(a.fiber, b.fiber),
  sugar: addOptional(a.sugar, b.sugar),
  salt: addOptional(a.salt, b.salt),
  partial: a.partial || b.partial,
});
export const sumNutrition = (all) => all.reduce(addNutrition, ZERO);

export const scaleNutrition = (n, factor) => ({
  kcal: n.kcal * factor,
  protein: n.protein * factor,
  carbs: n.carbs * factor,
  fat: n.fat * factor,
  fiber: n.fiber == null ? null : n.fiber * factor,
  sugar: n.sugar == null ? null : n.sugar * factor,
  salt: n.salt == null ? null : n.salt * factor,
  partial: n.partial,
});

export const nutritionFor = (ingredient, grams) =>
  scaleNutrition({ ...ingredient, partial: OPTIONAL_VALUES.some((key) => ingredient[key] == null) }, grams / 100);

export const recipeNutrition = (recipe, ingredients) =>
  scaleNutrition(sumNutrition(recipe.items.map((item) => nutritionFor(ingredients.get(item.ingredientId), item.grams))), 1 / recipe.servings);

// --- Składniki i ceny ---

export const unitOf = (ingredient, name) => ingredient?.units.find((unit) => unit.name === name) ?? null;
/** Miara, która ma sens w sklepie i w szafce - nikt nie kupuje oliwy na łyżki. */
export const shoppingUnit = (ingredient) =>
  ['opakowanie', 'sztuka', 'kromka'].map((name) => unitOf(ingredient, name)).find(Boolean) ?? null;

export const priceOf = (price, grams) => (price.amount * grams) / price.grams;
/** Cena za opakowanie jest wygodniejsza do wpisania niż za kilogram, o ile znamy jego wielkość. */
export const defaultPriceGrams = (ingredient) =>
  ingredient.barcodes[0]?.packageGrams ?? unitOf(ingredient, 'opakowanie')?.grams ?? 1000;

/** Koszt pozycji [{ingredientId, grams}]: kwota i liczba składników bez ceny, których ona nie obejmuje. */
export function costOf(items, ingredients) {
  let amount = 0;
  const unpriced = new Set();
  for (const { ingredientId, grams } of items) {
    const ingredient = ingredients.get(ingredientId);
    if (!ingredient || grams == null) continue;
    if (ingredient.price) amount += priceOf(ingredient.price, grams);
    else if (!ingredient.skipShopping) unpriced.add(ingredientId);
  }
  return { amount, unpriced: unpriced.size };
}

// --- Przepisy ---

/** Gramatury składników (id -> gramy) na podaną liczbę porcji. */
export const gramsFor = (recipe, servings) =>
  sumBy(recipe.items, (item) => item.ingredientId, (item) => (item.grams * servings) / recipe.servings);

// --- Plan; osoba null to właściciel telefonu ---

export const totalServings = (entry) => entry.servings + Object.values(entry.portions).reduce((a, b) => a + b, 0);
export const servingsOf = (entry, personId) => (personId == null ? entry.servings : entry.portions[personId] ?? 0);
export const eatersOf = (entry) => [...(entry.servings > 0 ? [null] : []), ...Object.keys(entry.portions)];
export const isEatenBy = (entry, personId) => (personId == null ? entry.eaten : entry.eatenBy.includes(personId));
/** Ktoś już zjadł, więc posiłek jest ugotowany i rozliczony ze spiżarnią w całości. */
export const isCooked = (entry) => entry.eaten || entry.eatenBy.length > 0;

export function withServings(entry, personId, value) {
  if (personId == null) return { ...entry, servings: value };
  if (value > 0) return { ...entry, portions: { ...entry.portions, [personId]: value } };
  return withoutPerson(entry, personId);
}
export function withoutPerson(entry, personId) {
  const { [personId]: _, ...portions } = entry.portions;
  return { ...entry, portions, eatenBy: entry.eatenBy.filter((id) => id !== personId) };
}

// --- Spiżarnia: partie {grams, expiresOn}; składnik ma najwyżej jedną partię z danym terminem ---

export const isUsable = (batch, date) => batch.expiresOn == null || batch.expiresOn >= date;

/** W ostatnim dniu terminu produkt jest jeszcze dobry ('soon'). */
export function freshness(batch, date, soonDays) {
  if (batch.expiresOn == null) return 'fresh';
  if (batch.expiresOn < date) return 'expired';
  return batch.expiresOn <= addDays(date, soonDays) ? 'soon' : 'fresh';
}

/** Łączy partie z tym samym terminem i usuwa puste. */
export const mergeBatches = (batches) =>
  [...sumBy(batches, (batch) => batch.expiresOn, (batch) => batch.grams)]
    .map(([expiresOn, grams]) => ({ grams, expiresOn }))
    .filter((batch) => batch.grams > NEGLIGIBLE_GRAMS)
    .sort((a, b) => compareDates(a.expiresOn, b.expiresOn));

/** Zużywa gramy: najpierw najkrótszy termin, potem partie bez terminu, a przeterminowane na końcu. */
export function consume(batches, grams, date) {
  let left = grams;
  const expired = (batch) => Number(!isUsable(batch, date));
  return [...batches]
    .sort((a, b) => expired(a) - expired(b) || compareDates(a.expiresOn, b.expiresOn))
    .map((batch) => {
      const taken = Math.min(batch.grams, left);
      left -= taken;
      return { ...batch, grams: batch.grams - taken };
    });
}

/** Nadaje termin części partii, która go jeszcze nie ma. */
export function withExpiry(batches, grams, expiresOn) {
  const undated = batches.find((batch) => batch.expiresOn == null);
  if (!undated) return batches;
  const moved = Math.min(grams, undated.grams);
  return [...batches.filter((batch) => batch !== undated), { ...undated, grams: undated.grams - moved }, { grams: moved, expiresOn }];
}
