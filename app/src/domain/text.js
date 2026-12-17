// Czytelny zapis liczb i ilości po polsku, np. "2 łyżki (20 g)" albo "1,25 kg".

/** mianownik l. poj., mianownik l. mn. (2-4), dopełniacz l. mn. (5+), dopełniacz l. poj. (ułamki) */
const INFLECTIONS = new Map([
  ['sztuka', 'sztuki', 'sztuk', 'sztuki'],
  ['przepis', 'przepisy', 'przepisów', 'przepisu'],
  ['łyżka', 'łyżki', 'łyżek', 'łyżki'],
  ['łyżeczka', 'łyżeczki', 'łyżeczek', 'łyżeczki'],
  ['szklanka', 'szklanki', 'szklanek', 'szklanki'],
  ['opakowanie', 'opakowania', 'opakowań', 'opakowania'],
  ['plaster', 'plastry', 'plastrów', 'plastra'],
  ['kromka', 'kromki', 'kromek', 'kromki'],
  ['garść', 'garści', 'garści', 'garści'],
  ['szczypta', 'szczypty', 'szczypt', 'szczypty'],
  ['ząbek', 'ząbki', 'ząbków', 'ząbka'],
  ['kostka', 'kostki', 'kostek', 'kostki'],
  ['łodyga', 'łodygi', 'łodyg', 'łodygi'],
  ['porcja', 'porcje', 'porcji', 'porcji'],
].map((forms) => [forms[0], forms]));

export const KNOWN_UNITS = [...INFLECTIONS.keys()];

/** Zaokrągla połówki w górę na zapisie dziesiętnym, więc 1,005 daje 1,01 mimo błędu zapisu binarnego. */
function round(value, decimals) {
  const text = String(Math.abs(value));
  if (text.includes('e')) return Number(value.toFixed(decimals));
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length <= decimals) return value;
  const digits = Number(whole + fraction.slice(0, decimals)) + (fraction[decimals] >= '5' ? 1 : 0);
  return (Math.sign(value) * digits) / 10 ** decimals;
}

export const number = (value, decimals = 1) => String(round(value, decimals) || 0).replace('.', ',');
export const money = (zloty) => `${round(zloty, 2).toFixed(2).replace('.', ',')} zł`;
export const weight = (grams) =>
  grams >= 1000 ? `${number(grams / 1000, 2)} kg` : `${number(grams, grams < 10 ? 2 : 0)} g`;

export function count(value, unitName) {
  const text = number(value, 2);
  const forms = INFLECTIONS.get(unitName);
  if (!forms) return `${text} ${unitName}`;
  const whole = Math.round(value);
  const ten = whole % 10;
  const hundred = whole % 100;
  let form = forms[2];
  if (Math.abs(value - whole) > 0.004) form = forms[3];
  else if (whole === 1) form = forms[0];
  else if (ten >= 2 && ten <= 4 && !(hundred >= 12 && hundred <= 14)) form = forms[1];
  return `${text} ${form}`;
}

export const recipeAmount = (grams, unit) =>
  unit ? `${count(grams / unit.grams, unit.name)} (${weight(grams)})` : weight(grams);

/** Na zakupach liczbę sztuk zaokrąglamy w górę do połówek - lepiej kupić odrobinę więcej. */
export function shoppingAmount(grams, unit) {
  if (grams == null) return '';
  if (!unit) return weight(grams);
  return `${weight(grams)} (ok. ${count(Math.ceil((grams / unit.grams) * 2 - 0.05) / 2, unit.name)})`;
}

/** Liczba wpisana przez użytkownika (z przecinkiem lub kropką) albo null. */
export function parseAmount(text) {
  const clean = text.trim().replaceAll(' ', '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return null;
  const value = Number(clean);
  return value <= 1_000_000 ? value : null;
}

const collator = new Intl.Collator('pl');
/** Kopia posortowana zgodnie z polskim alfabetem. */
export const sortedByName = (items, name = (item) => item.name) =>
  [...items].sort((a, b) => collator.compare(name(a), name(b)));

/** Postać do porównywania: bez wielkości liter, znaków diakrytycznych i zbędnych spacji. */
export const normalized = (text) =>
  text.trim().toLocaleLowerCase('pl').replaceAll('ł', 'l').normalize('NFD').replace(/\p{Mn}+/gu, '').replace(/\s+/g, ' ');

/** Każde słowo zapytania musi wystąpić w tekście (w dowolnej kolejności). */
export function matchesQuery(text, query) {
  const haystack = normalized(text);
  return normalized(query).split(' ').every((word) => haystack.includes(word));
}

const N = String.raw`\d+(?:[.,]\d+)?`;
const TIMER = new RegExp(
  String.raw`(?<![\d.,])(?:(${N})(?:\s*[-–]\s*${N})?|(?<=przez |ok\. |około |jeszcze )(?=minutę|godzinę))` +
    String.raw`\s*(sekund\p{L}*|sek(?!\p{L})|s(?!\p{L})|minut\p{L}*|min(?!\p{L})|godzin\p{L}*|godz(?!\p{L})|h(?!\p{L}))`,
  'giu',
);

/** Czasy z opisu kroku, np. "gotujemy 5-7 minut". Dla zakresu przyjmuje dolną granicę. */
export function findTimers(step) {
  const timers = new Map();
  for (const [match, amount, unit] of step.matchAll(TIMER)) {
    const factor = { s: 1, m: 60 }[unit[0].toLowerCase()] ?? 3600;
    const seconds = Math.trunc(Number((amount ?? '1').replace(',', '.')) * factor);
    const label = match.trim();
    if (seconds >= 1 && seconds <= 24 * 3600) timers.set(`${label} ${seconds}`, { label, seconds });
  }
  return [...timers.values()];
}
