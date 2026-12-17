// Nawigacja po adresach "#/..." z historią przeglądarki, więc działa też gest cofania.
import { useEffect, useLayoutEffect, useState } from '../../vendor/preact-htm.js';

const HOME = '/przepisy';
const read = () => {
  const [path, query = ''] = (location.hash.slice(1) || HOME).split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(query)), index: history.state?.index ?? 0, id: history.state?.id };
};

/** Niepowtarzalny numer otwarcia ekranu: po nim ekran odnajduje swój stan, gdy do niego wracamy. */
const newId = () => crypto.randomUUID();

let route = read();
let listener = () => {};
/** Pytanie przed opuszczeniem ekranu: async () => czy wolno wyjść. */
let guard = null;
/** Zamyka otwarte okno; zwraca false, gdy żadne nie było otwarte. */
let closeDialog = () => false;
let restoring = false;
const scrolls = new Map();

history.scrollRestoration = 'manual';
history.replaceState({ index: route.index, id: route.id ?? newId() }, '');
route = read();

function show() {
  route = read();
  listener(route);
}

addEventListener('popstate', async () => {
  if (restoring) return (restoring = false);
  // Adres wpisany ręcznie nie ma numeru w historii
  if (history.state?.index == null) history.replaceState({ index: route.index + 1, id: newId() }, '');
  const steps = route.index - history.state.index;
  const stay = () => {
    restoring = true;
    history.go(steps);
  };
  if (closeDialog()) return steps && stay();
  if (guard && steps) {
    stay();
    if (await guard()) {
      guard = null;
      history.go(-steps);
    }
    return;
  }
  scrolls.set(route.index, scrollY);
  show();
});

export const address = (path, query = {}) => {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value != null && value !== ''));
  return `#${path}${params.size ? `?${params}` : ''}`;
};

/** replace podmienia bieżący ekran, np. po zapisaniu nowego przepisu. */
export async function go(path, query, { replace = false } = {}) {
  if (guard && !(await guard())) return;
  guard = null;
  const index = replace ? route.index : route.index + 1;
  if (!replace) {
    scrolls.set(route.index, scrollY);
    scrolls.delete(index);
  }
  history[replace ? 'replaceState' : 'pushState']({ index, id: newId() }, '', address(path, query));
  show();
}

/** Wraca tam, skąd przyszliśmy, a po otwarciu ekranu wprost - na parent. */
export function back(parent = HOME) {
  if (route.index > 0) history.back();
  else go(parent, {}, { replace: true });
}
/** Zamyka ekran po zapisaniu lub usunięciu, bez pytania o niezapisane zmiany. */
export function leave(parent) {
  guard = null;
  back(parent);
}

export function useRoute() {
  const [current, setCurrent] = useState(route);
  useEffect(() => {
    listener = setCurrent;
    setCurrent(route);
  }, []);
  useLayoutEffect(() => scrollTo(0, scrolls.get(current.index) ?? 0), [current]);
  return current;
}

export function useGuard(isDirty, ask) {
  useLayoutEffect(() => {
    guard = isDirty ? ask : null;
  }, [isDirty]);
  useLayoutEffect(() => () => (guard = null), []);
}
export const setDialogCloser = (close) => (closeDialog = close);
