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

/** Odchyłka od celu. Niedobór białka boli bardziej niż nadmiar; w węglowodanach i tłuszczu odwrotnie. */
export function distance(total, goal) {
  const part = (value, target, under, over) => {
    if (target == null || target <= 0) return 0;
    const relative = (value - target) / target;
    return relative < 0 ? -relative * under : relative * over;
  };
  return part(total.kcal, goal.kcal, 4, 5) + part(total.protein, goal.protein, 1.5, 0.3) +
    part(total.carbs, goal.carbs, 0.5, 1) + part(total.fat, goal.fat, 0.5, 1) +
    part(total.fiber ?? 0, goal.fiber, 0.7, 0) + part(total.sugar ?? 0, goal.sugar, 0, 0.7) +
    part(total.salt ?? 0, goal.salt, 0, 0.7);
}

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
 * Dobiera przepisy i porcje tak, by dzień trafił w cel. Pełny przegląd to miliony kombinacji, więc szukamy lokalnie:
 * dla każdego przepisu jako punktu wyjścia poprawiamy kolejno posiłki, aż żadna pojedyncza zmiana nie pomaga.
 *
 * slots - rodzaje posiłków do ułożenia; fixed - to, co w tym dniu już jest ustalone; recent - przepisy z sąsiednich dni;
 * seen - zestawy przepisów (Set id) już pokazane; pantry - zapasy albo null.
 * Zwraca [{mealType, recipe, servings}] albo null, gdy nie ma z czego ułożyć nowej propozycji.
 */
export function suggestDay(recipes, { slots, goal, ingredients, groups = [], fixed = ZERO, recent = new Set(), seen = [], pantry = null, expiring = new Set() }) {
  const penaltyOf = penalties(recipes, { recent, seen, pantry, expiring, groups, ingredients });
  const perServing = new Map(recipes.map((recipe) => [recipe.id, recipeNutrition(recipe, ingredients)]));
  const options = MEAL_TYPES.filter((type) => slots.has(type)).map((mealType) =>
    recipes.filter((recipe) => recipe.mealType === mealType).flatMap((recipe) =>
      SERVINGS.map((servings) => ({
        mealType, recipe, servings,
        nutrition: scaleNutrition(perServing.get(recipe.id), servings), penalty: penaltyOf(recipe, servings),
      }))));
  if (!options.length || options.some((slot) => !slot.length)) return null;

  const score = (day) =>
    distance(day.reduce((sum, option) => addNutrition(sum, option.nutrition), fixed), goal) + day.reduce((sum, option) => sum + option.penalty, 0);

  /** Przepis start zostaje na swoim miejscu (zmieniają się najwyżej jego porcje), reszta jest dobierana. */
  const improve = (startSlot, start) => {
    const day = options.map((slot) => slot.find((option) => option.servings === 1));
    day[startSlot] = start;
    let best = score(day);
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const before = best;
      options.forEach((slot, index) => {
        for (const candidate of slot) {
          if (index === startSlot && candidate.recipe.id !== start.recipe.id) continue;
          const previous = day[index];
          day[index] = candidate;
          const value = score(day);
          if (value < best) best = value;
          else day[index] = previous;
        }
      });
      if (best === before) break;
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

// --- Filtr po składnikach ---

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
