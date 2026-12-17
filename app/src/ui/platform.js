// Integracja z telefonem: udostępnianie plików, druk, zdjęcia, niegasnący ekran, instalacja, praca offline.
import { html, render, useEffect, useState } from '../../vendor/preact-htm.js';
import { readPhoto, savePhoto } from '../store.js';
import { Button, Dialog, openDialog, toast } from './kit.js';

const safeName = (name) => name.replace(/[\\/:*?"<>|\n]+/g, '_').slice(0, 100);

async function share(data) {
  try {
    await navigator.share(data);
    return true;
  } catch (error) {
    if (error.name === 'AbortError') return false;
    throw error;
  }
}

/** Systemowe okno udostępniania, a gdy go nie ma - zwykłe pobranie. Zwraca false, gdy użytkownik zrezygnował. */
export async function deliverFile(name, content, type = 'application/json') {
  const file = new File([content], safeName(name), { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await share({ files: [file] });
    } catch (error) {
      // Przygotowanie dużego pliku trwało zbyt długo, by przeglądarka uznała dotknięcie za aktualne
      if (error.name === 'NotAllowedError') return (await openDialog((close) => html`
        <${Dialog} title="Plik jest gotowy" close=${close} confirm=${{ label: 'Udostępnij', run: () => share({ files: [file] }).then(close, () => close(download(file))) }}><p>${file.name}</p><//>`)) ?? false;
    }
  }
  return download(file);
}

function download(file) {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export async function shareText(text) {
  try {
    if (navigator.share) return void (await share({ text }));
    await navigator.clipboard.writeText(text);
    toast('Skopiowano do schowka');
  } catch {
    toast('Nie udało się udostępnić');
  }
}

/** Z okna drukowania można też zapisać PDF. */
export function print(content) {
  render(content, document.getElementById('print'));
  window.print();
}

/** Wybór pliku; null, gdy użytkownik zrezygnował. */
export const pickFile = (accept) => new Promise((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept });
  input.onchange = () => resolve(input.files[0] ?? null);
  input.oncancel = () => resolve(null);
  input.click();
});

// --- Zdjęcia ---

/** Wystarcza na szerokość ekranu i wydruk, a zdjęcie zajmuje ok. 150-300 KB. */
const MAX_PIXELS = 1280;

/** Zmniejsza zdjęcie i zapisuje je; zwraca jego nazwę. */
export async function importPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = Object.assign(new Image(), { src: url });
    await image.decode(); // przeglądarka sama stosuje obrót zapisany w pliku
    const scale = Math.min(1, MAX_PIXELS / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = Object.assign(document.createElement('canvas'), {
      width: Math.max(1, Math.round(image.naturalWidth * scale)), height: Math.max(1, Math.round(image.naturalHeight * scale)),
    });
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    return await savePhoto(new Uint8Array(await blob.arrayBuffer()));
  } finally {
    URL.revokeObjectURL(url);
  }
}

const urls = new Map();
function photoUrl(name) {
  if (!urls.has(name)) urls.set(name, readPhoto(name).then((bytes) => (bytes ? URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) : null)));
  return urls.get(name);
}
export function Photo({ name, alt = '' }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let current = true;
    setUrl(null);
    if (name) photoUrl(name).then((value) => current && setUrl(value), () => {});
    return () => (current = false);
  }, [name]);
  return name ? html`<img class="photo" src=${url ?? undefined} alt=${alt} />` : null;
}

// --- Działanie w tle i instalacja ---

/** Ekran nie gaśnie, dopóki element jest widoczny. */
export function useWakeLock() {
  useEffect(() => {
    let lock;
    const request = async () => {
      if (document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen').catch(() => null);
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      document.removeEventListener('visibilitychange', request);
      lock?.release().catch(() => {});
    };
  }, []);
}

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

let installPrompt = null;
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});

export const InstallHint = () => !isInstalled() && html`
  <aside class="card hint">
    <h2>Zainstaluj aplikację</h2>
    <p>${isApple()
      ? 'W Safari wybierz Udostępnij, a potem „Do ekranu początkowego”. Dane dodawaj dopiero w zainstalowanej aplikacji: ma osobną pamięć niż Safari.'
      : 'W menu przeglądarki wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”. Będzie działać bez internetu.'}</p>
    ${installPrompt && html`<${Button} onClick=${() => installPrompt.prompt()}>Zainstaluj<//>`}
  </aside>`;

export function enableOffline() {
  // Na localhost pamięć podręczna przeszkadza w pracy nad kodem; włącza ją ?sw
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && (!local || location.search.includes('sw'))) {
    navigator.serviceWorker.register('sw.js').catch((error) => console.error('Offline niedostępne', error));
  }
  navigator.storage?.persist?.().catch(() => {});
}
