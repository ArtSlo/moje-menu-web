// Czysta logika scalania: porównuje importowany zestaw ze stanem lokalnym i wylicza, co zapisać.
// Składniki dopasowujemy po id, a potem po nazwie, aby "Pomidor" z innego telefonu nie stał się duplikatem.
import { compareDates } from './dates.js';
import { OPTIONAL_VALUES, indexById, unique } from './model.js';
import { normalized } from './text.js';

const COPY_SUFFIX = ' (import)';
const newId = () => crypto.randomUUID();

/** Zapis niezależny od kolejności pól. */
const canonical = (value) =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item);
export const isSame = (a, b) => canonical(a) === canonical(b);

const fill = (item, other, keys) => ({ ...item, ...Object.fromEntries(keys.map((key) => [key, item[key] ?? other?.[key] ?? null])) });

/** strategy: 'mine' | 'theirs' | 'both' */
function merge(strategy) {
  const stats = { added: 0, conflicting: 0, unchanged: 0 };
  const toSave = [];
  /** Zwraca rekord, który będzie obowiązywał lokalnie po imporcie. copy: wersja obok istniejącej albo null. */
  const add = (mine, theirs, { same = isSame, copy = () => null } = {}) => {
    if (!mine) {
      stats.added++;
      toSave.push(theirs);
      return theirs;
    }
    if (same(mine, theirs)) {
      stats.unchanged++;
      return mine;
    }
    stats.conflicting++;
    if (strategy === 'theirs') {
      toSave.push(theirs);
      return theirs;
    }
    const extra = strategy === 'both' ? copy(theirs) : null;
    if (extra) toSave.push(extra);
    return mine;
  };
  return { stats, toSave, add };
}

/** Treść bez pól, które nie są różnicą w danych: ulubionych i lokalnego rozliczenia ze spiżarnią. */
const recipeContent = ({ favorite: _, ...recipe }) => recipe;
const entryContent = ({ used: _, ...entry }) => ({ ...entry, eatenBy: [...entry.eatenBy].sort() });
const setContent = (set) => ({ ...set, recipeIds: [...set.recipeIds].sort() });
const by = (content) => (a, b) => isSame(content(a), content(b));

/** Zwraca {toSave, stats}; niczego nie zmienia. */
export function planImport(incoming, local, strategy) {
  const ingredientsById = indexById(local.ingredients);
  const ingredientsByName = new Map(local.ingredients.map((ingredient) => [normalized(ingredient.name), ingredient]));
  const takenCodes = new Set(local.ingredients.flatMap((ingredient) => ingredient.barcodes.map((barcode) => barcode.code)));
  const resolved = new Map();

  const ingredients = merge(strategy);
  for (const item of unique(incoming.ingredients, (i) => i.id)) {
    const mine = ingredientsById.get(item.id) ?? ingredientsByName.get(normalized(item.name));
    // Kody, brakujące wartości i ceny uzupełniamy bez pytania: to nie konflikt. Nie odbieramy kodu innemu składnikowi.
    const newCodes = item.barcodes.filter(({ code }) => !takenCodes.has(code) && takenCodes.add(code));
    const gaps = [...OPTIONAL_VALUES, 'price'];
    const filled = mine && { ...fill(mine, item, gaps), barcodes: [...mine.barcodes, ...newCodes] };
    const theirs = mine
      ? { ...fill(item, mine, gaps), id: mine.id, skipShopping: mine.skipShopping, barcodes: filled.barcodes } // skipShopping to preferencja właściciela
      : { ...item, barcodes: newCodes };
    // Kopie składników zaśmiecałyby bazę, więc "zachowaj obie" zostawia tu wersję lokalną
    const result = ingredients.add(filled, theirs);
    if (mine && result === filled && !isSame(mine, filled)) ingredients.toSave.push(filled);
    resolved.set(item.id, result.id);
  }
  const resolve = (id) => resolved.get(id) ?? id;

  // Historia tylko się uzupełnia; przy dwóch cenach z jednego dnia zostaje nasza
  const pointKey = (point) => `${point.ingredientId} ${point.date}`;
  const knownPoints = new Set(local.priceHistory.map(pointKey));
  const points = incoming.priceHistory.filter((point) => resolved.has(point.ingredientId)).map((point) => ({ ...point, ingredientId: resolve(point.ingredientId) }));
  const newPoints = unique(points, pointKey).filter((point) => !knownPoints.has(pointKey(point)));

  const localRecipes = indexById(local.recipes);
  const recipes = merge(strategy);
  for (const recipe of unique(incoming.recipes, (r) => r.id)) {
    const mine = localRecipes.get(recipe.id);
    const theirs = {
      ...recipe,
      favorite: mine?.favorite ?? recipe.favorite,
      items: recipe.items.map((item) => ({ ...item, ingredientId: resolve(item.ingredientId) })),
      // Plik ze starszej aplikacji nie zna tagów i zdjęć - ich brak nie znaczy, że trzeba je usunąć
      tags: recipe.tags.length ? recipe.tags : mine?.tags ?? [],
      photo: recipe.photo ?? mine?.photo ?? null,
    };
    recipes.add(mine, theirs, { same: by(recipeContent), copy: (r) => ({ ...r, id: newId(), name: r.name + COPY_SUFFIX, favorite: false }) });
  }

  const localLists = indexById(local.shoppingLists);
  const lists = merge(strategy);
  /** Lista z innego telefonu wskazuje tamtejsze składniki - szukamy naszego odpowiednika po nazwie. */
  const relinked = (item) => {
    if (item.ingredientId == null) return item;
    const known = resolved.get(item.ingredientId) ?? ingredientsById.get(item.ingredientId)?.id ?? ingredientsByName.get(normalized(item.name))?.id;
    return { ...item, ingredientId: known ?? item.ingredientId };
  };
  for (const list of unique(incoming.shoppingLists, (l) => l.id)) {
    lists.add(localLists.get(list.id), { ...list, items: list.items.map(relinked) }, {
      copy: (l) => ({ ...l, id: newId(), name: l.name + COPY_SUFFIX, items: l.items.map((item) => ({ ...item, id: newId() })) }),
    });
  }

  // Domowników dopasowujemy jak składniki: po id, a potem po imieniu
  const goalGaps = OPTIONAL_VALUES;
  const personIds = new Map();
  const people = merge(strategy);
  for (const person of unique(incoming.people, (p) => p.id)) {
    const mine = local.people.find((p) => p.id === person.id) ?? local.people.find((p) => normalized(p.name) === normalized(person.name));
    const goal = person.goal ? fill(person.goal, mine?.goal, goalGaps) : mine?.goal ?? null;
    people.add(mine, { ...person, id: mine?.id ?? person.id, goal });
    personIds.set(person.id, mine?.id ?? person.id);
  }

  const knownRecipes = new Set([...localRecipes.keys(), ...incoming.recipes.map((recipe) => recipe.id)]);
  // Zestawy dopasowujemy jak domowników: po id, a potem po nazwie
  const sets = merge(strategy);
  for (const set of unique(incoming.recipeSets, (s) => s.id)) {
    const mine = local.recipeSets.find((s) => s.id === set.id) ?? local.recipeSets.find((s) => normalized(s.name) === normalized(set.name));
    const theirs = { ...set, id: mine?.id ?? set.id, recipeIds: set.recipeIds.filter((id) => knownRecipes.has(id)) };
    sets.add(mine, theirs, { same: by(setContent), copy: (s) => ({ ...s, id: newId(), name: s.name + COPY_SUFFIX }) });
  }

  const localPlan = indexById(local.mealPlan);
  const plan = merge(strategy);
  for (const entry of unique(incoming.mealPlan, (e) => e.id)) {
    if (!knownRecipes.has(entry.recipeId)) continue;
    const mine = localPlan.get(entry.id);
    const portions = Object.fromEntries(Object.entries(entry.portions).filter(([id]) => personIds.has(id)).map(([id, value]) => [personIds.get(id), value]));
    const theirs = { ...entry, portions, eatenBy: entry.eatenBy.filter((id) => personIds.has(id)).map((id) => personIds.get(id)) };
    plan.add(mine, mine?.used ? { ...theirs, used: mine.used } : theirs, { same: by(entryContent), copy: ({ used: _, ...e }) => ({ ...e, id: newId() }) });
  }

  const localGroups = indexById(local.substituteGroups);
  const groups = merge(strategy);
  for (const group of unique(incoming.substituteGroups, (g) => g.id)) {
    const members = unique(group.members.map((member) => ({ ...member, ingredientId: resolve(member.ingredientId) })), (m) => m.ingredientId);
    groups.add(localGroups.get(group.id), { ...group, members });
  }

  // Wszystkie partie składnika rozstrzygamy razem - łączenie ich po terminie podwajałoby zapas
  const pantry = merge(strategy);
  const batchesOf = (batches, id) => {
    const own = batches.filter((batch) => batch.ingredientId === id).sort((a, b) => compareDates(a.expiresOn, b.expiresOn));
    return own.length ? own : null;
  };
  const stock = incoming.pantry.map((batch) => ({ ...batch, ingredientId: resolve(batch.ingredientId) }));
  for (const id of new Set(stock.map((batch) => batch.ingredientId))) pantry.add(batchesOf(local.pantry, id), batchesOf(stock, id));

  const goal = merge(strategy);
  if (incoming.goal) goal.add(local.goal, fill(incoming.goal, local.goal, goalGaps));

  return {
    toSave: {
      ingredients: ingredients.toSave, substituteGroups: groups.toSave, recipes: recipes.toSave, shoppingLists: lists.toSave,
      mealPlan: plan.toSave, pantry: pantry.toSave.flat(), goal: goal.toSave[0] ?? null, people: people.toSave, priceHistory: newPoints,
      recipeSets: sets.toSave,
    },
    stats: {
      ingredients: ingredients.stats, substituteGroups: groups.stats, recipes: recipes.stats, shoppingLists: lists.stats,
      mealPlan: plan.stats, pantry: pantry.stats, goal: goal.stats, people: people.stats,
      priceHistory: { added: newPoints.length, conflicting: 0, unchanged: points.length - newPoints.length },
      recipeSets: sets.stats,
    },
  };
}
