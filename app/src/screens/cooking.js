import { useState } from '../../vendor/preact-htm.js';
import * as change from '../domain/changes.js';
import { today } from '../domain/dates.js';
import { eatersOf, gramsFor, isCooked } from '../domain/model.js';
import { findTimers } from '../domain/text.js';
import { getState, recipeIndex, update } from '../store.js';
import { Button, Dialog, Progress, Screen, Switch, html, openDialog } from '../ui/kit.js';
import { ingredientName } from '../ui/menu.js';
import { useWakeLock } from '../ui/platform.js';
import { leave } from '../ui/router.js';
import { startTimer } from '../ui/timers.js';
import { Missing, amountOf } from './recipes.js';

function FinishDialog({ planned, close }) {
  const [markEaten, setMarkEaten] = useState(true);
  return html`
    <${Dialog} title="Smacznego!" close=${close} confirm=${{ label: 'Odejmij', run: () => close({ markEaten: planned && markEaten }) }}>
      <p>Odjąć zużyte składniki ze spiżarni?</p>
      ${planned && html`<${Switch} label="Oznacz dzisiejszy posiłek w planie jako zjedzony" checked=${markEaten} onChange=${setMarkEaten} />`}
      <${Button} kind="text" onClick=${() => close({ skip: true })}>Nie odejmuj<//>
    <//>`;
}

/** Strona 0 to składniki do odhaczenia, kolejne to pojedyncze kroki. Ekran nie wygasa. */
export function CookingScreen({ id, query }) {
  const recipe = recipeIndex().get(id);
  const [page, setPage] = useState(0);
  const [prepared, setPrepared] = useState(new Set());
  useWakeLock();
  if (!recipe) return html`<${Missing} parent="/przepisy" />`;
  const servings = Number(query.porcje) || recipe.servings;
  const parent = `/przepis/${id}`;
  const last = page === recipe.steps.length;
  const show = (next) => {
    setPage(next);
    scrollTo(0, 0);
  };

  const finish = async () => {
    const { pantry, mealPlan } = getState();
    const stock = new Set(pantry.map((batch) => batch.ingredientId));
    if (!recipe.items.some((item) => stock.has(item.ingredientId))) return leave(parent);
    const meal = mealPlan.find((entry) => entry.date === today() && entry.recipeId === id && !isCooked(entry));
    const answer = await openDialog((close) => html`<${FinishDialog} planned=${!!meal} close=${close} />`);
    if (!answer) return;
    const grams = gramsFor(recipe, servings);
    // Razem z oznaczeniem posiłku, aby plan nie odjął tych samych składników drugi raz
    if (!answer.skip) await update((s) => (answer.markEaten ? change.markEaten(s, meal.id, eatersOf(meal), grams) : change.consumeAll(s, grams)));
    leave(parent);
  };
  const toggle = (index) => {
    const next = new Set(prepared);
    if (!next.delete(index)) next.add(index);
    setPrepared(next);
  };

  return html`
    <${Screen} title=${recipe.name} parent=${parent} footer=${html`
      <${Button} disabled=${page === 0} onClick=${() => show(page - 1)}>Wstecz<//>
      <${Button} kind="filled" onClick=${() => (last ? finish() : show(page + 1))}>${last ? 'Gotowe' : 'Dalej'}<//>`}>
      ${recipe.steps.length > 0 && html`<${Progress} label="Postęp gotowania" value=${page / recipe.steps.length} />`}
      ${page === 0 ? html`
        <h2>Przygotuj składniki</h2>
        <ul class="list">${recipe.items.map((item, index) => html`<li key=${index}><label class="row check big">
          <input type="checkbox" checked=${prepared.has(index)} onChange=${() => toggle(index)} />
          <span>${ingredientName(item.ingredientId)}<small>${amountOf(item, servings / recipe.servings)}</small></span></label></li>`)}</ul>` : html`
        <h2>Krok ${page} z ${recipe.steps.length}</h2>
        <p class="cooking-step">${recipe.steps[page - 1]}</p>
        ${findTimers(recipe.steps[page - 1]).map(({ label, seconds }) => html`
          <${Button} key=${label} icon="timer" onClick=${() => startTimer(label, seconds)}>Minutnik: ${label}<//>`)}
        ${findTimers(recipe.steps[page - 1]).length > 0 && html`<p class="small">Minutnik zadzwoni tylko przy otwartej aplikacji. Ekran nie zgaśnie, dopóki gotujesz.</p>`}`}
    <//>`;
}
