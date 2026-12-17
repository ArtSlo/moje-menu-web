// Wspólne elementy interfejsu.
import { html, useEffect, useRef, useState } from '../../vendor/preact-htm.js';
import { number, parseAmount } from '../domain/text.js';
import { Icon } from './icons.js';
import { address, back, go, setDialogCloser } from './router.js';

export { html, Icon };

export const cx = (...names) => names.filter(Boolean).join(' ');

/** Stan ekranu, który przetrwa przejście do innego ekranu i powrót (np. wyszukiwany tekst). */
const remembered = new Map();
export function useRemembered(key, initial) {
  const [value, setValue] = useState(remembered.has(key) ? remembered.get(key) : initial);
  return [value, (next) => {
    remembered.set(key, next);
    setValue(next);
  }];
}

// --- Układ ekranu ---

/** parent - dokąd prowadzi "Wstecz", gdy ekran otwarto wprost; bez niego ekran jest zakładką. */
export function Screen({ title, parent, actions, children, footer, wide }) {
  useEffect(() => {
    document.title = `${title} – Moje Menu`;
  }, [title]);
  return html`
    <header class="top">
      ${parent && html`<${IconButton} icon="back" label="Wstecz" onClick=${() => back(parent)} />`}
      <h1 class=${cx(!parent && 'root')}>${title}</h1>
      ${actions}
    </header>
    <main class=${cx(wide && 'wide')}>${children}</main>
    ${footer && html`<footer class="bottom">${footer}</footer>`}`;
}

export const Link = ({ to, query, children, ...props }) => html`
  <a href=${address(to, query)} ...${props} onClick=${(event) => {
    if (event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    go(to, query);
  }}>${children}</a>`;

export const Button = ({ children, kind = 'outlined', icon, ...props }) =>
  html`<button type="button" class=${cx('button', kind)} ...${props}>${icon && html`<${Icon} name=${icon} />`}<span>${children}</span></button>`;
export const IconButton = ({ icon, label, filled, ...props }) =>
  html`<button type="button" class="icon-button" aria-label=${label} title=${label} ...${props}><${Icon} name=${icon} filled=${filled} /></button>`;

/** items: [{label, icon?, run, danger?}]; puste pozycje są pomijane. */
export const Menu = ({ items }) => html`<${IconButton} icon="more" label="Więcej opcji" onClick=${async () => {
  const chosen = await choose({ items: items.filter(Boolean) });
  chosen?.run();
}} />`;

export const Section = ({ title, danger, children }) => html`<section><h2 class=${cx(danger && 'danger')}>${title}</h2>${children}</section>`;
export const Empty = ({ children, action }) => html`<div class="empty"><p>${children}</p>${action}</div>`;
export const Progress = ({ value, over, label }) => html`
  <div class=${cx('progress', over && 'over')} role="progressbar" aria-label=${label} aria-valuenow=${Math.round(value * 100)} aria-valuemin="0" aria-valuemax="100">
    <div style=${{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }}></div></div>`;

/** Kręcące się kółko przy trwającej pracy. */
export const Spinner = () => html`<span class="spinner" aria-hidden="true"></span>`;
/** Czeka, aż przeglądarka pokaże ostatnie zmiany: długie obliczenia zatrzymują rysowanie ekranu. */
export const painted = () => new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });

// --- Pola ---

export const Field = ({ label, hint, error, children }) => html`
  <label class=${cx('field', error && 'invalid')}><span>${label}</span>${children}${(error || hint) && html`<small>${error || hint}</small>`}</label>`;

export const TextField = ({ label, value, onChange, hint, error, rows, ...props }) => html`
  <${Field} label=${label} hint=${hint} error=${error}>
    ${rows ? html`<textarea rows=${rows} value=${value} onInput=${(e) => onChange(e.target.value)} ...${props}></textarea>`
      : html`<input type="text" autocomplete="off" value=${value} onInput=${(e) => onChange(e.target.value)} ...${props} />`}
  <//>`;

export const NumberField = ({ value, optional, ...props }) =>
  html`<${TextField} inputmode="decimal" value=${value} error=${value.trim() !== '' && parseAmount(value) == null && 'Wpisz liczbę'} ...${props} />`;

export const SearchField = ({ value, onChange }) => html`
  <label class="search"><${Icon} name="search" /><input type="search" placeholder="Szukaj" aria-label="Szukaj" autocomplete="off" value=${value} onInput=${(e) => onChange(e.target.value)} /></label>`;

/** options: [[wartość, nazwa]]; wartości muszą być napisami. */
export const Select = ({ label, value, options, onChange }) => html`
  <${Field} label=${label}><select value=${value} onChange=${(e) => onChange(e.target.value)}>
    ${options.map(([key, name]) => html`<option key=${key} value=${key} selected=${key === value}>${name}</option>`)}
  </select><//>`;

export const DateField = ({ label, value, onChange, hint, ...props }) => html`
  <${Field} label=${label} hint=${hint}><input type="date" value=${value ?? ''} onChange=${(e) => onChange(e.target.value || null)} ...${props} /><//>`;

export const Switch = ({ label, hint, checked, onChange }) => html`
  <label class="switch"><span>${label}${hint && html`<small>${hint}</small>`}</span>
    <input type="checkbox" role="switch" checked=${checked} onChange=${(e) => onChange(e.target.checked)} /></label>`;

export const Chip = ({ selected, children, ...props }) =>
  html`<button type="button" class="chip" aria-pressed=${String(!!selected)} ...${props}>${selected && html`<${Icon} name="check" />`}${children}</button>`;

const STEP = 0.5;
export const Stepper = ({ value, onChange, min = STEP, label = 'Porcje' }) => html`
  <div class="stepper" role="group" aria-label=${label}>
    <${IconButton} icon="minus" label="Zmniejsz" disabled=${value <= min} onClick=${() => onChange(Math.max(min, value - STEP))} />
    <output>${number(value, 2)}</output>
    <${IconButton} icon="add" label="Zwiększ" disabled=${value >= 99} onClick=${() => onChange(value + STEP)} />
  </div>`;

// --- Okna i komunikaty ---

let dialogs = [];
let toastState = null;
let refresh = () => {};
let toastTimer;

/** render: (close) => element. Zwraca obietnicę wyniku przekazanego do close; zamknięcie bez wyboru daje undefined. */
export const openDialog = (render) => new Promise((resolve) => {
  const dialog = { id: crypto.randomUUID(), render };
  dialog.close = (result) => {
    dialogs = dialogs.filter((other) => other !== dialog);
    refresh();
    resolve(result);
  };
  dialogs = [...dialogs, dialog];
  refresh();
});
setDialogCloser(() => {
  const top = dialogs.at(-1);
  top?.close();
  return top !== undefined;
});

function DialogFrame({ dialog }) {
  const ref = useRef();
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    node.focus(); // inaczej pierwsze pole od razu otworzyłoby klawiaturę
    return () => node.close();
  }, []);
  return html`
    <dialog ref=${ref} tabindex="-1" onCancel=${(e) => { e.preventDefault(); dialog.close(); }} onClick=${(e) => e.target === ref.current && dialog.close()}>
      <div class="dialog">${dialog.render(dialog.close)}</div>
    </dialog>`;
}

export function toast(text, action) {
  clearTimeout(toastTimer);
  toastState = { text, action };
  refresh();
  toastTimer = setTimeout(() => {
    toastState = null;
    refresh();
  }, action ? 8000 : 4000);
}

export function Overlays() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    refresh = () => setVersion((version) => version + 1);
    refresh();
  }, []);
  return html`
    ${dialogs.map((dialog) => html`<${DialogFrame} key=${dialog.id} dialog=${dialog} />`)}
    <div class="toast" role="status">${toastState && html`<p><span>${toastState.text}</span>
      ${toastState.action && html`<button type="button" onClick=${() => {
        const { run } = toastState.action;
        toastState = null;
        refresh();
        run();
      }}>${toastState.action.label}</button>`}</p>`}</div>`;
}

/** Okno z tytułem i przyciskami na dole. */
export const Dialog = ({ title, close, children, confirm, cancel = 'Anuluj' }) => html`
  <form onSubmit=${(e) => { e.preventDefault(); if (!confirm?.disabled) confirm?.run(); }}>
    ${title && html`<h2>${title}</h2>`}
    <div class="dialog-body">${children}</div>
    <div class="dialog-actions">
      <button type="button" class="button text" onClick=${() => close()}>${cancel}</button>
      ${confirm && html`<button type="submit" class=${cx('button text', confirm.danger && 'danger')} disabled=${confirm.disabled}>${confirm.label}</button>`}
    </div>
  </form>`;

/** Zwraca true po potwierdzeniu. */
export const confirm = ({ title, text, label, danger }) => openDialog((close) => html`
  <${Dialog} title=${title} close=${close} confirm=${{ label, danger, run: () => close(true) }}>${text && html`<p>${text}</p>`}<//>`);
export const confirmDelete = (title, text) => confirm({ title, text, label: 'Usuń', danger: true });
export const confirmDiscard = () => confirm({ title: 'Porzucić zmiany?', text: 'Wprowadzone zmiany nie zostały zapisane.', label: 'Porzuć', danger: true });

/** Krótka lista do wyboru. items: [{label, hint?, icon?, danger?}] */
export const choose = ({ title, text, items }) => openDialog((close) => html`
  <${Dialog} title=${title} close=${close}>
    ${text && html`<p>${text}</p>`}
    <ul class="options">${items.map((item) => html`<li><button type="button" class=${cx(item.danger && 'danger')} onClick=${() => close(item)}>
      ${item.icon && html`<${Icon} name=${item.icon} />`}<span>${item.label}${item.hint && html`<small>${item.hint}</small>`}</span></button></li>`)}</ul>
  <//>`);
