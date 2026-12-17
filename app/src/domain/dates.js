// Daty to napisy RRRR-MM-DD: sortują się i porównują wprost, bez stref czasowych.

const toUtc = (date) => new Date(`${date}T00:00:00Z`);
const fromUtc = (value) => value.toISOString().slice(0, 10);
const DAY = 86_400_000;

export const isDate = (text) => /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(+toUtc(text)) && fromUtc(toUtc(text)) === text;

export function today(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const addDays = (date, days) => fromUtc(new Date(+toUtc(date) + days * DAY));
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY);
export const weekStart = (date) => addDays(date, -((toUtc(date).getUTCDay() + 6) % 7));
export const period = (from, days) => Array.from({ length: days }, (_, i) => addDays(from, i));

const dayFormat = new Intl.DateTimeFormat('pl', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** "Niedziela, 20 grudnia" */
export const dayLabel = (date) => {
  const text = dayFormat.format(toUtc(date));
  return text[0].toLocaleUpperCase('pl') + text.slice(1);
};
/** "20.12" */
export const shortLabel = (date) => `${Number(date.slice(8))}.${date.slice(5, 7)}`;
/** "20.12.2026" */
export const dateLabel = (date) => `${shortLabel(date)}.${date.slice(0, 4)}`;

/** Porównanie, w którym brak daty jest na końcu. */
export const compareDates = (a, b) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : a < b ? -1 : 1);
