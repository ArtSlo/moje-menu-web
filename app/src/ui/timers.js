// Minutniki kuchenne. Strona w tle nie może sama zadzwonić, więc pokazujemy je na każdym ekranie,
// a po powrocie do aplikacji czas jest nadal prawidłowy (zapisujemy godzinę zakończenia).
import { html, useEffect, useState } from '../../vendor/preact-htm.js';
import { IconButton } from './kit.js';

const KEY = 'moje-menu-minutniki';
let timers = JSON.parse(localStorage.getItem(KEY) ?? '[]').filter((timer) => timer.end > Date.now() - 3_600_000);
let refresh = () => {};
let audio;

function save(next) {
  timers = next;
  localStorage.setItem(KEY, JSON.stringify(timers));
  refresh();
}

export function startTimer(label, seconds) {
  // Dźwięk trzeba odblokować w chwili dotknięcia
  audio ??= new AudioContext();
  audio.resume();
  save([...timers, { id: crypto.randomUUID(), label, end: Date.now() + seconds * 1000 }]);
}

function beep() {
  if (audio?.state !== 'running') return;
  for (const delay of [0, 0.25, 0.5]) {
    const tone = audio.createOscillator();
    tone.frequency.value = 880;
    tone.connect(audio.destination);
    tone.start(audio.currentTime + delay);
    tone.stop(audio.currentTime + delay + 0.15);
  }
}

const pad = (value) => String(value).padStart(2, '0');
function remaining(end) {
  const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}

export function TimerBar() {
  const [, setTick] = useState(0);
  useEffect(() => {
    refresh = () => setTick((tick) => tick + 1);
  }, []);
  useEffect(() => {
    if (!timers.length) return;
    let ticks = 0;
    const interval = setInterval(() => {
      if (ticks++ % 2 === 0 && timers.some((timer) => timer.end <= Date.now())) beep();
      refresh();
    }, 1000);
    return () => clearInterval(interval);
  }, [timers.length]);
  return timers.length > 0 && html`
    <div class="timers">${timers.map((timer) => {
      const over = timer.end <= Date.now();
      return html`<div key=${timer.id} class=${over ? 'over' : ''} role=${over ? 'alert' : 'timer'}>
        <span>${timer.label}</span><strong>${over ? 'Czas minął!' : remaining(timer.end)}</strong>
        <${IconButton} icon="close" label="Usuń minutnik" onClick=${() => save(timers.filter((other) => other !== timer))} /></div>`;
    })}</div>`;
}
