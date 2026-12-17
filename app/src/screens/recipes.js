import { useEffect, useState } from '../../vendor/preact-htm.js';
import { encodeBundle, shareRecipes } from '../domain/bundle.js';
import * as change from '../domain/changes.js';
import { dateLabel, today } from '../domain/dates.js';
import { costOf, MEAL_TYPES, recipeNutrition, scaleNutrition, sumNutrition, nutritionFor, unique, unitOf } from '../domain/model.js';
import { substitutions, substituteWith, withIngredients } from '../domain/meals.js';
import { matchesQuery, money, normalized, number, recipeAmount } from '../domain/text.js';
import { allRecipes, getState, ingredientIndex, photosOf, recipeIndex, update } from '../store.js';
import {
  Button, Chip, Dialog, Empty, Field, Icon, IconButton, Link, Menu, Screen, SearchField, Section, Select, Stepper, TextField,
  choose, confirm, confirmDelete, confirmDiscard, cx, html, openDialog, toast, useRemembered,
} from '../ui/kit.js';
import { AmountFields, MEAL_NAMES, SelectedIngredients, amountInput, askDate, askIngredientFilter, costText, detailsText, ingredientName, nutritionText, pickIngredient, recipeLine } from '../ui/menu.js';
import { InstallHint, Photo, deliverFile, importPhoto, pickFile, print } from '../ui/platform.js';
import { go, leave, useGuard } from '../ui/router.js';
import { addToSet } from './sets.js';

const knownTags = () => unique(allRecipes().flatMap((recipe) => recipe.tags)).sort((a, b) => a.localeCompare(b, 'pl'));
const toggled = (items, item) => (items.includes(item) ? items.filter((other) => other !== item) : [...items, item]);

async function sendRecipes(recipes, name) {
  await deliverFile(`${name}.json`, encodeBundle(shareRecipes(getState(), recipes), await photosOf(recipes)));
}

export function RecipesScreen() {
  const [filter, setFilter] = useRemembered('recipes', { query: '', type: null, favorites: false, tag: null, ingredients: [] });
  const [selected, setSelected] = useState(null);
  const set = (next) => setFilter({ ...filter, ...next });
  const recipes = allRecipes();
  const tags = knownTags();
  const chosen = filter.ingredients.filter((id) => ingredientIndex().has(id));
  const matching = recipes.filter((recipe) =>
    matchesQuery(recipe.name, filter.query) && (!filter.type || recipe.mealType === filter.type) &&
    (!filter.favorites || recipe.favorite) && (!filter.tag || recipe.tags.includes(filter.tag)));
  const visible = withIngredients(matching, chosen);
  const search = html`
    <div class="search-row">
      <${SearchField} value=${filter.query} onChange=${(query) => set({ query })} />
      <button type="button" class="icon-button" aria-label=${chosen.length ? `Filtruj po składnikach, wybrano: ${chosen.length}` : 'Filtruj po składnikach'} title="Filtruj po składnikach"
        aria-pressed=${String(chosen.length > 0)} onClick=${async () => set({ ingredients: await askIngredientFilter(matching, chosen) })}>
        <${Icon} name="filter" />${chosen.length > 0 && html`<span class="badge">${chosen.length}</span>`}</button>
    </div>
    <${SelectedIngredients} ids=${chosen} onRemove=${(id) => set({ ingredients: chosen.filter((other) => other !== id) })} />`;

  if (selected) {
    const picked = new Set(selected);
    return html`
      <${Screen} title=${`Wybrano: ${selected.length}`} actions=${html`
        <${IconButton} icon="share" label="Udostępnij" disabled=${!selected.length}
          onClick=${() => sendRecipes(recipes.filter((recipe) => picked.has(recipe.id)), 'przepisy')} />
        <${IconButton} icon="close" label="Zakończ wybieranie" onClick=${() => setSelected(null)} />`}
        footer=${html`<${Button} disabled=${!selected.length} onClick=${async () => (await addToSet(selected)) && setSelected(null)}>Dodaj do zestawu<//>
          <${Button} kind="filled" disabled=${!selected.length} onClick=${() => go('/zakupy/nowe', { przepisy: selected.join(',') })}>Utwórz listę zakupów<//>`}>
        ${search}
        ${visible.some((recipe) => !picked.has(recipe.id)) && html`<${Button} icon="check" onClick=${() => setSelected([...new Set([...selected, ...visible.map((recipe) => recipe.id)])])}>Zaznacz wszystkie widoczne (${visible.length})<//>`}
        <ul class="list">${visible.map((recipe) => html`<li key=${recipe.id}><label class="row check">
          <input type="checkbox" checked=${picked.has(recipe.id)} onChange=${() => setSelected(toggled(selected, recipe.id))} />
          <span>${recipe.name}<small>${recipeLine(recipe)}</small></span></label></li>`)}</ul>
      <//>`;
  }
  return html`
    <${Screen} title="Przepisy" actions=${html`
      <${IconButton} icon="add" label="Nowy przepis" onClick=${() => go('/przepis/nowy')} />
      <${Menu} items=${[
        recipes.length && { label: 'Wybierz kilka przepisów', icon: 'check', run: () => setSelected([]) },
        { label: 'Zestawy przepisów', icon: 'sets', run: () => go('/zestawy') },
        { label: 'Import, eksport i kopia danych', icon: 'transfer', run: () => go('/dane') },
      ]} />`}>
      <${BackupReminder} />
      ${!recipes.length ? html`
        <${Empty} action=${html`<${Button} kind="filled" onClick=${() => go('/dane')}>Importuj z pliku<//>`}>Nie masz jeszcze przepisów. Dodaj własny przyciskiem + albo zaimportuj plik z przepisami.<//>
        <${InstallHint} />` : html`
        ${search}
        <div class="chips">
          <${Chip} selected=${filter.favorites} onClick=${() => set({ favorites: !filter.favorites })}>Ulubione<//>
          ${MEAL_TYPES.map((type) => html`<${Chip} key=${type} selected=${filter.type === type} onClick=${() => set({ type: filter.type === type ? null : type })}>${MEAL_NAMES[type]}<//>`)}
          ${tags.map((tag) => html`<${Chip} key=${`tag ${tag}`} selected=${filter.tag === tag} onClick=${() => set({ tag: filter.tag === tag ? null : tag })}>${tag}<//>`)}
        </div>
        <ul class="list">${visible.map((recipe) => html`<li key=${recipe.id} class="row">
          <${Link} to=${`/przepis/${recipe.id}`}>${recipe.photo && html`<${Photo} name=${recipe.photo} />`}<span>${recipe.name}<small>${recipeLine(recipe)}</small></span><//>
          <${FavoriteButton} recipe=${recipe} /></li>`)}</ul>
        ${!visible.length && html`<p>Nic nie znaleziono.</p>`}`}
    <//>`;
}

const MONTH = 30 * 86_400_000;
/** Telefon nie robi kopii tych danych, więc raz w miesiącu przypominamy o ich zapisaniu. */
function BackupReminder() {
  const { settings, recipes } = getState();
  const last = Math.max(settings.lastBackup, settings.since);
  return recipes.length > 0 && Date.now() - last > MONTH && html`
    <aside class="card hint"><p>Od ponad miesiąca nie zapisano kopii danych. Są tylko w tym telefonie.</p>
      <${Button} onClick=${() => go('/dane')}>Zapisz kopię<//></aside>`;
}

const FavoriteButton = ({ recipe }) => html`<${IconButton} icon="star" filled=${recipe.favorite} aria-pressed=${String(recipe.favorite)}
  label=${recipe.favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'} onClick=${() => update((s) => change.saveRecipe(s, { ...recipe, favorite: !recipe.favorite }))} />`;

export const Missing = ({ parent }) => html`<${Screen} title="Nie znaleziono" parent=${parent}><p>Tej pozycji już nie ma.</p><//>`;

// --- Szczegóły ---

export function RecipeScreen({ id, query }) {
  const recipe = recipeIndex().get(id);
  const [servings, setServings] = useState(Number(query.porcje) || recipe?.servings || 1);
  if (!recipe) return html`<${Missing} parent="/przepisy" />`;
  const ingredients = ingredientIndex();
  const nutrition = recipeNutrition(recipe, ingredients);
  const cost = costOf(recipe.items, ingredients);
  const scale = servings / recipe.servings;

  const addToPlan = async () => {
    const date = await askDate('Dodaj do planu', 'Dzień', today());
    if (!date) return;
    const { people } = getState();
    // Sami planujemy tyle porcji, ile ustawiono; z domownikami każdy dostaje jedną i zmienia ją w planie
    await update((s) => change.savePlan(s, [{
      id: crypto.randomUUID(), date, mealType: recipe.mealType, recipeId: id, servings: people.length ? 1 : servings,
      eaten: false, portions: Object.fromEntries(people.map((person) => [person.id, 1])), eatenBy: [],
    }]));
    toast(`Dodano do planu: ${dateLabel(date)}`, { label: 'Otwórz', run: () => go('/plan', { dzien: date }) });
  };
  const remove = async () => {
    if (!(await confirmDelete('Usunąć przepis?', 'Przepis zniknie też z planu posiłków. Zapisane listy zakupów pozostaną.'))) return;
    leave('/przepisy');
    update((s) => change.deleteRecipe(s, id));
  };

  return html`
    <${Screen} title=${recipe.name} parent="/przepisy" wide actions=${html`
      <${FavoriteButton} recipe=${recipe} />
      <${Menu} items=${[
        { label: 'Edytuj', icon: 'edit', run: () => go(`/przepis/${id}/edycja`) },
        { label: 'Dodaj do zestawu', icon: 'sets', run: () => addToSet([id]) },
        { label: 'Wyślij do innej aplikacji Moje Menu', icon: 'share', run: () => sendRecipes([recipe], recipe.name) },
        { label: 'Drukuj lub zapisz PDF', icon: 'copy', run: () => print(html`<${PrintedRecipe} recipe=${recipe} servings=${servings} />`) },
        { label: 'Usuń', icon: 'trash', danger: true, run: remove },
      ]} />`}
      footer=${html`<${Button} onClick=${addToPlan}>Dodaj do planu<//>
        <${Button} kind="filled" onClick=${() => go(`/gotuj/${id}`, { porcje: servings })}>Gotuj<//>`}>
      <${Photo} name=${recipe.photo} alt=${recipe.name} />
      <p class="muted">${[MEAL_NAMES[recipe.mealType], ...recipe.tags].join(' · ')}</p>
      <div class="card">
        <h3>W jednej porcji</h3>
        <p>${nutritionText(nutrition)}</p>
        ${detailsText(nutrition) && html`<p class="small">${detailsText(nutrition)}</p>`}
        <${Link} to="/ceny" query=${{ skladniki: recipe.items.map((item) => item.ingredientId).join(',') }} class="small">
          ${costText({ ...cost, amount: cost.amount / recipe.servings })?.replace(/^/, 'Koszt porcji: ') ?? 'Dodaj ceny, aby poznać koszt'}<//>
      </div>
      <div class="split"><h2>Składniki</h2><${Stepper} value=${servings} onChange=${setServings} /></div>
      <p class="small">Dotknij składnika, aby go zamienić.</p>
      <ul class="list">${recipe.items.map((item, index) => html`
        ${item.section && item.section !== recipe.items[index - 1]?.section && html`<li class="subhead">${item.section}</li>`}
        <li key=${index}><button type="button" class="row" onClick=${() => substitute(recipe, index, scale)}>
          <span>${ingredientName(item.ingredientId)}</span><span class="value">${amountOf(item, scale)}</span></button></li>`)}</ul>
      ${recipe.steps.length > 0 && html`<${Section} title="Wykonanie"><ol class="steps">${recipe.steps.map((step) => html`<li>${step}</li>`)}</ol><//>`}
      ${recipe.notes && html`<${Section} title="Notatki"><p class="notes">${recipe.notes}</p><//>`}
    <//>`;
}

export const amountOf = (item, scale) => recipeAmount(item.grams * scale, unitOf(ingredientIndex().get(item.ingredientId), item.unit));

const PrintedRecipe = ({ recipe, servings }) => {
  const nutrition = recipeNutrition(recipe, ingredientIndex());
  return html`
    <h1>${recipe.name}</h1>
    <p>Porcje: ${number(servings, 2)} · w jednej porcji ${nutritionText(nutrition)}</p>
    <${Photo} name=${recipe.photo} />
    <h2>Składniki</h2>
    <ul>${recipe.items.map((item) => html`<li>${ingredientName(item.ingredientId)} – ${amountOf(item, servings / recipe.servings)}</li>`)}</ul>
    ${recipe.steps.length > 0 && html`<h2>Wykonanie</h2><ol>${recipe.steps.map((step) => html`<li>${step}</li>`)}</ol>`}
    ${recipe.notes && html`<h2>Notatki</h2><p>${recipe.notes}</p>`}`;
};

// --- Zamiana składnika ---

function SubstituteDialog({ item, scale, close }) {
  const [sameKcal, setSameKcal] = useState(false);
  const ingredients = ingredientIndex();
  const found = substitutions(item, getState().substituteGroups, ingredients, sameKcal);
  const kcal = (other) => nutritionFor(ingredients.get(other.ingredientId), other.grams * scale).kcal;
  const difference = (other) => {
    const value = kcal(other) - kcal(item);
    return `${amountOf(other, scale)} · ${value > 0 ? '+' : ''}${number(value, 0)} kcal`;
  };
  return html`
    <${Dialog} title=${`Zamień: ${ingredientName(item.ingredientId)}`} close=${close}>
      <div class="chips"><${Chip} selected=${!sameKcal} onClick=${() => setSameKcal(false)}>Wg tabeli zamian<//>
        <${Chip} selected=${sameKcal} onClick=${() => setSameKcal(true)}>Te same kcal<//></div>
      ${!found.length && html`<p>Ten składnik nie należy do żadnej grupy zamienników.</p>`}
      <ul class="options">${found.map((option) => html`<li key=${option.item.ingredientId}><button type="button" onClick=${() => close(option.item)}>
        <span>${ingredientName(option.item.ingredientId)}<small>${difference(option.item)}</small></span></button></li>`)}
        <li><button type="button" class="create" onClick=${() => close('other')}>Wybierz inny składnik…</button></li></ul>
    <//>`;
}

async function substitute(recipe, index, scale) {
  const item = recipe.items[index];
  let replacement = await openDialog((close) => html`<${SubstituteDialog} item=${item} scale=${scale} close=${close} />`);
  if (replacement === 'other') {
    const target = await pickIngredient({ except: new Set([item.ingredientId]) });
    replacement = target && substituteWith(item, target, ingredientIndex());
  }
  if (!replacement) return;
  const asNew = { label: 'Zapisz jako nowy' };
  const chosen = await choose({
    title: `${ingredientName(item.ingredientId)} → ${ingredientName(replacement.ingredientId)}`,
    text: 'Zmienić ten przepis czy zapisać zmianę jako nowy, a oryginał zostawić bez zmian? W opisie wykonania nazwa składnika się nie zmieni.',
    items: [{ label: 'Zmień przepis' }, asNew],
  });
  if (!chosen) return;
  const changed = { ...recipe, items: recipe.items.with(index, replacement) };
  if (chosen === asNew) Object.assign(changed, { id: crypto.randomUUID(), name: `${recipe.name} (wersja)`, favorite: false });
  await update((s) => change.saveRecipe(s, changed));
  if (chosen === asNew) go(`/przepis/${changed.id}`);
}

// --- Edycja ---

let lastKey = 0;
const keyed = (value) => ({ key: ++lastKey, ...value });

function editable(recipe) {
  const ingredients = ingredientIndex();
  return {
    name: recipe?.name ?? '', mealType: recipe?.mealType ?? 'LUNCH', servings: recipe?.servings ?? 1, notes: recipe?.notes ?? '',
    photo: recipe?.photo ?? null, tags: recipe?.tags ?? [], tagInput: '',
    items: (recipe?.items ?? []).map((item) => keyed({
      ingredientId: item.ingredientId, section: item.section, amount: amountInput(item.grams, unitOf(ingredients.get(item.ingredientId), item.unit)),
    })),
    steps: (recipe?.steps ?? []).map((text) => keyed({ text })),
  };
}

/** Kilka tagów można wpisać po przecinku. Znany tag zachowuje swoją pisownię ("Szybkie" = "szybkie"). */
function withTags(tags, text) {
  const known = new Map([...tags, ...knownTags()].map((tag) => [normalized(tag), tag]));
  const added = text.split(',').map((tag) => tag.trim()).filter(Boolean).map((tag) => known.get(normalized(tag)) ?? tag);
  return unique([...tags, ...added], normalized);
}
const move = (items, index, offset) => {
  const next = [...items];
  next.splice(index + offset, 0, ...next.splice(index, 1));
  return next;
};

export function RecipeEditScreen({ id }) {
  const original = id ? recipeIndex().get(id) : null;
  const [initial] = useState(() => editable(original));
  const [draft, setDraft] = useState(initial);
  useGuard(draft !== initial, confirmDiscard);
  if (id && !original) return html`<${Missing} parent="/przepisy" />`;

  const set = (next) => setDraft((current) => ({ ...current, ...next }));
  const edit = (list, key, next) => setDraft((current) => ({ ...current, [list]: current[list].map((item) => (item.key === key ? { ...item, ...next } : item)) }));
  const remove = (list, key) => setDraft((current) => ({ ...current, [list]: current[list].filter((item) => item.key !== key) }));
  const ingredients = ingredientIndex();
  const valid = draft.name.trim() && draft.items.length > 0 && draft.items.every((item) => item.amount.grams > 0);
  const perServing = scaleNutrition(sumNutrition(draft.items.map((item) => nutritionFor(ingredients.get(item.ingredientId), item.amount.grams ?? 0))), 1 / draft.servings);

  const addIngredient = async () => {
    const picked = await pickIngredient({ create: true });
    if (!picked) return;
    const ingredient = picked.create ? await createIngredient(picked.create) : picked;
    if (!ingredient) return;
    // Najwygodniejsza jest pierwsza miara domowa, a gdy jej brak - gramy
    const [unit] = ingredient.units;
    setDraft((current) => ({ ...current, items: [...current.items, keyed({ ingredientId: ingredient.id, section: current.items.at(-1)?.section ?? null, amount: amountInput(unit?.grams ?? 100, unit) })] }));
  };
  const addPhoto = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    try {
      const photo = await importPhoto(file);
      set({ photo });
    } catch {
      toast('Nie udało się odczytać zdjęcia');
    }
  };
  const save = async () => {
    const recipe = {
      id: original?.id ?? crypto.randomUUID(), name: draft.name.trim(), mealType: draft.mealType, servings: draft.servings,
      items: draft.items.map(({ ingredientId, amount, section }) => ({ ingredientId, grams: amount.grams, unit: amount.unit, section: section?.trim() || null })),
      steps: draft.steps.map((step) => step.text.trim()).filter(Boolean), notes: draft.notes.trim(), favorite: original?.favorite ?? false,
      tags: withTags(draft.tags, draft.tagInput), photo: draft.photo,
    };
    await update((s) => change.saveRecipe(s, recipe));
    leave(`/przepis/${recipe.id}`);
  };

  return html`
    <${Screen} title=${original ? 'Edycja przepisu' : 'Nowy przepis'} parent="/przepisy"
      footer=${html`<${Button} kind="filled" disabled=${!valid} onClick=${save}>Zapisz<//>`}>
      <${TextField} label="Nazwa przepisu" value=${draft.name} onChange=${(name) => set({ name })} />
      <${Select} label="Rodzaj posiłku" value=${draft.mealType} options=${MEAL_TYPES.map((type) => [type, MEAL_NAMES[type]])} onChange=${(mealType) => set({ mealType })} />
      <div class="split"><span>Liczba porcji<small>Na ile porcji podajesz ilości składników</small></span><${Stepper} value=${draft.servings} onChange=${(servings) => set({ servings })} /></div>
      ${draft.photo && html`<${Photo} name=${draft.photo} />`}
      <div class="buttons"><${Button} onClick=${addPhoto}>${draft.photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'}<//>
        ${draft.photo && html`<${Button} kind="text danger" onClick=${() => set({ photo: null })}>Usuń zdjęcie<//>`}</div>

      <${Section} title="Składniki">
        ${draft.items.map((item) => html`<div class="card" key=${item.key}>
          <div class="split"><strong>${ingredientName(item.ingredientId)}</strong><${IconButton} icon="close" label="Usuń składnik" onClick=${() => remove('items', item.key)} /></div>
          <${AmountFields} ingredient=${ingredients.get(item.ingredientId)} value=${item.amount} onChange=${(amount) => edit('items', item.key, { amount })} />
          ${(item.section != null) && html`<${TextField} label="Grupa składników, np. Sos" value=${item.section} onChange=${(section) => edit('items', item.key, { section })} />`}
        </div>`)}
        <div class="buttons"><${Button} icon="add" onClick=${addIngredient}>Dodaj składnik<//>
          ${draft.items.some((item) => item.section == null) && html`<${Button} kind="text" onClick=${() => set({ items: draft.items.map((item) => ({ ...item, section: item.section ?? '' })) })}>Podziel na grupy<//>`}</div>
        ${draft.items.length > 0 && html`<p class="small">W jednej porcji: ${nutritionText(perServing)}</p>`}
      <//>

      <${Section} title="Wykonanie">
        ${draft.steps.map((step, index) => html`<div class="step-edit" key=${step.key}>
          <${TextField} rows="3" label=${`Krok ${index + 1}`} value=${step.text} onChange=${(text) => edit('steps', step.key, { text })} />
          <div><${IconButton} icon="up" label="Przesuń wyżej" disabled=${index === 0} onClick=${() => set({ steps: move(draft.steps, index, -1) })} />
            <${IconButton} icon="down" label="Przesuń niżej" disabled=${index === draft.steps.length - 1} onClick=${() => set({ steps: move(draft.steps, index, 1) })} />
            <${IconButton} icon="close" label="Usuń krok" onClick=${() => remove('steps', step.key)} /></div></div>`)}
        <${Button} icon="add" onClick=${() => set({ steps: [...draft.steps, keyed({ text: '' })] })}>Dodaj krok<//>
      <//>
      <${TextField} rows="3" label="Notatki" value=${draft.notes} onChange=${(notes) => set({ notes })} />

      <${Section} title="Tagi">
        <div class="chips wrap">${unique([...draft.tags, ...knownTags()]).map((tag) => html`<${Chip} key=${tag} selected=${draft.tags.includes(tag)} onClick=${() => set({ tags: toggled(draft.tags, tag) })}>${tag}<//>`)}</div>
        <div class="inline"><${TextField} label="Dodaj tag" placeholder="np. szybkie, do pracy" value=${draft.tagInput} onChange=${(tagInput) => set({ tagInput })} />
          <${IconButton} icon="add" label="Dodaj tag" disabled=${!draft.tagInput.trim()} onClick=${() => set({ tags: withTags(draft.tags, draft.tagInput), tagInput: '' })} /></div>
      <//>
      ${!valid && html`<p class="small">Dodaj nazwę i co najmniej jeden składnik z poprawną ilością.</p>`}
    <//>`;
}

/** Nowy składnik w trakcie edycji przepisu - w oknie, żeby nie opuszczać niezapisanego przepisu. */
async function createIngredient(name) {
  const { askIngredient } = await import('./ingredients.js');
  return askIngredient(name);
}
