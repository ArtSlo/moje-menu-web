// Elementy znające dane Mojego Menu: nazwy, wartości odżywcze, koszty i okna wyboru.
import { html, useState } from '../../vendor/preact-htm.js';
import { number, count, matchesQuery, money, normalized, parseAmount, weight } from '../domain/text.js';
import { ingredientUsage, withIngredients } from '../domain/meals.js';
import { recipeNutrition, shoppingUnit, unitOf } from '../domain/model.js';
import { allIngredients, allRecipes, ingredientIndex } from '../store.js';
import { Button, DateField, Dialog, Icon, NumberField, Progress, SearchField, Select, openDialog } from './kit.js';

export const MEAL_NAMES = { BREAKFAST: 'Śniadanie', LUNCH: 'Obiad', DINNER: 'Kolacja', SNACK: 'Przekąska' };
export const CATEGORY_NAMES = {
  VEGETABLES: 'Warzywa', FRUITS: 'Owoce', BREAD: 'Pieczywo', MEAT: 'Mięso i wędliny', FISH: 'Ryby i owoce morza', DAIRY: 'Nabiał i jaja',
  FROZEN: 'Mrożonki', GRAINS: 'Produkty sypkie', PRESERVES: 'Przetwory i konserwy', NUTS: 'Orzechy i nasiona', FATS: 'Oleje i tłuszcze',
  SAUCES: 'Sosy i dodatki', SPICES: 'Przyprawy i zioła', SWEETS: 'Słodycze i słodziki', DRINKS: 'Napoje i soki', OTHER: 'Inne',
};
export const ingredientName = (id) => ingredientIndex().get(id)?.name ?? '?';

// --- Wartości i koszty ---

export const nutritionText = (n) => `${number(n.kcal, 0)} kcal · B ${number(n.protein, 0)} · W ${number(n.carbs, 0)} · T ${number(n.fat, 0)}`;
/** Błonnik, cukry i sól; null, gdy nic o nich nie wiadomo. "Co najmniej" oznacza, że części składników brakuje danych. */
export function detailsText(n) {
  const parts = [
    n.fiber != null && `Błonnik ${number(n.fiber, 0)} g`, n.sugar != null && `Cukry ${number(n.sugar, 0)} g`, n.salt != null && `Sól ${number(n.salt, 1)} g`,
  ].filter(Boolean).join(' · ');
  if (!parts) return null;
  return n.partial ? `Co najmniej: ${parts}` : parts;
}
/** Null, gdy żaden składnik nie ma ceny. */
export const costText = ({ amount, unpriced }) =>
  amount <= 0 ? null : `ok. ${money(amount)}${unpriced ? ` (składniki bez ceny: ${unpriced})` : ''}`;

export const recipeLine = (recipe) => `${MEAL_NAMES[recipe.mealType]} · ${nutritionText(recipeNutrition(recipe, ingredientIndex()))}`;

// --- Dzienny cel ---

export function goalText(goal) {
  const macros = [['B', goal.protein], ['W', goal.carbs], ['T', goal.fat]].filter(([, value]) => value != null).map(([label, value]) => `${label} ${number(value, 0)}`);
  const limits = [
    goal.fiber != null && `Błonnik od ${number(goal.fiber)} g`, goal.sugar != null && `Cukry do ${number(goal.sugar)} g`, goal.salt != null && `Sól do ${number(goal.salt)} g`,
  ].filter(Boolean);
  return { main: [`${number(goal.kcal, 0)} kcal`, ...macros].join(' · '), limits: limits.join(' · ') };
}

/** [etykieta, pole, dopuszczalne przekroczenie, miejsca po przecinku] */
const GOAL_BARS = [
  ['kcal', 'kcal', 0.05, 0],
  ['Białko', 'protein', 0.25, 0], // nadwyżka białka nie szkodzi celowi
  ['Węglowodany', 'carbs', 0.05, 0],
  ['Tłuszcz', 'fat', 0.05, 0],
  ['Błonnik', 'fiber', Infinity, 0], // to minimum
  ['Cukry', 'sugar', 0.05, 0],
  ['Sól', 'salt', 0.05, 1],
];
export const GoalProgress = ({ total, goal }) => html`
  <div class="goal">${GOAL_BARS.filter(([, key]) => goal[key] > 0).map(([label, key, tolerance, decimals]) => {
    const value = total[key] ?? 0;
    return html`<div key=${key}><span>${label}</span><${Progress} label=${label} value=${value / goal[key]} over=${value > goal[key] * (1 + tolerance)} />
      <span>${number(value, decimals)} z ${number(goal[key], decimals)}</span></div>`;
  })}</div>`;

const GOAL_FIELDS = [['kcal', 'kcal'], ['protein', 'Białko (g)'], ['carbs', 'Węglowodany (g)'], ['fat', 'Tłuszcz (g)']];
const LIMIT_FIELDS = [['fiber', 'Błonnik: co najmniej (g)'], ['sugar', 'Cukry: najwyżej (g)'], ['salt', 'Sól: najwyżej (g)']];
const ALL_FIELDS = [...GOAL_FIELDS, ...LIMIT_FIELDS].map(([key]) => key);

export const goalInput = (goal) => Object.fromEntries(ALL_FIELDS.map((key) => [key, goal?.[key] != null ? number(goal[key]) : '']));
export const isGoalBlank = (input) => ALL_FIELDS.every((key) => !input[key].trim());
/** Null, dopóki nie ma poprawnych kalorii. */
export function readGoal(input) {
  const goal = Object.fromEntries(ALL_FIELDS.map((key) => [key, parseAmount(input[key])]));
  return goal.kcal > 0 && ALL_FIELDS.every((key) => !input[key].trim() || goal[key] != null) ? goal : null;
}
export function GoalFields({ input, onChange }) {
  const field = ([key, label]) => html`<${NumberField} key=${key} label=${label} value=${input[key]} onChange=${(value) => onChange({ ...input, [key]: value })} />`;
  const [protein, carbs, fat] = ['protein', 'carbs', 'fat'].map((key) => parseAmount(input[key]));
  return html`
    <div class="grid">${GOAL_FIELDS.map(field)}</div>
    ${protein != null && carbs != null && fat != null && html`<p class="small">Z podanych makroskładników wychodzi ${number(4 * protein + 4 * carbs + 9 * fat, 0)} kcal.</p>`}
    <p class="small">Opcjonalnie. Cukry obejmują też naturalne, np. z owoców i mleka.</p>
    ${LIMIT_FIELDS.map(field)}`;
}
function GoalDialog({ goal, close }) {
  const [input, setInput] = useState(goalInput(goal));
  const result = readGoal(input);
  return html`
    <${Dialog} title="Dzienny cel" close=${close} confirm=${{ label: 'Zapisz', disabled: !result, run: () => close({ goal: result }) }}>
      <p class="small">Kalorie są wymagane, makroskładniki możesz zostawić puste. Suma dnia obejmuje wszystkie zaplanowane porcje.</p>
      <${GoalFields} input=${input} onChange=${setInput} />
      ${goal && html`<${Button} kind="text danger" onClick=${() => close({ goal: null })}>Usuń cel<//>`}
    <//>`;
}
/** Wynik: {goal} (null usuwa cel) albo undefined po rezygnacji. */
export const askGoal = (goal) => openDialog((close) => html`<${GoalDialog} goal=${goal} close=${close} />`);

// --- Okna wyboru ---

function Picker({ title, items, hint, create, close }) {
  const [query, setQuery] = useState('');
  const found = items.filter((item) => matchesQuery(item.name, query));
  const name = query.trim();
  const canCreate = create && name && !items.some((item) => normalized(item.name) === normalized(name));
  return html`
    <${Dialog} title=${title} close=${close}>
      <${SearchField} value=${query} onChange=${setQuery} />
      <ul class="options">
        ${canCreate && html`<li><button type="button" class="create" onClick=${() => close({ create: name })}>Dodaj nowy: „${name}”</button></li>`}
        ${found.map((item) => html`<li key=${item.id}><button type="button" onClick=${() => close(item)}><span>${item.name}<small>${hint(item)}</small></span></button></li>`)}
      </ul>
      ${!found.length && !canCreate && html`<p>Nic nie znaleziono.</p>`}
    <//>`;
}
function IngredientFilter({ recipes, initial, onChange, close }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(initial);
  const found = withIngredients(recipes, selected);
  const usage = ingredientUsage(found); // tylko składniki, które zostawią choć jeden przepis
  const change = (next) => {
    setSelected(next);
    onChange(next);
  };
  const toggle = (id) => {
    change(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]);
    setQuery('');
  };
  const visible = allIngredients().filter((ingredient) => usage.has(ingredient.id) && matchesQuery(ingredient.name, query));
  return html`
    <form class="tall" onSubmit=${(e) => { e.preventDefault(); close(); }}>
      <h2>Filtruj po składnikach</h2>
      <div class="filter-top">
        <${SearchField} value=${query} onChange=${setQuery} />
        <${SelectedIngredients} ids=${selected} onRemove=${toggle} />
      </div>
      <div class="dialog-body">
        <p class="small">Pokażemy przepisy, które mają wszystkie wybrane składniki. Liczba mówi, w ilu z nich jest dany składnik.</p>
        <ul class="list">${visible.map((ingredient) => html`<li key=${ingredient.id}><label class="row check">
          <input type="checkbox" checked=${selected.includes(ingredient.id)} onChange=${() => toggle(ingredient.id)} />
          <span>${ingredient.name}</span><span class="value">${usage.get(ingredient.id)}</span></label></li>`)}</ul>
        ${!visible.length && html`<p>Nic nie znaleziono.</p>`}
      </div>
      <div class="dialog-actions">
        ${selected.length > 0 && html`<button type="button" class="button text" onClick=${() => change([])}>Wyczyść filtr</button>`}
        <button type="submit" class="button filled">Pokaż przepisy (${found.length})</button>
      </div>
    </form>`;
}
/** Zwraca wybrane id. Zamknięcie okna w dowolny sposób zachowuje wybór. */
export async function askIngredientFilter(recipes, initial) {
  let chosen = initial;
  await openDialog((close) => html`<${IngredientFilter} recipes=${recipes} initial=${initial} close=${close} onChange=${(ids) => { chosen = ids; }} />`);
  return chosen;
}
/** Wybrane składniki; dotknięcie usuwa składnik z filtra. */
export const SelectedIngredients = ({ ids, onRemove }) => ids.length > 0 && html`
  <div class="chips">${ids.map((id) => html`<button key=${id} type="button" class="chip chosen" aria-label=${`Usuń z filtra: ${ingredientName(id)}`}
    onClick=${() => onRemove(id)}>${ingredientName(id)}<${Icon} name="close" /></button>`)}</div>`;

/** create pozwala zwrócić {create: nazwa} zamiast istniejącego składnika. */
export const pickIngredient = ({ title = 'Wybierz składnik', create = false, except = new Set() } = {}) => openDialog((close) => html`
  <${Picker} title=${title} create=${create} close=${close} items=${allIngredients().filter((ingredient) => !except.has(ingredient.id))}
    hint=${(ingredient) => CATEGORY_NAMES[ingredient.category]} />`);
/** Pasujące do posiłku przepisy są na początku. */
export const pickRecipe = (mealType) => openDialog((close) => html`
  <${Picker} title="Wybierz przepis" close=${close} hint=${recipeLine}
    items=${[...allRecipes()].sort((a, b) => (b.mealType === mealType) - (a.mealType === mealType))} />`);

/** Pola miary i ilości; value: {text, unit, grams}. Zmiana miary zachowuje gramaturę. */
export const amountInput = (grams, unit) => ({ grams, unit: unit?.name ?? null, text: grams == null ? '' : number(grams / (unit?.grams ?? 1), 2) });
export function AmountFields({ ingredient, value, onChange, label = 'Ilość' }) {
  const unit = unitOf(ingredient, value.unit);
  return html`
    <div class="amount">
      <${NumberField} label=${label} value=${value.text} onChange=${(text) => {
        const amount = parseAmount(text);
        onChange({ ...value, text, grams: amount == null ? null : amount * (unit?.grams ?? 1) });
      }} />
      <${Select} label="Miara" value=${value.unit ?? ''} options=${[['', 'gramy'], ...ingredient.units.map(({ name }) => [name, name])]}
        onChange=${(name) => onChange(value.grams == null ? { ...value, unit: name || null } : amountInput(value.grams, unitOf(ingredient, name)))} />
    </div>
    ${unit && value.grams != null && html`<p class="small">= ${weight(value.grams)}</p>`}`;
}

function AmountDialog({ title, ingredient, batch, allowZero, close }) {
  const [amount, setAmount] = useState(amountInput(batch?.grams ?? null, shoppingUnit(ingredient)));
  const [expiresOn, setExpiresOn] = useState(batch?.expiresOn ?? null);
  const valid = amount.grams != null && (allowZero || amount.grams > 0);
  return html`
    <${Dialog} title=${title} close=${close} confirm=${{ label: 'Zapisz', disabled: !valid, run: () => close({ grams: amount.grams, expiresOn }) }}>
      <p>${ingredient.name}</p>
      <${AmountFields} ingredient=${ingredient} value=${amount} onChange=${setAmount} />
      <${DateField} label="Termin ważności" hint="Opcjonalnie" value=${expiresOn} onChange=${setExpiresOn} />
    <//>`;
}
/** Wynik: partia {grams, expiresOn}. */
export const askAmount = (props) => openDialog((close) => html`<${AmountDialog} ...${props} close=${close} />`);

function DateDialog({ title, label, initial, close }) {
  const [value, setValue] = useState(initial);
  return html`<${Dialog} title=${title} close=${close} confirm=${{ label: 'Zapisz', disabled: !value, run: () => close(value) }}>
    <${DateField} label=${label} value=${value} onChange=${setValue} /><//>`;
}
export const askDate = (title, label, initial = null) => openDialog((close) => html`<${DateDialog} title=${title} label=${label} initial=${initial} close=${close} />`);

export const portions = (value) => count(value, 'porcja');
