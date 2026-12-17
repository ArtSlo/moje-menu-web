import { useState } from '../../vendor/preact-htm.js';
import * as change from '../domain/changes.js';
import { dateLabel } from '../domain/dates.js';
import { CATEGORIES, OPTIONAL_VALUES, defaultPriceGrams, priceOf } from '../domain/model.js';
import { KNOWN_UNITS, matchesQuery, money, normalized, number, parseAmount, weight } from '../domain/text.js';
import { allGroups, allIngredients, getState, ingredientIndex, update } from '../store.js';
import {
  Button, Chip, Dialog, IconButton, Link, Menu, NumberField, Screen, SearchField, Section, Select, Switch, TextField,
  choose, confirmDelete, confirmDiscard, html, openDialog, toast, useRemembered,
} from '../ui/kit.js';
import { CATEGORY_NAMES, ingredientName, nutritionText, pickIngredient } from '../ui/menu.js';
import { go, leave, useGuard } from '../ui/router.js';
import { Missing } from './recipes.js';

const categoryOptions = CATEGORIES.map((category) => [category, CATEGORY_NAMES[category]]);

export function IngredientsScreen() {
  const [filter, setFilter] = useRemembered('ingredients', { query: '', category: null });
  const visible = allIngredients().filter((ingredient) => matchesQuery(ingredient.name, filter.query) && (!filter.category || ingredient.category === filter.category));
  return html`
    <${Screen} title="Składniki" actions=${html`<${IconButton} icon="add" label="Nowy składnik" onClick=${() => go('/skladnik/nowy')} />
      <${Menu} items=${[
        { label: 'Ceny składników', icon: 'cart', run: () => go('/ceny') },
        { label: 'Grupy zamienników', icon: 'transfer', run: () => go('/zamienniki') },
      ]} />`}>
      <${SearchField} value=${filter.query} onChange=${(query) => setFilter({ ...filter, query })} />
      <div class="chips">${categoryOptions.map(([category, name]) => html`<${Chip} key=${category} selected=${filter.category === category}
        onClick=${() => setFilter({ ...filter, category: filter.category === category ? null : category })}>${name}<//>`)}</div>
      <ul class="list">${visible.map((ingredient) => html`<li key=${ingredient.id}><${Link} class="row" to=${`/skladnik/${ingredient.id}`}>
        <span>${ingredient.name}<small>${nutritionText(ingredient)}</small></span><//></li>`)}</ul>
      ${!visible.length && html`<${Button} icon="add" onClick=${() => go('/skladnik/nowy', { nazwa: filter.query.trim() })}>Dodaj nowy: „${filter.query.trim()}”<//>`}
    <//>`;
}

// --- Edycja ---

const REQUIRED = [['kcal', 'kcal'], ['protein', 'Białko'], ['carbs', 'Węglowodany'], ['fat', 'Tłuszcz']];
const OPTIONAL = [['fiber', 'Błonnik'], ['sugar', 'Cukry'], ['salt', 'Sól']];

function editable(ingredient, name) {
  const text = (value) => (value == null ? '' : number(value, 2));
  return {
    name: ingredient?.name ?? name, category: ingredient?.category ?? 'OTHER', skipShopping: ingredient?.skipShopping ?? false,
    ...Object.fromEntries([...REQUIRED, ...OPTIONAL].map(([key]) => [key, text(ingredient?.[key])])),
    price: text(ingredient?.price?.amount), priceGrams: ingredient ? text(ingredient.price?.grams ?? defaultPriceGrams(ingredient)) : '1000',
    units: (ingredient?.units ?? []).map((unit) => ({ name: unit.name, grams: text(unit.grams) })), barcodes: ingredient?.barcodes ?? [],
  };
}

/** Składnik z formularza albo null, gdy czegoś brakuje. */
function readDraft(draft, id) {
  const value = (key) => parseAmount(draft[key]);
  const optionalValid = (key) => !draft[key].trim() || value(key) != null;
  const valid = draft.name.trim() && !isDuplicate(draft.name, id) && REQUIRED.every(([key]) => value(key) != null) && OPTIONAL.every(([key]) => optionalValid(key)) &&
    (!draft.price.trim() || (value('price') != null && value('priceGrams') > 0)) && draft.units.every((unit) => parseAmount(unit.grams) > 0);
  if (!valid) return null;
  return {
    id: id ?? crypto.randomUUID(), name: draft.name.trim(), category: draft.category,
    ...Object.fromEntries(REQUIRED.map(([key]) => [key, value(key)])), ...Object.fromEntries(OPTIONAL_VALUES.map((key) => [key, value(key)])),
    units: draft.units.map((unit) => ({ name: unit.name, grams: parseAmount(unit.grams) })), skipShopping: draft.skipShopping, barcodes: draft.barcodes,
    price: draft.price.trim() ? { amount: value('price'), grams: value('priceGrams') } : null,
  };
}
const isDuplicate = (name, id) => getState().ingredients.some((other) => other.id !== id && normalized(other.name) === normalized(name));

async function askUnit(used) {
  const free = KNOWN_UNITS.filter((name) => !used.includes(name));
  const chosen = await choose({ title: 'Dodaj miarę', items: free.map((label) => ({ label })) });
  return chosen?.label;
}

function IngredientForm({ id, draft, set }) {
  const field = ([key, label]) => html`<${NumberField} key=${key} label=${label} value=${draft[key]} onChange=${(value) => set({ [key]: value })} />`;
  const setUnit = (name, grams) => set({ units: draft.units.map((unit) => (unit.name === name ? { name, grams } : unit)) });
  const addUnit = async () => {
    const name = await askUnit(draft.units.map((unit) => unit.name));
    if (name) set({ units: [...draft.units, { name, grams: '' }] });
  };
  return html`
    <${TextField} label="Nazwa" value=${draft.name} onChange=${(name) => set({ name })} error=${isDuplicate(draft.name, id) && 'Składnik o tej nazwie już istnieje'} />
    <${Select} label="Dział" value=${draft.category} options=${categoryOptions} onChange=${(category) => set({ category })} />
    <${Section} title="Wartości odżywcze w 100 g">
      <div class="grid">${REQUIRED.map(field)}</div>
      <p class="small">Opcjonalnie. Cukry są częścią węglowodanów; sól to sód × 2,5.</p>
      <div class="grid three">${OPTIONAL.map(field)}</div>
    <//>
    <${Section} title="Cena"><div class="grid">
      <${NumberField} label="Cena (zł)" value=${draft.price} onChange=${(price) => set({ price })} />
      <${NumberField} label="Za ile gramów" value=${draft.priceGrams} onChange=${(priceGrams) => set({ priceGrams })} /></div>
      ${id && html`<${PriceHistory} id=${id} />`}
    <//>
    <${Section} title="Miary domowe">
      <p class="small">Np. 1 łyżka = 10 g. Pozwalają wpisywać ilości w przepisach bez ważenia.</p>
      ${draft.units.map((unit) => html`<div class="inline" key=${unit.name}><span>1 ${unit.name} =</span>
        <${NumberField} label="Gramów" value=${unit.grams} onChange=${(grams) => setUnit(unit.name, grams)} />
        <${IconButton} icon="close" label=${`Usuń: ${unit.name}`} onClick=${() => set({ units: draft.units.filter((other) => other !== unit) })} /></div>`)}
      <${Button} icon="add" onClick=${addUnit}>Dodaj miarę<//>
    <//>
    <${Switch} label="Nie dodawaj do list zakupów" hint="Dla produktów, które zawsze masz w domu" checked=${draft.skipShopping} onChange=${(skipShopping) => set({ skipShopping })} />
    ${draft.barcodes.length > 0 && html`<${Section} title="Kody kreskowe"><ul class="list">${draft.barcodes.map((barcode) => html`<li key=${barcode.code} class="row">
      <span>${barcode.code} · opakowanie ${weight(barcode.packageGrams)}</span>
      <${IconButton} icon="close" label=${`Usuń kod ${barcode.code}`} onClick=${() => set({ barcodes: draft.barcodes.filter((other) => other !== barcode) })} /></li>`)}</ul><//>`}`;
}

export function IngredientScreen({ id, query }) {
  const original = id ? ingredientIndex().get(id) : null;
  const [initial] = useState(() => editable(original, query.nazwa ?? ''));
  const [draft, setDraft] = useState(initial);
  useGuard(draft !== initial, confirmDiscard);
  if (id && !original) return html`<${Missing} parent="/skladniki" />`;
  const ingredient = readDraft(draft, id);
  const save = async () => {
    await update((s) => change.saveIngredients(s, [ingredient]));
    leave('/skladniki');
  };
  const remove = async () => {
    if (change.isIngredientUsed(getState(), id)) return toast('Tego składnika nie można usunąć, bo jest używany w przepisie.');
    if (!(await confirmDelete('Usunąć składnik?', original.name))) return;
    leave('/skladniki');
    update((s) => change.deleteIngredient(s, id));
  };
  return html`
    <${Screen} title=${id ? 'Edycja składnika' : 'Nowy składnik'} parent="/skladniki" actions=${id && html`<${IconButton} icon="trash" label="Usuń" onClick=${remove} />`}
      footer=${html`<${Button} kind="filled" disabled=${!ingredient} onClick=${save}>Zapisz<//>`}>
      <${IngredientForm} id=${id} draft=${draft} set=${(next) => setDraft((current) => ({ ...current, ...next }))} />
    <//>`;
}

function IngredientDialog({ name, close }) {
  const [draft, setDraft] = useState(() => editable(null, name));
  const ingredient = readDraft(draft);
  return html`<${Dialog} title="Nowy składnik" close=${close} confirm=${{ label: 'Zapisz', disabled: !ingredient, run: () => close(ingredient) }}>
    <${IngredientForm} draft=${draft} set=${(next) => setDraft((current) => ({ ...current, ...next }))} /><//>`;
}
/** Tworzy składnik w oknie; zwraca zapisany składnik albo undefined. */
export async function askIngredient(name) {
  const ingredient = await openDialog((close) => html`<${IngredientDialog} name=${name} close=${close} />`);
  if (ingredient) await update((s) => change.saveIngredients(s, [ingredient]));
  return ingredient;
}

// --- Ceny ---

const SHORT_HISTORY = 4;

/** Zmiana ceny za kilogram, np. "+8%"; null, gdy się nie zmieniła albo nie da się jej policzyć. */
function changeText(before, after) {
  const old = priceOf(before, 1);
  if (old <= 0) return null;
  const percent = Math.round((priceOf(after, 1) / old - 1) * 100);
  return percent === 0 ? null : `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`;
}
function PriceHistory({ id }) {
  const [all, setAll] = useState(false);
  const points = change.priceHistoryOf(getState(), id);
  const remove = async (point) => {
    if (await confirmDelete('Usuń cenę z historii', `Cena z dnia ${dateLabel(point.date)} zniknie z historii. Obecna cena składnika się nie zmieni.`)) update((s) => change.deletePricePoint(s, point));
  };
  return points.length > 0 && html`
    <h3>Historia cen</h3>
    <ul class="list">${points.slice(0, all ? points.length : SHORT_HISTORY).map((point, index) => html`<li key=${point.date} class="row">
      <span>${[dateLabel(point.date), `${money(priceOf(point, 1000))}/kg`, points[index + 1] && changeText(points[index + 1], point)].filter(Boolean).join(' · ')}
        <small>${money(point.amount)} za ${weight(point.grams)}</small></span>
      <${IconButton} icon="close" label="Usuń cenę z historii" onClick=${() => remove(point)} /></li>`)}</ul>
    ${points.length > SHORT_HISTORY && !all && html`<${Button} kind="text" onClick=${() => setAll(true)}>Pokaż wszystkie (${points.length})<//>`}`;
}

function PriceDialog({ ingredient, close }) {
  const [amount, setAmount] = useState(ingredient.price ? number(ingredient.price.amount, 2) : '');
  const [grams, setGrams] = useState(number(ingredient.price?.grams ?? defaultPriceGrams(ingredient), 2));
  const valid = !amount.trim() || (parseAmount(amount) != null && parseAmount(grams) > 0);
  return html`<${Dialog} title=${ingredient.name} close=${close} confirm=${{
    label: 'Zapisz', disabled: !valid, run: () => close({ price: amount.trim() ? { amount: parseAmount(amount), grams: parseAmount(grams) } : null }),
  }}><div class="grid"><${NumberField} label="Cena (zł)" value=${amount} onChange=${setAmount} /><${NumberField} label="Za ile gramów" value=${grams} onChange=${setGrams} /></div><//>`;
}

/** Wszystkie składniki albo tylko te z przepisu lub listy (query.skladniki). */
export function PricesScreen({ query }) {
  const [search, setSearch] = useRemembered('prices', '');
  const only = query.skladniki ? new Set(query.skladniki.split(',')) : null;
  // Kolejność ustalona na wejściu, żeby wiersz nie uciekał po wpisaniu ceny
  const [unpriced] = useState(() => new Set(getState().ingredients.filter((ingredient) => !ingredient.price).map((ingredient) => ingredient.id)));
  const visible = allIngredients().filter((ingredient) => !ingredient.skipShopping && (!only || only.has(ingredient.id)) && matchesQuery(ingredient.name, search))
    .sort((a, b) => unpriced.has(b.id) - unpriced.has(a.id));
  const edit = async (ingredient) => {
    const answer = await openDialog((close) => html`<${PriceDialog} ingredient=${ingredient} close=${close} />`);
    if (answer) update((s) => change.saveIngredients(s, [{ ...ingredient, price: answer.price }]));
  };
  return html`
    <${Screen} title="Ceny składników" parent="/skladniki">
      <p class="small">Przepisz cenę z półki lub paragonu i podaj wielkość opakowania. Składniki bez ceny są na początku.</p>
      <${SearchField} value=${search} onChange=${setSearch} />
      <ul class="list">${visible.map((ingredient) => html`<li key=${ingredient.id}><button type="button" class="row" onClick=${() => edit(ingredient)}>
        <span>${ingredient.name}</span><span class="value">${ingredient.price ? `${money(ingredient.price.amount)} za ${weight(ingredient.price.grams)}` : 'Dodaj cenę'}</span></button></li>`)}</ul>
    <//>`;
}

// --- Grupy zamienników ---

export function GroupsScreen() {
  const groups = allGroups();
  return html`
    <${Screen} title="Grupy zamienników" parent="/skladniki" actions=${html`<${IconButton} icon="add" label="Nowa grupa zamienników" onClick=${() => go('/zamiennik/nowy')} />`}>
      ${!groups.length && html`<p>Nie masz grup zamienników. Dodaj pierwszą przyciskiem +.</p>`}
      <ul class="list">${groups.map((group) => html`<li key=${group.id}><${Link} class="row" to=${`/zamiennik/${group.id}`}>
        <span>${group.name}<small>${group.members.map((member) => ingredientName(member.ingredientId)).join(', ')}</small></span><//></li>`)}</ul>
    <//>`;
}

export function GroupScreen({ id }) {
  const original = id ? getState().substituteGroups.find((group) => group.id === id) : null;
  const [initial] = useState(() => ({
    name: original?.name ?? '', members: (original?.members ?? []).map(({ ingredientId, equivalentGrams }) => ({ ingredientId, grams: equivalentGrams == null ? '' : number(equivalentGrams, 2) })),
  }));
  const [draft, setDraft] = useState(initial);
  useGuard(draft !== initial, confirmDiscard);
  if (id && !original) return html`<${Missing} parent="/zamienniki" />`;
  const { members } = draft;
  const filled = members.filter((member) => member.grams.trim());
  const valid = draft.name.trim() && members.length >= 2 && filled.every((member) => parseAmount(member.grams) > 0);
  const add = async () => {
    const picked = await pickIngredient({ except: new Set(members.map((member) => member.ingredientId)) });
    if (picked) setDraft((current) => ({ ...current, members: [...current.members, { ingredientId: picked.id, grams: '' }] }));
  };
  const save = async () => {
    await update((s) => change.saveGroup(s, {
      id: id ?? crypto.randomUUID(), name: draft.name.trim(), members: members.map(({ ingredientId, grams }) => ({ ingredientId, equivalentGrams: parseAmount(grams) })),
    }));
    leave('/zamienniki');
  };
  const remove = async () => {
    if (!(await confirmDelete('Usunąć grupę?', 'Składniki i przepisy pozostaną, znikną tylko podpowiedzi zamian z tej grupy.'))) return;
    leave('/zamienniki');
    update((s) => change.deleteGroup(s, id));
  };
  return html`
    <${Screen} title=${id ? 'Edycja grupy' : 'Nowa grupa zamienników'} parent="/zamienniki" actions=${id && html`<${IconButton} icon="trash" label="Usuń" onClick=${remove} />`}
      footer=${html`<${Button} kind="filled" disabled=${!valid} onClick=${save}>Zapisz<//>`}>
      <${TextField} label="Nazwa grupy" value=${draft.name} onChange=${(name) => setDraft({ ...draft, name })} />
      <p class="small">Podaj ilości, które się wzajemnie zastępują, np. ryż 100 g i ziemniaki 475 g. Puste pola oznaczają zamianę 1:1.</p>
      ${members.map((member) => html`<div class="inline" key=${member.ingredientId}><span>${ingredientName(member.ingredientId)}</span>
        <${NumberField} label="Ilość (g)" value=${member.grams} onChange=${(grams) => setDraft({ ...draft, members: members.map((other) => (other === member ? { ...member, grams } : other)) })} />
        <${IconButton} icon="close" label=${`Usuń: ${ingredientName(member.ingredientId)}`} onClick=${() => setDraft({ ...draft, members: members.filter((other) => other !== member) })} /></div>`)}
      <${Button} icon="add" onClick=${add}>Dodaj składnik<//>
      ${filled.length > 0 && filled.length < members.length && html`<p class="small">Składniki bez podanej ilości będą zamieniane 1:1.</p>`}
      ${!valid && html`<p class="small">Podaj nazwę i co najmniej dwa składniki.</p>`}
    <//>`;
}
