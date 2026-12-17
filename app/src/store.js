// Stan aplikacji w pamięci i jego trwała kopia w IndexedDB. Każda kolekcja (przepisy, plan...) to jeden rekord,
// a jedna zmiana - jedna transakcja, więc dane nigdy nie zostają zapisane w połowie.
import { EMPTY, decodeBundle, photoName } from './domain/bundle.js';
import { applyImport } from './domain/changes.js';
import { planImport } from './domain/importer.js';
import { indexById } from './domain/model.js';
import { sortedByName } from './domain/text.js';

const DATABASE = 'moje-menu';
/** Podnieś po każdej zmianie data/catalog.json (tak samo jak w aplikacji na Androida). */
const CATALOG_VERSION = 2;
const DEFAULTS = { ...EMPTY, settings: { suggestSets: [], soonDays: 3, catalog: 0, since: 0, lastBackup: 0 } };

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const finished = (transaction) => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onerror = transaction.onabort = () => reject(transaction.error);
});

let db;
let state = DEFAULTS;
let onError = console.error;
const listeners = new Set();
/** Druga karta przeglądarki dowiaduje się o zmianie, zamiast nadpisać ją starymi danymi. */
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(DATABASE) : null;

export const getState = () => state;
export const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const notify = () => listeners.forEach((listener) => listener());

/** Zmienia stan funkcją (stan) -> nowy stan i zapisuje kolekcje, które się zmieniły. */
export async function update(change) {
  const before = state;
  state = change(before);
  const changed = Object.keys(state).filter((key) => state[key] !== before[key]);
  if (!changed.length) return;
  notify();
  try {
    const transaction = db.transaction('data', 'readwrite');
    changed.forEach((key) => transaction.objectStore('data').put(state[key], key));
    await finished(transaction);
    channel?.postMessage('changed');
  } catch (error) {
    onError(error);
  }
}
export const setSettings = (settings) => update((s) => ({ ...s, settings: { ...s.settings, ...settings } }));

async function load() {
  const store = db.transaction('data').objectStore('data');
  const keys = Object.keys(DEFAULTS);
  const values = await Promise.all(keys.map((key) => done(store.get(key))));
  state = Object.fromEntries(keys.map((key, i) => [key, values[i] === undefined ? DEFAULTS[key] : values[i]]));
  state.settings = { ...DEFAULTS.settings, ...state.settings };
}

/** Wbudowany katalog składników. Aktualizacja uzupełnia braki, ale nie przywraca składników usuniętych przez użytkownika. */
async function installCatalog() {
  const { catalog } = state.settings;
  if (catalog >= CATALOG_VERSION) return;
  const response = await fetch('data/catalog.json');
  if (!response.ok) throw new Error(`Katalog składników: ${response.status}`);
  const { data } = await decodeBundle(await response.text());
  await update((s) => {
    const plan = planImport(catalog ? { ...EMPTY, ingredients: data.ingredients } : data, s, 'mine').toSave;
    const known = new Set(s.ingredients.map((ingredient) => ingredient.id));
    const toSave = catalog ? { ...plan, ingredients: plan.ingredients.filter((ingredient) => known.has(ingredient.id)) } : plan;
    return { ...applyImport(s, toSave), settings: { ...s.settings, catalog: CATALOG_VERSION, since: s.settings.since || Date.now() } };
  });
}

export async function openStore({ onSaveError }) {
  onError = onSaveError;
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => ['data', 'photos'].forEach((name) => request.result.createObjectStore(name));
  db = await done(request);
  db.onversionchange = () => db.close();
  await load();
  await installCatalog();
  await deleteUnusedPhotos();
  channel?.addEventListener('message', () => load().then(notify, onError));
}

// --- Zdjęcia ---

export async function savePhoto(bytes) {
  const name = await photoName(bytes);
  const transaction = db.transaction('photos', 'readwrite');
  transaction.objectStore('photos').put(bytes, name);
  await finished(transaction);
  return name;
}
export const readPhoto = (name) => done(db.transaction('photos').objectStore('photos').get(name));

/** Zdjęcia podanych przepisów do eksportu: nazwa -> bajty. */
export async function photosOf(recipes) {
  const names = [...new Set(recipes.map((recipe) => recipe.photo).filter(Boolean))];
  const photos = await Promise.all(names.map(async (name) => [name, await readPhoto(name)]));
  return new Map(photos.filter(([, bytes]) => bytes));
}

async function deleteUnusedPhotos() {
  const used = new Set(state.recipes.map((recipe) => recipe.photo));
  const transaction = db.transaction('photos', 'readwrite');
  const store = transaction.objectStore('photos');
  const names = await done(store.getAllKeys());
  names.filter((name) => !used.has(name)).forEach((name) => store.delete(name));
  await finished(transaction);
}

// --- Widoki danych liczone raz na każdą zmianę kolekcji ---

const derived = (collection, compute) => {
  let source;
  let result;
  return () => {
    if (state[collection] !== source) {
      source = state[collection];
      result = compute(source);
    }
    return result;
  };
};
export const ingredientIndex = derived('ingredients', indexById);
export const recipeIndex = derived('recipes', indexById);
export const allIngredients = derived('ingredients', (items) => sortedByName(items));
export const allRecipes = derived('recipes', (items) => sortedByName(items));
export const allPeople = derived('people', (items) => sortedByName(items));
export const allGroups = derived('substituteGroups', (items) => sortedByName(items));
export const allSets = derived('recipeSets', (items) => sortedByName(items));
export const allLists = derived('shoppingLists', (items) => [...items].sort((a, b) => b.createdAt - a.createdAt));
