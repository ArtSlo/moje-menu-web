// Zamienniki, "co ugotuję" i układanie dnia pod cel. Wyniki są powtarzalne i takie same jak w aplikacji na Androida.
import { ZERO, addNutrition, nutritionFor, recipeNutrition, scaleNutrition, sumBy, sumNutrition, unique, unitOf, MEAL_TYPES } from './model.js';

// --- Zamienniki ---

function sameKcalGrams(item, target, ingredients) {
  return target.kcal > 0 ? (nutritionFor(ingredients.get(item.ingredientId), item.grams).kcal / target.kcal) * 100 : null;
}

/** Dotychczasową miarę zachowujemy tylko, jeśli nowy składnik też ją ma. */
const replaced = (item, target, grams) =>
  ({ ingredientId: target.id, grams, unit: unitOf(target, item.unit)?.name ?? null, section: item.section });

/** Propozycje zamian ze wszystkich grup składnika: według tabeli wymienników albo (sameKcal) tak, by zachować kalorie. */
export function substitutions(item, groups, ingredients, sameKcal = false) {
  const found = groups.flatMap((group) => {
    const source = group.members.find((member) => member.ingredientId === item.ingredientId);
    if (!source) return [];
    return group.members.filter((member) => member !== source).flatMap((member) => {
      const target = ingredients.get(member.ingredientId);
      const inTable = source.equivalentGrams != null && member.equivalentGrams != null && source.equivalentGrams > 0;
      const grams = sameKcal ? sameKcalGrams(item, target, ingredients)
        : inTable ? (item.grams * member.equivalentGrams) / source.equivalentGrams : item.grams;
      return grams == null ? [] : [{ groupName: group.name, item: replaced(item, target, grams) }];
    });
  });
  return unique(found, (substitution) => substitution.item.ingredientId);
}

/** Zamiana na dowolny składnik spoza grup; przy zerowej kaloryczności zostaje ta sama gramatura. */
export const substituteWith = (item, target, ingredients) =>
  replaced(item, target, sameKcalGrams(item, target, ingredients) ?? item.grams);

// --- Co ugotuję z tego, co mam ---

/** 95 g zamiast 100 g nie przeszkadza w gotowaniu. */
const TOLERANCE = 0.95;

function matchPantry(recipe, { ingredients, groups, stock: pantry, servings, ignoreSpices, expiring }) {
  const stock = new Map(pantry);
  const has = (id, grams) => (stock.get(id) ?? 0) >= grams * TOLERANCE;
  const take = (id, grams) => stock.set(id, (stock.get(id) ?? 0) - grams);
  const needs = unique(recipe.items, (item) => item.ingredientId)
    .filter(({ ingredientId }) => {
      const ingredient = ingredients.get(ingredientId);
      return !ingredient.skipShopping && !(ignoreSpices && ingredient.category === 'SPICES');
    })
    .map((first) => ({
      ...first,
      grams: recipe.items.filter((item) => item.ingredientId === first.ingredientId).reduce((sum, item) => sum + item.grams, 0) * (servings / recipe.servings),
    }));

  // Najpierw rezerwujemy właściwe składniki, aby zamiennik nie zabrał zapasu potrzebnego gdzie indziej
  const enough = needs.filter((need) => has(need.ingredientId, need.grams));
  const short = needs.filter((need) => !enough.includes(need));
  enough.forEach((need) => take(need.ingredientId, need.grams));
  const missing = [];
  const swaps = [];
  for (const need of short) {
    const swap = substitutions(need, groups, ingredients).map(({ item }) => item).find((item) => has(item.ingredientId, item.grams));
    if (swap) {
      take(swap.ingredientId, swap.grams);
      swaps.push({ ingredientId: need.ingredientId, item: swap });
    } else {
      missing.push({ ingredientId: need.ingredientId, grams: need.grams - (stock.get(need.ingredientId) ?? 0) });
    }
  }
  const used = [...enough.map((need) => need.ingredientId), ...swaps.map((swap) => swap.item.ingredientId)];
  return {
    recipe, required: needs.length, available: needs.length - missing.length, missing, swaps,
    expiring: used.filter((id) => expiring.has(id)),
  };
}

/**
 * Od przepisów, do których brakuje najmniej, a przy remisie od zużywających kończące się produkty.
 * expiringFirst odwraca te dwa kryteria. Zapasy: [{ingredientId, grams}] bez przeterminowanych.
 */
export function rankByPantry(recipes, { pantry, groups, ingredients, servings, ignoreSpices, expiring = new Set(), expiringFirst = false }) {
  const stock = sumBy(pantry, (batch) => batch.ingredientId, (batch) => batch.grams);
  return recipes
    .map((recipe) => matchPantry(recipe, { ingredients, groups, stock, servings, ignoreSpices, expiring }))
    // Przepis, z którego nie mamy nic, nie jest odpowiedzią na pytanie
    .filter((match) => match.available > 0)
    .sort((a, b) =>
      (expiringFirst ? b.expiring.length - a.expiring.length : 0) || a.missing.length - b.missing.length ||
      b.expiring.length - a.expiring.length || a.swaps.length - b.swaps.length || b.required - a.required);
}

// --- Układanie dnia ---

export const SERVINGS = [0.5, 1, 1.5, 2];
const MAX_ROUNDS = 10;

/** [wartość, waga niedoboru, waga nadmiaru]. Niedobór białka boli bardziej niż nadmiar; w węglowodanach i tłuszczu odwrotnie. */
const WEIGHTS = [['kcal', 4, 5], ['protein', 1.5, 0.3], ['carbs', 0.5, 1], ['fat', 0.5, 1], ['fiber', 0.7, 0], ['sugar', 0, 0.7], ['salt', 0, 0.7]];
const valuesOf = (nutrition) => WEIGHTS.map(([key]) => nutrition[key] ?? 0);

/** Funkcja (a, b, count) -> odchyłka sumy wartości a + b od celu; liczy się count pierwszych wartości z WEIGHTS. */
function distanceFrom(goal) {
  const targets = valuesOf(goal);
  return (a, b, count = WEIGHTS.length) => {
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const target = targets[i];
      if (target <= 0) continue;
      const relative = (a[i] + b[i] - target) / target;
      sum += relative < 0 ? -relative * WEIGHTS[i][1] : relative * WEIGHTS[i][2];
    }
    return sum;
  };
}
const NOTHING = valuesOf(ZERO);
export const distance = (total, goal) => distanceFrom(goal)(valuesOf(total), NOTHING);

/** Pierwszy element o najmniejszej wartości. */
function minBy(items, value) {
  let best = null;
  let lowest = Infinity;
  for (const item of items) {
    const current = value(item);
    if (best === null || current < lowest) [best, lowest] = [item, current];
  }
  return best;
}

/** Upodobania są słabsze od celu: wszystkie razem ważą tyle, co kilka procent kalorii. */
function penalties(recipes, { recent, seen, pantry, expiring, groups, ingredients }) {
  const shown = sumBy(seen.flatMap((day) => [...day]), (id) => id, () => 1);
  const matches = new Map(!pantry?.length ? [] : SERVINGS.flatMap((servings) =>
    rankByPantry(recipes, { pantry, groups, ingredients, servings, ignoreSpices: true, expiring })
      .map((match) => [`${match.recipe.id} ${servings}`, match])));
  return (recipe, servings) => {
    const match = matches.get(`${recipe.id} ${servings}`);
    return 0.04 * Math.abs(servings - 1) + (recent.has(recipe.id) ? 0.1 : 0) + 0.06 * (shown.get(recipe.id) ?? 0) -
      (recipe.favorite ? 0.03 : 0) -
      (match ? (0.1 * match.available) / match.required + 0.04 * match.expiring.length : 0);
  };
}

/**
 * Szuka w jednym posiłku opcji najlepszej do reszty dnia (rest: {values, penalty}); przy remisie zostaje current, a potem
 * wygrywa wcześniejsza. Same kalorie dają dolną granicę oceny, więc przeglądamy opcje od najbliższych brakującym kaloriom
 * i kończymy, gdy dalsze nie mają szans. only ogranicza wybór do podanych opcji.
 */
function bestOption(options, goal, distanceOf) {
  const byKcal = [...options].sort((a, b) => a.values[0] - b.values[0] || a.index - b.index);
  const lowestPenalty = byKcal.reduce((lowest, option) => Math.min(lowest, option.penalty), Infinity);
  return (rest, current, only) => {
    let best = current;
    let lowest = distanceOf(rest.values, current.values) + rest.penalty + current.penalty;
    const consider = (option) => {
      const value = distanceOf(rest.values, option.values) + rest.penalty + option.penalty;
      if (value < lowest || (value === lowest && best !== current && option.index < best.index)) [best, lowest] = [option, value];
    };
    if (only) {
      only.forEach(consider);
      return best;
    }
    const hasChance = (option) => distanceOf(rest.values, option.values, 1) + rest.penalty + lowestPenalty <= lowest + ROUNDING;
    const middle = firstAtLeast(byKcal, goal.kcal - rest.values[0]);
    for (let i = middle; i < byKcal.length && hasChance(byKcal[i]); i++) consider(byKcal[i]);
    for (let i = middle - 1; i >= 0 && hasChance(byKcal[i]); i--) consider(byKcal[i]);
    return best;
  };
}
const ROUNDING = 1e-9;

/** Wyszukiwanie binarne w opcjach posortowanych po kaloriach. */
function firstAtLeast(byKcal, kcal) {
  let low = 0;
  let high = byKcal.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (byKcal[middle].values[0] < kcal) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Dobiera przepisy i porcje tak, by dzień trafił w cel. Pełny przegląd to miliony kombinacji, więc szukamy lokalnie:
 * dla każdego przepisu jako punktu wyjścia poprawiamy kolejno posiłki, aż żadna pojedyncza zmiana nie pomaga.
 *
 * slots - rodzaje posiłków do ułożenia; fixed - to, co w tym dniu już jest ustalone; recent - przepisy z sąsiednich dni;
 * seen - zestawy przepisów (Set id) już pokazane; pantry - zapasy albo null.
 * Zwraca [{mealType, recipe, servings}] albo null, gdy nie ma z czego ułożyć nowej propozycji.
 */
export function suggestDay(recipes, { slots, goal, ingredients, groups = [], fixed = ZERO, recent = new Set(), seen = [], pantry = null, expiring = new Set() }) {
  const penaltyOf = penalties(recipes, { recent, seen, pantry, expiring, groups, ingredients });
  const options = MEAL_TYPES.filter((type) => slots.has(type)).map((mealType) =>
    recipes.filter((recipe) => recipe.mealType === mealType).flatMap((recipe) => {
      const perServing = recipeNutrition(recipe, ingredients);
      return SERVINGS.map((servings) => (
        { mealType, recipe, servings, values: valuesOf(scaleNutrition(perServing, servings)), penalty: penaltyOf(recipe, servings) }));
    }).map((option, index) => ({ ...option, index })));
  if (!options.length || options.some((slot) => !slot.length)) return null;

  const distanceOf = distanceFrom(goal);
  const start = valuesOf(fixed);
  const searches = options.map((slot) => bestOption(slot, goal, distanceOf));
  /** Suma dnia bez posiłku o numerze skipped. */
  const sumOf = (day, skipped) => {
    const values = [...start];
    let penalty = 0;
    day.forEach((option, index) => {
      if (index === skipped) return;
      for (let i = 0; i < values.length; i++) values[i] += option.values[i];
      penalty += option.penalty;
    });
    return { values, penalty };
  };
  const score = (day) => {
    const { values, penalty } = sumOf(day);
    return distanceOf(values, NOTHING) + penalty;
  };

  /** Przepis first zostaje na swoim miejscu (zmieniają się najwyżej jego porcje), reszta jest dobierana. */
  const improve = (startSlot, first) => {
    const day = options.map((slot) => slot.find((option) => option.servings === 1));
    day[startSlot] = first;
    const ownServings = options[startSlot].filter((option) => option.recipe === first.recipe);
    // Posiłek dobrany do niezmienionej reszty dnia już się nie zmieni, więc wystarczy jedno okrążenie bez zmian
    for (let step = 0, unchanged = 0; step < MAX_ROUNDS * day.length && unchanged < day.length; step++) {
      const slot = step % day.length;
      const best = searches[slot](sumOf(day, slot), day[slot], slot === startSlot ? ownServings : null);
      unchanged = best === day[slot] ? unchanged + 1 : 0;
      day[slot] = best;
    }
    return day;
  };

  const wasSeen = (day) => {
    const ids = new Set(day.map((option) => option.recipe.id));
    return seen.some((other) => other.size === ids.size && [...ids].every((id) => other.has(id)));
  };
  const days = options.flatMap((slot, index) => slot.filter((option) => option.servings === 1).map((start) => improve(index, start)));
  return minBy(days.filter((day) => !wasSeen(day)), score)?.map(({ mealType, recipe, servings }) => ({ mealType, recipe, servings })) ?? null;
}

/**
 * Dobiera porcje wybranych już dań (wartości jednej porcji) do celu kolejnej osoby; fixed to, co w tym dniu już je.
 * Dań jest kilka, więc sprawdzamy wszystkie kombinacje. Bez celu każdy dostaje po jednej porcji.
 */
export function fitPortions(perServing, goal, fixed = ZERO) {
  if (!goal) return perServing.map(() => 1);
  const combinations = perServing.reduce((all) => all.flatMap((head) => SERVINGS.map((servings) => [...head, servings])), [[]]);
  return minBy(combinations, (servings) =>
    distance(addNutrition(fixed, sumNutrition(perServing.map((dish, i) => scaleNutrition(dish, servings[i])))), goal) +
      0.04 * servings.reduce((sum, value) => sum + Math.abs(value - 1), 0));
}

// --- Filtry ---

/** Przepisy należące do któregokolwiek z zestawów; bez wybranych zestawów wszystkie. */
export function inSets(recipes, sets) {
  if (!sets.length) return recipes;
  const ids = new Set(sets.flatMap((set) => set.recipeIds));
  return recipes.filter((recipe) => ids.has(recipe.id));
}

/** Przepisy, w których są wszystkie podane składniki. */
export const withIngredients = (recipes, ids) =>
  (ids.length ? recipes.filter((recipe) => ids.every((id) => recipe.items.some((item) => item.ingredientId === id))) : recipes);

/** Mapa: id składnika -> w ilu przepisach występuje. */
export function ingredientUsage(recipes) {
  const usage = new Map();
  for (const recipe of recipes) {
    for (const id of new Set(recipe.items.map((item) => item.ingredientId))) usage.set(id, (usage.get(id) ?? 0) + 1);
  }
  return usage;
}
