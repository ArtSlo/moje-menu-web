import { html } from '../../vendor/preact-htm.js';

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  add: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  filter: 'M4 7h16M7 12h10M10 17h4',
  sets: 'M4 9h16v11H4zM6 6h12M8 3h8',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  share: 'M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8v8M11 8v8M13.5 8v8M16 8v8',
  wand: 'M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM19 3v4M17 5h4M19 16v4M17 18h4',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3',
  unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 016.8-1.2',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 100-4 2 2 0 000 4zM9 19a2 2 0 100-4 2 2 0 000 4z',
  transfer: 'M8 4v14M4 14l4 4 4-4M16 20V6M12 10l4-4 4 4',
  timer: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l2.5 2M9 2h6',
  light: 'M9 3h6v5l-2 3v10h-2V11L9 8z',
  recipes: 'M6 3v7a2.5 2.5 0 005 0V3M8.5 3v18M17 21v-7h-3V8c0-3 1.5-5 3-5z',
  plan: 'M4 6h16v15H4zM4 11h16M8 3v5M16 3v5',
  cart: 'M3 4h3l2 11h10l2-8H7M9.5 20h.01M16.5 20h.01',
  pantry: 'M5 3h14v18H5zM5 11h14M9 6v2M9 14v3',
  ingredients: 'M12 7c-5-3-8 1-7 6 1 5 4 9 7 7 3 2 6-2 7-7 1-5-2-9-7-6zM12 7c0-2 1-4 3-4',
};

export const Icon = ({ name, filled }) => html`
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill=${filled ? 'currentColor' : 'none'} stroke="currentColor"
    stroke-width=${name === 'more' || name === 'cart' ? 2.2 : 1.9} stroke-linecap="round" stroke-linejoin="round"><path d=${PATHS[name]} /></svg>`;
