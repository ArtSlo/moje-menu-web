// Zestawy przepisów: lista, edycja i dopisywanie.
import { useState } from '../../vendor/preact-htm.js';
import * as change from '../domain/changes.js';
import { MEAL_TYPES } from '../domain/model.js';
import { count, matchesQuery } from '../domain/text.js';
import { allRecipes, allSets, getState, update } from '../store.js';
import {
  Button, Chip, Dialog, IconButton, Link, Screen, SearchField, TextField, confirmDelete, confirmDiscard, html, openDialog, toast,
} from '../ui/kit.js';
import { MEAL_NAMES } from '../ui/menu.js';
import { go, leave, useGuard } from '../ui/router.js';
import { Missing } from './recipes.js';

const size = (set) => count(set.recipeIds.length, 'przepis');

export function SetsScreen() {
  const sets = allSets();
  return html`
    <${Screen} title="Zestawy przepisów" parent="/przepisy" actions=${html`<${IconButton} icon="add" label="Nowy zestaw" onClick=${() => go('/zestaw/nowy')} />`}>
      ${!sets.length && html`<p>Nie masz jeszcze zestawów. Utwórz pierwszy przyciskiem +, na przykład „Szybkie” albo „Do pracy”. Układając dzień, wybierzesz, z których zestawów mają być propozycje.</p>`}
      <ul class="list">${sets.map((set) => html`<li key=${set.id}><${Link} class="row" to=${`/zestaw/${set.id}`}><span>${set.name}<small>${size(set)}</small></span><//></li>`)}</ul>
    <//>`;
}

export function SetScreen({ id }) {
  const original = id ? getState().recipeSets.find((set) => set.id === id) : null;
  const [initial] = useState(() => ({ name: original?.name ?? '', recipeIds: original?.recipeIds ?? [] }));
  const [draft, setDraft] = useState(initial);
  useGuard(draft !== initial, confirmDiscard);
  if (id && !original) return html`<${Missing} parent="/zestawy" />`;
  const chosen = new Set(draft.recipeIds);
  const pick = async () => {
    const recipeIds = await openDialog((close) => html`<${RecipesPicker} initial=${draft.recipeIds} close=${close} />`);
    if (recipeIds) setDraft((current) => ({ ...current, recipeIds }));
  };
  const save = async () => {
    await update((s) => change.saveSet(s, { id: id ?? crypto.randomUUID(), name: draft.name.trim(), recipeIds: draft.recipeIds }));
    leave('/zestawy');
  };
  const remove = async () => {
    if (!(await confirmDelete('Usunąć zestaw?', 'Przepisy pozostaną, zniknie tylko zestaw.'))) return;
    leave('/zestawy');
    update((s) => change.deleteSet(s, id));
  };
  return html`
    <${Screen} title=${id ? 'Edycja zestawu' : 'Nowy zestaw'} parent="/zestawy" actions=${id && html`<${IconButton} icon="trash" label="Usuń" onClick=${remove} />`}
      footer=${html`<${Button} kind="filled" disabled=${!draft.name.trim()} onClick=${save}>Zapisz<//>`}>
      <${TextField} label="Nazwa zestawu" value=${draft.name} onChange=${(name) => setDraft({ ...draft, name })} />
      <${Button} icon="add" onClick=${pick}>Wybierz przepisy<//>
      <ul class="list">${allRecipes().filter((recipe) => chosen.has(recipe.id)).map((recipe) => html`<li key=${recipe.id} class="row">
        <span>${recipe.name}<small>${MEAL_NAMES[recipe.mealType]}</small></span>
        <${IconButton} icon="close" label=${`Usuń z zestawu: ${recipe.name}`} onClick=${() => setDraft({ ...draft, recipeIds: draft.recipeIds.filter((other) => other !== recipe.id) })} /></li>`)}</ul>
    <//>`;
}

function RecipesPicker({ initial, close }) {
  const [chosen, setChosen] = useState(new Set(initial));
  const [query, setQuery] = useState('');
  const [type, setType] = useState(null);
  const visible = allRecipes().filter((recipe) => (!type || recipe.mealType === type) && matchesQuery(recipe.name, query));
  const toggle = (id) => setChosen((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  return html`
    <form class="tall" onSubmit=${(e) => { e.preventDefault(); close([...chosen]); }}>
      <h2>Wybierz przepisy</h2>
      <div class="filter-top">
        <${SearchField} value=${query} onChange=${setQuery} />
        <div class="chips">${MEAL_TYPES.map((meal) => html`<${Chip} key=${meal} selected=${type === meal} onClick=${() => setType(type === meal ? null : meal)}>${MEAL_NAMES[meal]}<//>`)}</div>
      </div>
      <div class="dialog-body"><ul class="list">${visible.map((recipe) => html`<li key=${recipe.id}><label class="row check">
        <input type="checkbox" checked=${chosen.has(recipe.id)} onChange=${() => toggle(recipe.id)} /><span>${recipe.name}<small>${MEAL_NAMES[recipe.mealType]}</small></span></label></li>`)}</ul>
        ${!visible.length && html`<p>Nic nie znaleziono.</p>`}</div>
      <div class="dialog-actions"><${Button} kind="text" onClick=${() => close()}>Anuluj<//>
        <button type="submit" class="button filled">Gotowe: ${count(chosen.size, 'przepis')}</button></div>
    </form>`;
}

function AddToSetDialog({ recipeIds, close }) {
  const [name, setName] = useState('');
  const has = (set) => recipeIds.every((id) => set.recipeIds.includes(id));
  return html`
    <${Dialog} title="Dodaj do zestawu" close=${close} confirm=${{ label: 'Utwórz', disabled: !name.trim(), run: () => close(name) }}>
      <ul class="options">${allSets().map((set) => html`<li key=${set.id}><button type="button" onClick=${() => close(set.name)}>
        <span>${set.name}<small>${size(set)}${has(set) && ' · już w zestawie'}</small></span></button></li>`)}</ul>
      <${TextField} label="Nazwa nowego zestawu" value=${name} onChange=${setName} />
    <//>`;
}
/** Dopisuje przepisy do wybranego albo nowego zestawu; zwraca true, gdy to zrobiono. */
export async function addToSet(recipeIds) {
  const name = await openDialog((close) => html`<${AddToSetDialog} recipeIds=${recipeIds} close=${close} />`);
  if (!name) return false;
  await update((s) => change.addToSet(s, name, recipeIds));
  toast(`Dodano do zestawu „${change.findSet(getState(), name).name}”`);
  return true;
}
