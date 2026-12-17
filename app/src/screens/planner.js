import { useEffect, useMemo, useRef, useState } from '../../vendor/preact-htm.js';
import * as change from '../domain/changes.js';
import { addDays, dayLabel, period, shortLabel, today, weekStart } from '../domain/dates.js';
import {
  MEAL_TYPES, ZERO, addNutrition, byDayOrder, costOf, eatersOf, freshness, isCooked, isEatenBy, isUsable, recipeNutrition, scaleNutrition,
  servingsOf, sumNutrition, totalServings, withServings,
} from '../domain/model.js';
import { fitPortions, inSets, suggestDay } from '../domain/meals.js';
import { allPeople, allRecipes, allSets, getState, ingredientIndex, recipeIndex, setSettings, update } from '../store.js';
import {
  Button, Chip, DateField, Dialog, Empty, IconButton, Link, Menu, Screen, Section, Spinner, Stepper, Switch, TextField,
  choose, confirmDelete, cx, html, openDialog, painted, toast, useRemembered,
} from '../ui/kit.js';
import { GoalFields, GoalProgress, MEAL_NAMES, askGoal, costText, detailsText, goalInput, goalText, isGoalBlank, nutritionText, pickRecipe, portions, readGoal } from '../ui/menu.js';
import { go } from '../ui/router.js';

const perServing = (recipe) => recipeNutrition(recipe, ingredientIndex());
const newEntry = (date, mealType, recipeId, servings, people) =>
  ({ id: crypto.randomUUID(), date, mealType, recipeId, servings, eaten: false, portions: people, eatenBy: [] });

/** Posiłki dnia z przepisami, w kolejności jedzenia. */
const mealsOn = (date) => getState().mealPlan.filter((entry) => entry.date === date && recipeIndex().has(entry.recipeId))
  .sort(byDayOrder).map((entry) => ({ entry, recipe: recipeIndex().get(entry.recipeId) }));

export function PlannerScreen({ query }) {
  const [start, setStart] = useRemembered('week', weekStart(today()));
  useEffect(() => {
    if (query.dzien) setStart(weekStart(query.dzien));
  }, [query.dzien]);
  const [personId, setPersonId] = useRemembered('person', null);
  const people = allPeople();
  const person = people.find((other) => other.id === personId) ?? null;
  const goal = person ? person.goal : getState().goal;
  const week = period(start, 7);
  const planned = getState().mealPlan.some((entry) => week.includes(entry.date));

  const editGoal = async () => {
    const answer = await askGoal(goal);
    if (answer) update((s) => (person ? change.savePerson(s, { ...person, goal: answer.goal }) : { ...s, goal: answer.goal }));
  };
  const text = goal && goalText(goal);
  return html`
    <${Screen} title=${`${shortLabel(start)} – ${shortLabel(addDays(start, 6))}`} actions=${html`
      <${IconButton} icon="back" label="Poprzedni tydzień" onClick=${() => setStart(addDays(start, -7))} />
      <${IconButton} icon="next" label="Następny tydzień" onClick=${() => setStart(addDays(start, 7))} />
      <${IconButton} icon="cart" label="Zakupy na wybrane dni" onClick=${() => askRange(start)} />
      <${Menu} items=${[
        { label: 'Dzisiaj', icon: 'plan', run: () => setStart(weekStart(today())) },
        planned && { label: 'Kopiuj tydzień', icon: 'copy', run: () => copyPlan(start, 7) },
        { label: 'Domownicy', icon: 'settings', run: () => go('/domownicy') },
      ]} />`}>
      ${people.length > 0 && html`<div class="chips"><${Chip} selected=${!person} onClick=${() => setPersonId(null)}>Ja<//>
        ${people.map(({ id, name }) => html`<${Chip} key=${id} selected=${person?.id === id} onClick=${() => setPersonId(id)}>${name}<//>`)}</div>`}
      <button type="button" class="button outlined goal-button" onClick=${editGoal}>
        <span>${goal ? `Dzienny cel: ${text.main}` : 'Ustaw dzienny cel kalorii'}${text?.limits && html`<small>${text.limits}</small>`}</span></button>
      ${week.map((date) => html`<${Day} key=${date} date=${date} goal=${goal} people=${people} personId=${person?.id ?? null} />`)}
    <//>`;
}

function Day({ date, goal, people, personId }) {
  const meals = mealsOn(date);
  const total = sumNutrition(meals.map(({ entry, recipe }) => scaleNutrition(perServing(recipe), servingsOf(entry, personId))));
  // Koszt dla wszystkich jedzących, nie tylko dla oglądanej osoby
  const cost = costText(costOf(meals.flatMap(({ entry, recipe }) =>
    recipe.items.map((item) => ({ ...item, grams: (item.grams * totalServings(entry)) / recipe.servings }))), ingredientIndex()));

  const add = async () => {
    const meal = await choose({ title: 'Dodaj posiłek', items: MEAL_TYPES.map((type) => ({ type, label: MEAL_NAMES[type] })) });
    const recipe = meal && (await pickRecipe(meal.type));
    if (recipe) update((s) => change.savePlan(s, [newEntry(date, meal.type, recipe.id, 1, Object.fromEntries(people.map(({ id }) => [id, 1])))]));
  };
  return html`
    <article class=${cx('card day', date === today() && 'today')}>
      <div class="split"><div><h2>${dayLabel(date)}</h2><p class="small">${meals.length ? `Razem: ${nutritionText(total)}` : 'Brak posiłków'}</p></div>
        <div class="icons">
          ${meals.length > 0 && html`<${IconButton} icon="copy" label="Kopiuj dzień" onClick=${() => copyPlan(date, 1)} />`}
          <${IconButton} icon="wand" label="Ułóż dzień pod cel" onClick=${() => go(`/plan/uloz/${date}`)} />
          <${IconButton} icon="add" label="Dodaj posiłek" onClick=${add} /></div></div>
      ${meals.length > 0 && html`
        ${goal && html`<${GoalProgress} total=${total} goal=${goal} />`}
        ${detailsText(total) && html`<p class="small">${detailsText(total)}</p>`}
        ${cost && html`<p class="small">Koszt dnia: ${cost}</p>`}`}
      ${meals.map((meal) => html`<${Meal} key=${meal.entry.id} ...${meal} people=${people} personId=${personId} />`)}
    </article>`;
}

function Meal({ entry, recipe, people, personId }) {
  const others = Object.keys(entry.portions).length > 0;
  const mine = servingsOf(entry, personId);
  const total = totalServings(entry);
  // Posiłek tylko właściciela, oglądany przez niego, ma zwykłe pole wyboru; inne - przyciski z imionami
  const shared = personId != null || others;

  const setEaten = async (person, eaten) => {
    if (!eaten) return update((s) => change.unmarkEaten(s, entry.id, person));
    const before = getState().pantry;
    await update((s) => change.markMealEaten(s, entry, recipe, [person]));
    if (getState().pantry !== before && getState().mealPlan.find((other) => other.id === entry.id)?.used && !entry.used) {
      toast('Składniki odjęte ze spiżarni', { label: 'Cofnij', run: () => update((s) => change.returnToPantry(s, entry.id)) });
    }
  };
  const names = [{ id: null, name: 'Ja' }, ...people].filter(({ id }) => eatersOf(entry).includes(id));
  return html`
    <div class="meal">
      <div class="row">
        ${!shared && html`<input type="checkbox" aria-label="Zjedzone" checked=${entry.eaten} onChange=${(e) => setEaten(null, e.target.checked)} />`}
        <${Link} to=${`/przepis/${recipe.id}`} query=${{ porcje: total }} class=${cx(isEatenBy(entry, personId) && 'muted')}>
          <span><small class="accent">${MEAL_NAMES[entry.mealType]}</small>${recipe.name}${others && html`<small>Razem ${portions(total)}</small>`}</span><//>
        ${isCooked(entry) ? html`<span class="value">${portions(mine)}</span>` : html`
          <${Stepper} value=${mine} min=${total > mine ? 0 : 0.5} onChange=${(value) => update((s) => change.savePlan(s, [withServings(entry, personId, value)]))} />`}
        <${IconButton} icon="close" label="Usuń posiłek" onClick=${() => update((s) => change.deletePlanEntry(s, entry.id))} />
      </div>
      ${shared && html`<div class="chips wrap"><span class="small">Zjedzone:</span>
        ${names.map(({ id, name }) => html`<${Chip} key=${id ?? 'ja'} selected=${isEatenBy(entry, id)} onClick=${() => setEaten(id, !isEatenBy(entry, id))}>${name}<//>`)}</div>`}
    </div>`;
}

// --- Zakupy na wybrane dni i kopiowanie ---

function RangeDialog({ start, close }) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(addDays(start, 6));
  return html`
    <${Dialog} title="Zakupy na wybrane dni" close=${close} confirm=${{ label: 'Dalej', disabled: !from || !to || to < from, run: () => close({ od: from, do: to }) }}>
      <${DateField} label="Od" value=${from} onChange=${setFrom} /><${DateField} label="Do" value=${to} min=${from} onChange=${setTo} />
    <//>`;
}
async function askRange(start) {
  const range = await openDialog((close) => html`<${RangeDialog} start=${start} close=${close} />`);
  if (range) go('/zakupy/nowe', range);
}

function CopyDialog({ from, days, close }) {
  const [targets, setTargets] = useState([]);
  const [replace, setReplace] = useState(true);
  const step = days === 7 ? 7 : 1;
  const options = Array.from({ length: days === 7 ? 4 : 14 }, (_, i) => addDays(from, (i + 1) * step));
  const dates = new Set(getState().mealPlan.map((entry) => entry.date));
  const label = (date) => (days === 7 ? `${shortLabel(date)} – ${shortLabel(addDays(date, 6))}` : dayLabel(date));
  return html`
    <${Dialog} title="Na kiedy skopiować?" close=${close} confirm=${{ label: 'Kopiuj', disabled: !targets.length, run: () => close({ targets, replace }) }}>
      <ul class="list">${options.map((date) => html`<li key=${date}><label class="row check">
        <input type="checkbox" checked=${targets.includes(date)} onChange=${() => setTargets(targets.includes(date) ? targets.filter((other) => other !== date) : [...targets, date])} />
        <span>${label(date)}${period(date, days).some((day) => dates.has(day)) && ' · są posiłki'}</span></label></li>`)}</ul>
      <${Switch} label="Zastąp istniejące posiłki" checked=${replace} onChange=${setReplace}
        hint=${replace ? 'Dotychczasowe posiłki z wybranych terminów zostaną usunięte.' : 'Wyłączone: kopie zostaną dopisane obok.'} />
    <//>`;
}
async function copyPlan(from, days) {
  const answer = await openDialog((close) => html`<${CopyDialog} from=${from} days=${days} close=${close} />`);
  if (!answer) return;
  const { added, removed } = change.planCopy(getState(), from, days, answer.targets, answer.replace);
  await update((s) => change.replacePlan(s, removed, added));
  toast(`Skopiowane posiłki: ${added.length}`, { label: 'Cofnij', run: () => update((s) => change.replacePlan(s, added, removed)) });
}

// --- Domownicy ---

function PersonDialog({ person, close }) {
  const [name, setName] = useState(person?.name ?? '');
  const [input, setInput] = useState(goalInput(person?.goal));
  const goal = readGoal(input);
  const valid = name.trim() && (goal || isGoalBlank(input));
  return html`
    <${Dialog} title=${person ? 'Domownik' : 'Nowy domownik'} close=${close} confirm=${{ label: 'Zapisz', disabled: !valid, run: () => close({ name: name.trim(), goal }) }}>
      <${TextField} label="Imię" value=${name} onChange=${setName} />
      <p class="small">Cel jest opcjonalny. Pozwala dobierać porcje przy układaniu dnia.</p>
      <${GoalFields} input=${input} onChange=${setInput} />
    <//>`;
}
export function HouseholdScreen() {
  const people = allPeople();
  const edit = async (person) => {
    const answer = await openDialog((close) => html`<${PersonDialog} person=${person} close=${close} />`);
    if (answer) update((s) => change.savePerson(s, { id: person?.id ?? crypto.randomUUID(), ...answer }));
  };
  const remove = async (person) => {
    if (await confirmDelete(`Usunąć: ${person.name}?`, 'Znikną porcje tej osoby w planie oraz posiłki zaplanowane tylko dla niej.')) update((s) => change.deletePerson(s, person.id));
  };
  return html`
    <${Screen} title="Domownicy" parent="/plan" actions=${html`<${IconButton} icon="add" label="Nowy domownik" onClick=${() => edit(null)} />`}>
      <p class="small">Dodaj osoby, dla których też gotujesz. W planie ustawisz porcje każdej z nich, a listy zakupów i spiżarnia policzą wszystkich.</p>
      <ul class="list">${people.map((person) => html`<li key=${person.id} class="row">
        <button type="button" class="row" onClick=${() => edit(person)}><span>${person.name}<small>${person.goal ? goalText(person.goal).main : 'Bez celu'}</small></span></button>
        <${IconButton} icon="trash" label=${`Usuń: ${person.name}`} onClick=${() => remove(person)} /></li>`)}</ul>
      ${!people.length && html`<${Button} icon="add" onClick=${() => edit(null)}>Nowy domownik<//>`}
    <//>`;
}

// --- Układanie dnia ---

const NEARBY_DAYS = 2;
/** Od tej części celu kalorii nie proponujemy z własnej inicjatywy kolejnych posiłków. */
const FULL_DAY = 0.9;

/** Dane zebrane raz, na wejściu: późniejsze zmiany na tym ekranie dotyczą tylko propozycji. */
function dayContext(date) {
  const { mealPlan, pantry, substituteGroups: groups, settings } = getState();
  const recipes = allRecipes();
  const nearby = new Set([...period(addDays(date, -NEARBY_DAYS), 2 * NEARBY_DAYS + 1)]);
  const meals = mealsOn(date);
  const planned = meals.filter(({ entry }) => entry.servings > 0);
  // Liczy się stan na dzień posiłku: to, co do tego czasu się przeterminuje, już nie pomoże
  const usable = pantry.filter((batch) => isUsable(batch, date > today() ? date : today()));
  return {
    meals, planned,
    fixed: sumNutrition(planned.map(({ entry, recipe }) => scaleNutrition(perServing(recipe), entry.servings))),
    available: MEAL_TYPES.filter((type) => recipes.some((recipe) => recipe.mealType === type)),
    usable,
    options: {
      ingredients: ingredientIndex(), groups,
      recent: new Set(mealPlan.filter((entry) => nearby.has(entry.date)).map((entry) => entry.recipeId)),
      expiring: new Set(usable.filter((batch) => freshness(batch, today(), settings.soonDays) === 'soon').map((batch) => batch.ingredientId)),
    },
  };
}

export function SuggestScreen({ date, visit }) {
  const context = useMemo(() => dayContext(date), [date]);
  const { goal } = getState();
  const nutritionOf = (meal) => scaleNutrition(perServing(meal.recipe), meal.servings);

  const { suggestSets } = getState().settings;
  const sets = allSets().filter((set) => suggestSets.includes(set.id));
  const pool = inSets(allRecipes(), sets);
  const isMissing = (type) => !pool.some((recipe) => recipe.mealType === type);
  const missing = context.available.filter(isMissing);

  const [state, setState] = useRemembered(`suggest ${visit}`, () => {
    const full = goal && context.fixed.kcal >= goal.kcal * FULL_DAY;
    const taken = new Set(context.planned.map(({ entry }) => entry.mealType));
    return { slots: full ? [] : context.available.filter((type) => !taken.has(type)), kept: [], meals: [], seen: [], usePantry: true, repeating: false, working: true };
  });

  /** Dobiera posiłki, które nie są zatrzymane; seen to zestawy przepisów już pokazane. */
  const find = (current) => {
    const kept = current.meals.filter((meal) => current.kept.includes(meal.mealType));
    const slots = new Set(current.slots.filter((type) => !current.kept.includes(type) && !isMissing(type)));
    const done = { ...current, working: false, repeating: false };
    if (!goal || !slots.size) return { ...done, meals: kept };
    const options = {
      ...context.options, slots, goal, pantry: current.usePantry ? context.usable : null,
      fixed: sumNutrition([context.fixed, ...kept.map(nutritionOf)]),
    };
    const next = suggestDay(pool, { ...options, seen: current.seen });
    // Po przejrzeniu wszystkiego zaczynamy od początku
    const repeating = !next && current.seen.length > 0;
    const found = repeating ? suggestDay(pool, options) : next;
    return { ...done, repeating, seen: repeating ? [] : current.seen, meals: [...kept, ...(found ?? [])].sort(byDayOrder) };
  };
  // Najpierw rysujemy "Układam", potem liczymy. Każda zmiana w trakcie zaczyna liczenie od nowa, już z nowym wyborem.
  const latest = useRef(find);
  latest.current = find;
  useEffect(() => {
    if (!state.working) return undefined;
    let cancelled = false;
    painted().then(() => cancelled || setState(latest.current(state)));
    return () => { cancelled = true; };
  }, [state]);

  const restart = (next) => setState({ ...state, ...next, seen: [], working: true });
  const toggleSlot = (type) => restart({
    slots: state.slots.includes(type) ? state.slots.filter((other) => other !== type) : [...state.slots, type], kept: state.kept.filter((other) => other !== type),
    meals: state.meals.filter((meal) => meal.mealType !== type),
  });
  const chooseSets = (ids) => {
    setSettings({ suggestSets: ids });
    restart({});
  };
  const toggleSet = (id) => {
    const ids = sets.map((set) => set.id);
    chooseSets(ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);
  };
  const rerolled = state.meals.filter((meal) => !state.kept.includes(meal.mealType));
  const total = sumNutrition([context.fixed, ...state.meals.map(nutritionOf)]);

  const others = allPeople().map((person) => {
    const own = context.meals.filter(({ entry }) => servingsOf(entry, person.id) > 0);
    const fixed = sumNutrition(own.map(({ entry, recipe }) => scaleNutrition(perServing(recipe), servingsOf(entry, person.id))));
    // Kto ma już zaplanowany własny obiad, nie dostaje drugiego
    const sharedMeals = state.meals.filter((meal) => !own.some(({ entry }) => entry.mealType === meal.mealType));
    const dishes = sharedMeals.map((meal) => perServing(meal.recipe));
    const servings = fitPortions(dishes, person.goal, fixed);
    return {
      person, servings: new Map(sharedMeals.map((meal, i) => [meal.mealType, servings[i]])),
      total: dishes.reduce((sum, dish, i) => addNutrition(sum, scaleNutrition(dish, servings[i])), fixed ?? ZERO),
    };
  });
  const addToPlan = async () => {
    await update((s) => change.savePlan(s, state.meals.map((meal) => newEntry(date, meal.mealType, meal.recipe.id, meal.servings,
      Object.fromEntries(others.filter((day) => day.servings.has(meal.mealType)).map((day) => [day.person.id, day.servings.get(meal.mealType)]))))));
    go('/plan', { dzien: date }, { replace: true });
  };
  const setGoal = async () => {
    const answer = await askGoal(goal);
    if (!answer) return;
    await update((s) => ({ ...s, goal: answer.goal }));
    restart({});
  };

  const title = dayLabel(date);
  if (!context.available.length) return html`<${Screen} title=${title} parent="/plan"><${Empty}>Nie masz jeszcze przepisów, z których można ułożyć dzień.<//><//>`;
  if (!goal) return html`<${Screen} title=${title} parent="/plan"><${Empty} action=${html`<${Button} kind="filled" onClick=${setGoal}>Ustaw dzienny cel kalorii<//>`}>
    Aby ułożyć dzień, podaj najpierw dzienny cel kalorii. Makroskładniki są opcjonalne, ale poprawiają dobór.<//><//>`;
  return html`
    <${Screen} title=${title} parent="/plan" footer=${html`
      <${Button} disabled=${state.working || !rerolled.length} aria-busy=${String(state.working)} onClick=${() => setState({ ...state, working: true, seen: [...state.seen, new Set(rerolled.map((meal) => meal.recipe.id))] })}>
        ${state.working ? html`<${Spinner} /> Układam…` : 'Inna propozycja'}<//>
      <${Button} kind="filled" disabled=${state.working || !state.meals.length} onClick=${addToPlan}>Dodaj do planu<//>`}>
      <div class="chips wrap">${context.available.map((type) => html`<${Chip} key=${type} selected=${!missing.includes(type) && state.slots.includes(type)} disabled=${missing.includes(type)} onClick=${() => toggleSlot(type)}>${MEAL_NAMES[type]}<//>`)}
        ${context.usable.length > 0 && html`<${Chip} selected=${state.usePantry} onClick=${() => restart({ usePantry: !state.usePantry })}>Z tego, co mam<//>`}</div>
      ${allSets().length > 0 && html`<div class="stack" role="group" aria-label="Przepisy do propozycji"><small>Przepisy do propozycji</small>
        <div class="chips wrap"><${Chip} selected=${!sets.length} onClick=${() => chooseSets([])}>Wszystkie<//>
          ${allSets().map((set) => html`<${Chip} key=${set.id} selected=${sets.includes(set)} onClick=${() => toggleSet(set.id)}>${set.name}<//>`)}</div></div>`}
      ${missing.length > 0 && html`<p class="small">W wybranych zestawach nie ma przepisów na: ${missing.map((type) => MEAL_NAMES[type]).join(', ')}.</p>`}
      <button type="button" class="button outlined goal-button" onClick=${setGoal}><span>Dzienny cel: ${goalText(goal).main}</span></button>
      <div role="status">${state.working && html`<p class="working"><${Spinner} /> Układam propozycję…</p>`}</div>
      ${context.planned.map(({ entry, recipe }) => html`<div class="card" key=${entry.id}><small class="accent">${MEAL_NAMES[entry.mealType]} · już w planie</small><p>${recipe.name}</p></div>`)}
      ${!state.working && !state.slots.length && html`<p>Zaznacz u góry posiłki, które chcesz ułożyć.</p>`}
      ${state.meals.map((meal) => {
        const kept = state.kept.includes(meal.mealType);
        return html`<div class="card" inert=${state.working} key=${meal.mealType}><small class="accent">${MEAL_NAMES[meal.mealType]}</small>
          <${Link} to=${`/przepis/${meal.recipe.id}`}>${meal.recipe.name}<//>
          <p class="small">${nutritionText(nutritionOf(meal))}</p>
          <div class="split"><span>Porcje</span>
            <${Stepper} value=${meal.servings} onChange=${(servings) => setState({ ...state, meals: state.meals.map((other) => (other === meal ? { ...meal, servings } : other)) })} />
            <${IconButton} icon=${kept ? 'lock' : 'unlock'} aria-pressed=${String(kept)} label=${kept ? 'Pozwól zmienić ten posiłek' : 'Zatrzymaj ten posiłek'}
              onClick=${() => setState({ ...state, kept: kept ? state.kept.filter((type) => type !== meal.mealType) : [...state.kept, meal.mealType] })} /></div></div>`;
      })}
      ${(state.meals.length > 0 || context.planned.length > 0) && html`<div class="card"><p>Razem: ${nutritionText(total)}</p><${GoalProgress} total=${total} goal=${goal} /></div>`}
      ${state.meals.length > 0 && others.map((day) => html`<div class="card" key=${day.person.id}><h3>${day.person.name}</h3>
        ${state.meals.map((meal) => html`<p>${MEAL_NAMES[meal.mealType]}: ${day.servings.has(meal.mealType) ? portions(day.servings.get(meal.mealType)) : 'ma już inny posiłek'}</p>`)}
        <p class="small">Razem: ${nutritionText(day.total)}</p>${day.person.goal && html`<p class="small">Cel: ${goalText(day.person.goal).main}</p>`}</div>`)}
      ${state.repeating && html`<p class="small">To już wszystkie propozycje z tych przepisów. Pokazuję je od początku.</p>`}
      ${state.meals.length > 0 && html`<p class="small">Kłódka zatrzymuje posiłek, gdy prosisz o inną propozycję. Dotknij przepisu, aby go obejrzeć.</p>`}
    <//>`;
}
