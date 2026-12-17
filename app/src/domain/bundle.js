// Plik wymiany "moje-menu" - ten sam format, którego używa aplikacja na Androida.
// Plik pochodzi z zewnątrz, więc każda wartość jest sprawdzana, zanim trafi do danych aplikacji.
import { CATEGORIES, MEAL_TYPES, indexById, unique } from './model.js';
import { isDate } from './dates.js';

export const FORMAT = 'moje-menu';
/** 2 dopuszcza ułamkowe porcje, 3 - kilka partii składnika w spiżarni, 4 - porcje domowników. */
export const VERSION = 4;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** Dane aplikacji poza ustawieniami; kształt jest wspólny dla stanu, importu i eksportu. */
export const EMPTY = Object.freeze({
  ingredients: [], substituteGroups: [], recipes: [], shoppingLists: [], mealPlan: [], pantry: [], goal: null, people: [], priceHistory: [], recipeSets: [],
});

/** reason: 'not-a-bundle' | 'newer-version' | 'corrupted' */
export class BundleError extends Error {
  constructor(reason, cause) {
    super(`${reason}${cause ? `: ${cause.message}` : ''}`, { cause });
    this.reason = reason;
  }
}

// --- Odczyt ---

function check(valid, what, value) {
  if (!valid) throw new TypeError(`Niepoprawne pole ${what}: ${JSON.stringify(value)}`);
  return value;
}
const text = (value, what) => check(typeof value === 'string' && value.trim() !== '', what, value);
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const notNegative = (value, what) => check(isNumber(value) && value >= 0, what, value);
const positive = (value, what) => check(isNumber(value) && value > 0, what, value);
const portion = (value, what) => check(isNumber(value) && value > 0 && value <= 1000, what, value);
const date = (value) => check(typeof value === 'string' && isDate(value), 'data', value);
const optional = (read) => (value, what) => (value == null ? null : read(value, what));
const list = (value, read) => check(value == null || Array.isArray(value), 'lista', value)?.map(read) ?? [];
const oneOf = (allowed, value, fallback) => (allowed.includes(value) ? value : fallback);
const string = (value) => check(typeof value === 'string', 'tekst', value);

const readUnit = (unit) => ({ name: text(unit.name, 'miara'), grams: positive(unit.grams, 'miara') });
const readGoal = optional((goal) => ({
  kcal: positive(goal.kcal, 'kcal'),
  ...Object.fromEntries(['protein', 'carbs', 'fat', 'fiber', 'sugar', 'salt'].map((key) => [key, optional(notNegative)(goal[key], key)])),
}));

const readIngredient = (i) => ({
  id: text(i.id, 'id'),
  name: text(i.name, 'nazwa'),
  category: oneOf(CATEGORIES, i.category, 'OTHER'),
  ...Object.fromEntries(['kcal', 'protein', 'carbs', 'fat'].map((key) => [key, notNegative(i[key], key)])),
  ...Object.fromEntries(['fiber', 'sugar', 'salt'].map((key) => [key, optional(notNegative)(i[key], key)])),
  units: unique(list(i.units, readUnit), (unit) => unit.name),
  skipShopping: i.skipShopping === true,
  barcodes: unique(list(i.barcodes, (b) => ({ code: text(b.code, 'kod'), packageGrams: positive(b.packageGrams, 'opakowanie') })), (b) => b.code),
  price: optional((price) => ({ amount: notNegative(price.amount, 'cena'), grams: positive(price.grams, 'cena') }))(i.price),
});

function readEntry(entry) {
  const portions = Object.fromEntries(Object.entries(entry.portions ?? {}).map(([id, value]) => [id, portion(value, 'porcje')]));
  const others = Object.keys(portions);
  const servings = entry.servings === 0 && others.length ? 0 : portion(entry.servings ?? 1, 'porcje');
  // Pliki sprzed wersji 1.8 nie mają eatenBy: wtedy "zjedzone" dotyczy wszystkich
  const eatenBy = others.filter((id) => (entry.eatenBy == null ? entry.eaten === true : entry.eatenBy.includes(id)));
  return {
    id: text(entry.id, 'id'), date: date(entry.date), mealType: oneOf(MEAL_TYPES, entry.mealType, 'SNACK'),
    recipeId: string(entry.recipeId), servings, eaten: entry.eaten === true && servings > 0, portions, eatenBy,
  };
}

/** Składniki i przepisy wskazujemy przez id, więc muszą istnieć w pliku. */
function readContent(raw, hasPhoto) {
  const ingredients = list(raw.ingredients, readIngredient);
  const known = indexById(ingredients);
  const ingredientId = (id) => check(known.has(id), 'składnik', id) && id;
  return {
    ingredients,
    substituteGroups: list(raw.substituteGroups, (group) => ({
      id: text(group.id, 'id'), name: text(group.name, 'nazwa'),
      members: unique(list(group.members, (member) => ({
        ingredientId: ingredientId(member.ingredientId), equivalentGrams: optional(positive)(member.equivalentGrams, 'ilość'),
      })), (member) => member.ingredientId),
    })),
    recipes: list(raw.recipes, (recipe) => ({
      id: text(recipe.id, 'id'), name: text(recipe.name, 'nazwa'), mealType: oneOf(MEAL_TYPES, recipe.mealType, 'SNACK'),
      servings: portion(recipe.servings ?? 1, 'porcje'),
      items: list(recipe.items, (item) => ({
        ingredientId: ingredientId(item.ingredientId), grams: notNegative(item.grams, 'ilość'),
        unit: optional(string)(item.unit), section: optional(string)(item.section),
      })),
      steps: list(recipe.steps, string), notes: string(recipe.notes ?? ''), favorite: recipe.favorite === true,
      tags: unique(list(recipe.tags, string).map((tag) => tag.trim()).filter(Boolean)),
      photo: hasPhoto(recipe.photo) ? recipe.photo : null,
    })),
    recipeSets: list(raw.recipeSets, (set) => ({ id: text(set.id, 'id'), name: text(set.name, 'nazwa'), recipeIds: unique(list(set.recipeIds, string)) })),
    shoppingLists: list(raw.shoppingLists, (shopping) => ({
      id: text(shopping.id, 'id'), name: text(shopping.name, 'nazwa'), createdAt: notNegative(shopping.createdAt ?? 0, 'czas'),
      items: unique(list(shopping.items, (item) => ({
        id: text(item.id, 'id'), name: text(item.name, 'nazwa'), category: oneOf(CATEGORIES, item.category, 'OTHER'),
        grams: optional(notNegative)(item.grams, 'ilość'), unit: optional(readUnit)(item.unit), checked: item.checked === true,
        ingredientId: optional(string)(item.ingredientId), stocked: item.stocked === true,
      })), (item) => item.id),
    })),
    mealPlan: list(raw.mealPlan, readEntry),
    pantry: unique(list(raw.pantry, (batch) => ({
      ingredientId: ingredientId(batch.ingredientId), grams: positive(batch.grams, 'ilość'), expiresOn: optional(date)(batch.expiresOn),
    })), (batch) => `${batch.ingredientId} ${batch.expiresOn}`),
    goal: readGoal(raw.goal),
    people: list(raw.people, (person) => ({ id: text(person.id, 'id'), name: text(person.name, 'imię'), goal: readGoal(person.goal) })),
    priceHistory: unique(list(raw.ingredients, (i) => list(i.priceHistory, (point) => ({
      ingredientId: i.id, date: date(point.date), amount: notNegative(point.amount, 'cena'), grams: positive(point.grams, 'cena'),
    }))).flat(), (point) => `${point.ingredientId} ${point.date}`),
  };
}

const toHex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
/** Nazwa zdjęcia to skrót jego treści, więc to samo zdjęcie ma wszędzie tę samą nazwę. */
export const photoName = async (bytes) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));

/** Nazwa musi zgadzać się z treścią, więc plik z zewnątrz nie podmieni cudzego zdjęcia. */
async function readPhotos(raw) {
  const photos = new Map();
  for (const { name, data } of list(raw, (photo) => photo)) {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    if (bytes.length <= MAX_PHOTO_BYTES && name === (await photoName(bytes))) photos.set(name, bytes);
  }
  return photos;
}

/** Zwraca {data, photos: Map nazwa -> bajty}; rzuca BundleError. */
export async function decodeBundle(source) {
  let raw;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new BundleError('not-a-bundle', error);
  }
  if (raw?.format !== FORMAT) throw new BundleError('not-a-bundle');
  if (raw.version > VERSION) throw new BundleError('newer-version');
  try {
    const photos = await readPhotos(raw.photos);
    return { data: readContent(raw, (name) => photos.has(name)), photos };
  } catch (error) {
    throw new BundleError('corrupted', error);
  }
}

// --- Zapis ---

/** Najniższa wersja, która bez strat pomieści dane - dzięki temu plik odczyta też starsza aplikacja. */
function requiredVersion(data) {
  if (data.mealPlan.some((entry) => Object.keys(entry.portions).length)) return 4;
  if (unique(data.pantry, (batch) => batch.ingredientId).length < data.pantry.length) return 3;
  return [...data.recipes, ...data.mealPlan].some(({ servings }) => servings % 1) ? 2 : 1;
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function encodeBundle(part, photos = new Map(), now = Date.now()) {
  const data = { ...EMPTY, ...part };
  const prices = groupPrices(data.priceHistory);
  const content = {
    format: FORMAT,
    version: requiredVersion(data),
    exportedAt: now,
    ingredients: data.ingredients.map((ingredient) => ({
      ...ingredient, priceHistory: (prices.get(ingredient.id) ?? []).map(({ date, amount, grams }) => ({ date, amount, grams })),
    })),
    substituteGroups: data.substituteGroups,
    recipes: data.recipes,
    shoppingLists: data.shoppingLists,
    // used (co posiłek zabrał ze spiżarni) dotyczy tylko tego telefonu
    mealPlan: data.mealPlan.map(({ used: _, eatenBy, ...entry }) => (Object.keys(entry.portions).length ? { ...entry, eatenBy } : entry)),
    pantry: data.pantry,
    goal: data.goal,
    photos: [...photos].map(([name, bytes]) => ({ name, data: toBase64(bytes) })),
    people: data.people,
    recipeSets: data.recipeSets,
  };
  // Aplikacja na Androida pomija puste pola; null w polu bez wartości domyślnej odrzuciłaby
  return JSON.stringify(content, (_, value) => value ?? undefined);
}

function groupPrices(points) {
  const groups = new Map();
  for (const point of points) groups.set(point.ingredientId, [...(groups.get(point.ingredientId) ?? []), point]);
  return groups;
}

/** Wybrane części danych do eksportu; zawsze z kompletem potrzebnych składników i przepisów. */
export function selectParts(data, parts) {
  const withPlan = parts.has('mealPlan');
  const planned = new Set(data.mealPlan.map((entry) => entry.recipeId));
  const recipes = parts.has('recipes') ? data.recipes : withPlan ? data.recipes.filter((recipe) => planned.has(recipe.id)) : [];
  const pantry = parts.has('pantry') ? data.pantry : [];
  const all = parts.has('ingredients');
  const used = new Set([...usedIngredients(recipes), ...pantry.map((batch) => batch.ingredientId)]);
  return {
    ingredients: all ? data.ingredients : data.ingredients.filter((ingredient) => used.has(ingredient.id)),
    substituteGroups: all ? data.substituteGroups : [],
    recipes,
    shoppingLists: parts.has('shoppingLists') ? data.shoppingLists : [],
    mealPlan: withPlan ? data.mealPlan : [],
    pantry,
    goal: parts.has('goal') ? data.goal : null,
    people: withPlan || parts.has('goal') ? data.people : [],
    priceHistory: all ? data.priceHistory : [],
    recipeSets: parts.has('recipes') ? data.recipeSets : [],
  };
}
const usedIngredients = (recipes) => recipes.flatMap((recipe) => recipe.items.map((item) => item.ingredientId));

/** Udostępnienie wybranych przepisów; "ulubione" i ceny to prywatne informacje nadawcy. */
export function shareRecipes(data, recipes) {
  const used = new Set(usedIngredients(recipes));
  return {
    ingredients: data.ingredients.filter((ingredient) => used.has(ingredient.id)).map((ingredient) => ({ ...ingredient, price: null })),
    recipes: recipes.map((recipe) => ({ ...recipe, favorite: false })),
  };
}

/** Stan spiżarni nadawcy nie dotyczy odbiorcy listy. */
export const shareList = (list) => ({ shoppingLists: [{ ...list, items: list.items.map((item) => ({ ...item, stocked: false })) }] });
