import { useState } from '../../vendor/preact-htm.js';
import { encodeBundle, shareList } from '../domain/bundle.js';
import * as change from '../domain/changes.js';
import { dateLabel, today } from '../domain/dates.js';
import { CATEGORIES, costOf, isCooked, isUsable, sumBy, totalServings, unique } from '../domain/model.js';
import { decodeList, encodeList, generateList, itemsToStock, manualItem } from '../domain/shopping.js';
import { matchesQuery, normalized, number, shoppingAmount } from '../domain/text.js';
import { allLists, allRecipes, getState, ingredientIndex, update } from '../store.js';
import {
  Button, Empty, IconButton, Link, Menu, Progress, Screen, SearchField, Section, Stepper, Switch, TextField, confirmDelete, cx, html, toast, useRemembered,
} from '../ui/kit.js';
import { CATEGORY_NAMES, costText, recipeLine } from '../ui/menu.js';
import { scanBarcode, scanQr, showQr } from '../ui/codes.js';
import { deliverFile, print, shareText } from '../ui/platform.js';
import { go } from '../ui/router.js';
import { Missing } from './recipes.js';

const checkedCount = (list) => list.items.filter((item) => item.checked).length;
const progressText = (list) => `Kupione: ${checkedCount(list)} z ${list.items.length}`;
const createdOn = (list) => dateLabel(today(new Date(list.createdAt)));
const itemLine = (item) => [item.name, shoppingAmount(item.grams, item.unit)].filter(Boolean).join(' – ');

async function receiveList() {
  const text = await scanQr();
  if (!text) return;
  const scanned = await decodeList(text);
  if (!scanned) return toast('To nie jest lista zakupów z aplikacji Moje Menu');
  // Nadawca przesyła nazwy, więc składniki odnajdujemy u siebie
  const known = new Map(getState().ingredients.map((ingredient) => [normalized(ingredient.name), ingredient.id]));
  const items = scanned.items.map((item) => ({ ...item, ingredientId: known.get(normalized(item.name)) ?? null }));
  const list = { id: crypto.randomUUID(), name: scanned.name, createdAt: Date.now(), items };
  await update((s) => change.saveList(s, list));
  go(`/lista/${list.id}`);
}

export function ShoppingScreen() {
  const lists = allLists();
  const remove = async (list) => {
    if (await confirmDelete('Usunąć listę?', `Lista „${list.name}” zostanie trwale usunięta.`)) update((s) => change.deleteList(s, list.id));
  };
  return html`
    <${Screen} title="Zakupy" actions=${html`<${IconButton} icon="scan" label="Odbierz listę kodem QR" onClick=${receiveList} />
      <${IconButton} icon="add" label="Nowa lista zakupów" onClick=${() => go('/zakupy/nowe')} />`}>
      ${!lists.length && html`<${Empty} action=${html`<${Button} kind="filled" onClick=${() => go('/zakupy/nowe')}>Nowa lista zakupów<//>`}>Nie masz list zakupów. Utwórz pierwszą z wybranych przepisów.<//>`}
      <ul class="list">${lists.map((list) => html`<li key=${list.id} class="row">
        <${Link} to=${`/lista/${list.id}`}><span>${list.name}<small>${createdOn(list)} · ${progressText(list)}</small>
          <${Progress} label=${list.name} value=${list.items.length ? checkedCount(list) / list.items.length : 0} /></span><//>
        <${IconButton} icon="trash" label=${`Usuń: ${list.name}`} onClick=${() => remove(list)} /></li>`)}</ul>
    <//>`;
}

/** Porcje wybranych na wejściu przepisów: wskazanych wprost albo zaplanowanych na podane dni. */
function initialServings({ przepisy, od, do: to }) {
  if (!od) return new Map((przepisy?.split(',') ?? []).map((id) => [id, 1]));
  const known = new Set(getState().recipes.map((recipe) => recipe.id));
  const planned = getState().mealPlan.filter((entry) => entry.date >= od && entry.date <= to && !isCooked(entry) && known.has(entry.recipeId));
  return sumBy(planned, (entry) => entry.recipeId, totalServings);
}

export function NewListScreen({ query }) {
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [servings, setServings] = useState(() => initialServings(query));
  // Przepisy wybrane na wejściu są na górze; kolejność nie skacze podczas klikania
  const [pinned] = useState(() => new Set(servings.keys()));
  const [subtract, setSubtract] = useState(true);
  const recipes = allRecipes().filter((recipe) => matchesQuery(recipe.name, search)).sort((a, b) => pinned.has(b.id) - pinned.has(a.id));
  const defaultName = `Zakupy ${dateLabel(today())}`;
  const { pantry } = getState();
  const set = (id, value) => {
    const next = new Map(servings);
    if (value > 0) next.set(id, value);
    else next.delete(id);
    setServings(next);
  };
  const create = async () => {
    const selections = allRecipes().filter((recipe) => servings.has(recipe.id)).map((recipe) => ({ recipe, servings: servings.get(recipe.id) }));
    const stock = subtract ? pantry.filter((batch) => isUsable(batch, today())) : [];
    const list = generateList(name.trim() || defaultName, selections, ingredientIndex(), { pantry: stock });
    if (!list.items.length) return toast('Masz wszystko w domu – lista byłaby pusta.');
    await update((s) => change.saveList(s, list));
    go(`/lista/${list.id}`, {}, { replace: true });
  };
  return html`
    <${Screen} title="Nowa lista zakupów" parent="/zakupy" footer=${html`<div class="stack">
      ${pantry.length > 0 && html`<${Switch} label="Odejmij to, co mam w spiżarni" checked=${subtract} onChange=${setSubtract} />`}
      <${Button} kind="filled" disabled=${!servings.size} onClick=${create}>Utwórz listę (${number([...servings.values()].reduce((a, b) => a + b, 0), 2)})<//></div>`}>
      <${TextField} label="Nazwa listy" placeholder=${defaultName} value=${name} onChange=${setName} />
      <h2>Wybierz przepisy i liczbę porcji</h2>
      <${SearchField} value=${search} onChange=${setSearch} />
      <ul class="list">${recipes.map((recipe) => html`<li key=${recipe.id} class="row">
        <span>${recipe.name}<small>${recipeLine(recipe)}</small></span>
        ${servings.has(recipe.id) ? html`<${Stepper} min=${0} value=${servings.get(recipe.id)} onChange=${(value) => set(recipe.id, value)} />`
          : html`<${IconButton} icon="add" label=${`Dodaj: ${recipe.name}`} onClick=${() => set(recipe.id, 1)} />`}</li>`)}</ul>
    <//>`;
}

export function ListScreen({ id }) {
  const list = getState().shoppingLists.find((other) => other.id === id);
  const [hideChecked, setHideChecked] = useRemembered('hideChecked', false);
  const [added, setAdded] = useState('');
  if (!list) return html`<${Missing} parent="/zakupy" />`;
  const edit = (changeItems) => update((s) => change.editList(s, id, (current) => ({ ...current, items: changeItems(current.items) })));
  const setItem = (itemId, next) => edit((items) => items.map((item) => (item.id === itemId ? { ...item, ...next } : item)));
  const remaining = list.items.filter((item) => !item.checked);
  const stock = itemsToStock(list);
  const priced = unique(list.items.map((item) => item.ingredientId).filter(Boolean));

  const moveToPantry = async () => {
    const moved = new Set(stock.map((item) => item.id));
    await update((s) => change.editList(
      change.addToPantry(s, stock.map(({ ingredientId, grams }) => ({ ingredientId, grams, expiresOn: null }))), id,
      (current) => ({ ...current, items: current.items.map((item) => (moved.has(item.id) ? { ...item, stocked: true } : item)) })));
    toast(`Przeniesiono do spiżarni: ${stock.length}`);
  };
  const scan = async () => {
    const code = await scanBarcode();
    if (!code) return;
    const ingredient = change.findByBarcode(getState(), code);
    const item = ingredient && list.items.find((other) => other.ingredientId === ingredient.id);
    if (item) await setItem(item.id, { checked: true });
    toast(item ? `Kupione: ${item.name}` : ingredient ? `Tego produktu nie ma na liście: ${ingredient.name}`
      : 'Nieznany kod. Zeskanuj produkt w Spiżarni, aby go zapamiętać.');
  };
  const add = (event) => {
    event.preventDefault();
    if (!added.trim()) return;
    edit((items) => [...items, manualItem(added.trim())]);
    setAdded('');
  };
  const qr = async () => {
    const code = await encodeList(list.name, remaining);
    if (code) await showQr(list.name, code);
    else toast('Lista jest za długa na kod QR. Udostępnij ją jako plik.');
  };
  const visible = hideChecked ? remaining : list.items;
  return html`
    <${Screen} title=${list.name} parent="/zakupy" actions=${html`<${IconButton} icon="scan" label="Skanuj kod" onClick=${scan} />
      <${Menu} items=${[
        { label: hideChecked ? 'Pokaż kupione' : 'Ukryj kupione', icon: 'check', run: () => setHideChecked(!hideChecked) },
        remaining.length && { label: 'Pokaż kod QR', icon: 'scan', run: qr },
        remaining.length && { label: 'Udostępnij jako tekst', icon: 'share', run: () => shareText([list.name, ...remaining.map(itemLine)].join('\n')) },
        { label: 'Wyślij do innej aplikacji Moje Menu', icon: 'transfer', run: () => deliverFile(`${list.name}.json`, encodeBundle(shareList(list))) },
        { label: 'Drukuj lub zapisz PDF', icon: 'copy', run: () => print(html`<${PrintedList} list=${list} />`) },
      ]} />`}
      footer=${html`<form class="inline" onSubmit=${add}><input type="text" aria-label="Dopisz produkt" placeholder="Dopisz produkt" autocomplete="off" enterkeyhint="done" value=${added} onInput=${(e) => setAdded(e.target.value)} />
        <button type="submit" class="button filled" disabled=${!added.trim()}>Dodaj</button></form>`}>
      <p>${progressText(list)}</p>
      <${Progress} label="Kupione" value=${list.items.length ? checkedCount(list) / list.items.length : 0} />
      ${priced.length > 0 && html`<p><${Link} to="/ceny" query=${{ skladniki: priced.join(',') }}>${costText(costOf(list.items, ingredientIndex()))?.replace(/^/, 'Koszt zakupów: ') ?? 'Dodaj ceny, aby poznać koszt'}<//></p>`}
      ${CATEGORIES.map((category) => [category, visible.filter((item) => item.category === category)]).filter(([, items]) => items.length).map(([category, items]) => html`
        <${Section} key=${category} title=${CATEGORY_NAMES[category]}><ul class="list">${items.map((item) => html`<li key=${item.id} class="row">
          <label class=${cx('row check', item.checked && 'done')}><input type="checkbox" checked=${item.checked} onChange=${(e) => setItem(item.id, { checked: e.target.checked })} />
            <span>${item.name}<small>${[shoppingAmount(item.grams, item.unit), item.stocked && 'w spiżarni'].filter(Boolean).join(' · ')}</small></span></label>
          <${IconButton} icon="close" label=${`Usuń: ${item.name}`} onClick=${() => edit((all) => all.filter((other) => other.id !== item.id))} /></li>`)}</ul><//>`)}
      ${stock.length > 0 && html`<${Button} onClick=${moveToPantry}>Przenieś kupione do spiżarni (${stock.length})<//>`}
    <//>`;
}

const PrintedList = ({ list }) => html`
  <h1>${list.name}</h1>
  ${CATEGORIES.map((category) => [category, list.items.filter((item) => item.category === category)]).filter(([, items]) => items.length).map(([category, items]) => html`
    <h2>${CATEGORY_NAMES[category]}</h2><ul class="boxes">${items.map((item) => html`<li>${item.checked ? '☑' : '☐'} ${itemLine(item)}</li>`)}</ul>`)}`;
