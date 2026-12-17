// Cała aplikacja jest w pamięci podręcznej, więc działa bez sieci.
// VERSION podmienia wdrożenie (deploy.yml); nowa wersja wchodzi po ponownym otwarciu aplikacji.
const PREFIX = 'moje-menu-';
const VERSION = 'dev';
const CACHE = PREFIX + VERSION;

const FILES = [
  './',
  'css/app.css',
  'data/catalog.json',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
  'manifest.webmanifest',
  'src/domain/bundle.js',
  'src/domain/changes.js',
  'src/domain/dates.js',
  'src/domain/importer.js',
  'src/domain/meals.js',
  'src/domain/model.js',
  'src/domain/shopping.js',
  'src/domain/text.js',
  'src/main.js',
  'src/screens/cooking.js',
  'src/screens/ingredients.js',
  'src/screens/pantry.js',
  'src/screens/planner.js',
  'src/screens/recipes.js',
  'src/screens/sets.js',
  'src/screens/shopping.js',
  'src/screens/transfer.js',
  'src/store.js',
  'src/ui/codes.js',
  'src/ui/icons.js',
  'src/ui/kit.js',
  'src/ui/menu.js',
  'src/ui/platform.js',
  'src/ui/router.js',
  'src/ui/timers.js',
  'vendor/preact-htm.js',
  'vendor/zxing.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(event.request.mode === 'navigate' ? './' : event.request, { ignoreSearch: true }))
      .then((cached) => cached ?? fetch(event.request)),
  );
});
