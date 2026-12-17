// Tworzenie list zakupów i ich krótki zapis do kodu QR.
import { CATEGORIES, NEGLIGIBLE_GRAMS, byCategory, shoppingUnit, sumBy } from './model.js';
import { sortedByName } from './text.js';

const newId = () => crypto.randomUUID();

const ingredientItem = (ingredient, grams) => ({
  id: newId(), name: ingredient.name, category: ingredient.category, grams, unit: shoppingUnit(ingredient),
  checked: false, ingredientId: ingredient.id, stocked: false,
});
export const manualItem = (name) =>
  ({ id: newId(), name, category: 'OTHER', grams: null, unit: null, checked: false, ingredientId: null, stocked: false });

const inShopOrder = (items) => sortedByName(items).sort(byCategory);

/** Sumuje składniki wybranych przepisów [{recipe, servings}] i odejmuje zapasy [{ingredientId, grams}]. */
export function generateList(name, selections, ingredients, { pantry = [], now = Date.now() } = {}) {
  const stock = sumBy(pantry, (batch) => batch.ingredientId, (batch) => batch.grams);
  const needed = sumBy(
    selections.flatMap(({ recipe, servings }) => recipe.items.map((item) => ({ id: item.ingredientId, grams: item.grams * (servings / recipe.servings) }))),
    (item) => item.id, (item) => item.grams,
  );
  const items = [...needed]
    .map(([id, grams]) => [ingredients.get(id), grams - (stock.get(id) ?? 0)])
    .filter(([ingredient, grams]) => !ingredient.skipShopping && grams > NEGLIGIBLE_GRAMS)
    .map(([ingredient, grams]) => ingredientItem(ingredient, grams));
  return { id: newId(), name, createdAt: now, items: inShopOrder(items) };
}

/** Dopisuje braki. Składnik czekający już na kupienie dostaje większą ilość; kupionego nie ruszamy. */
export function addMissing(list, missing, ingredients) {
  const extra = new Map(missing.map((item) => [item.ingredientId, item.grams]));
  const items = list.items.map((item) => {
    if (item.checked || item.grams == null || !extra.has(item.ingredientId)) return item;
    const grams = item.grams + extra.get(item.ingredientId);
    extra.delete(item.ingredientId);
    return { ...item, grams };
  });
  return { ...list, items: [...items, ...inShopOrder([...extra].map(([id, grams]) => ingredientItem(ingredients.get(id), grams)))] };
}

/** Kupione, a jeszcze nieprzeniesione do spiżarni. */
export const itemsToStock = (list) =>
  list.items.filter((item) => item.checked && !item.stocked && item.ingredientId != null && item.grams != null);

// --- Kod QR: spakowane wiersze w Base45, bo takie znaki zajmują w QR najmniej. Odbiorca odnajduje składniki po nazwach. ---

const PREFIX = 'MM1:';
/** Tyle znaków mieści kod 97x97, który telefon jeszcze pewnie odczytuje z ekranu drugiego telefonu. */
const MAX_LENGTH = 1249;
const MAX_BYTES = 64 * 1024;
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function base45(data) {
  let out = '';
  for (let i = 0; i < data.length; i += 2) {
    const pair = i + 1 < data.length;
    let value = pair ? data[i] * 256 + data[i + 1] : data[i];
    for (let n = pair ? 3 : 2; n > 0; n--) {
      out += ALPHABET[value % 45];
      value = Math.floor(value / 45);
    }
  }
  return out;
}

function unbase45(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 3) {
    const digits = [...text.slice(i, i + 3)].map((char) => ALPHABET.indexOf(char));
    const value = digits.reduceRight((sum, digit) => sum * 45 + digit, 0);
    if (digits.length < 2 || digits.includes(-1) || value >= (digits.length === 3 ? 0x10000 : 0x100)) return null;
    if (digits.length === 3) out.push(value >> 8);
    out.push(value & 255);
  }
  return new Uint8Array(out);
}

/** Limit chroni przed danymi, które rozpakowałyby się do ogromnego rozmiaru. */
async function pipe(bytes, transform, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > limit) {
      await reader.cancel();
      throw new RangeError('Za dużo danych');
    }
    chunks.push(part.value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const clean = (text) => text.replace(/\s+/g, ' ').trim();

/** Null, gdy lista jest za długa na jeden kod. */
export async function encodeList(name, items) {
  const lines = [clean(name)];
  for (const category of new Set(items.map((item) => item.category))) {
    lines.push(`#${category}`);
    for (const item of items.filter((other) => other.category === category)) {
      const fields = [` ${clean(item.name)}`, item.grams, item.unit && clean(item.unit.name), item.unit?.grams];
      lines.push(fields.filter((field) => field != null).join('\t'));
    }
  }
  const packed = await pipe(new TextEncoder().encode(lines.join('\n')), new CompressionStream('deflate'));
  const code = PREFIX + base45(packed);
  return code.length <= MAX_LENGTH ? code : null;
}

/** Lista {name, items} albo null, gdy to nie jest kod listy z tej aplikacji. */
export async function decodeList(text) {
  const packed = text.startsWith(PREFIX) ? unbase45(text.slice(PREFIX.length)) : null;
  if (!packed) return null;
  let lines;
  try {
    lines = new TextDecoder().decode(await pipe(packed, new DecompressionStream('deflate'), MAX_BYTES)).split('\n');
  } catch {
    return null;
  }
  const amount = (field) => (Number(field) > 0 && Number(field) <= 1e6 ? Number(field) : null);
  const items = [];
  let category = 'OTHER';
  for (const line of lines.slice(1)) {
    if (line.startsWith('#')) {
      // Dział z nowszej wersji aplikacji trafia do "Inne"
      category = CATEGORIES.includes(line.slice(1)) ? line.slice(1) : 'OTHER';
      continue;
    }
    const [name, grams, unitName, unitGrams] = line.split('\t');
    if (!name.trim()) continue;
    const unit = amount(unitGrams) && unitName ? { name: unitName, grams: amount(unitGrams) } : null;
    items.push({ ...manualItem(name.trim()), category, grams: amount(grams), unit });
  }
  return lines[0].trim() && items.length ? { name: lines[0], items } : null;
}

/** Kod wpisany ręcznie: sprawdza długość i cyfrę kontrolną. UPC-A zapisujemy jak EAN-13. Null, gdy niepoprawny. */
export function normalizeBarcode(text) {
  const digits = text.replace(/\s/g, '');
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(digits)) return null;
  const code = digits.length === 12 ? `0${digits}` : digits;
  const sum = [...code.slice(0, -1)].reverse().reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(code.at(-1)) ? code : null;
}
