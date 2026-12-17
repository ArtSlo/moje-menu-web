import { useState } from '../../vendor/preact-htm.js';
import * as change from '../domain/changes.js';
import { dateLabel, daysBetween, today } from '../domain/dates.js';
import { CATEGORIES, freshness, isUsable, shoppingUnit, unitOf, withExpiry } from '../domain/model.js';
import { rankByPantry } from '../domain/meals.js';
import { addMissing } from '../domain/shopping.js';
import { matchesQuery, recipeAmount, weight } from '../domain/text.js';
import { allIngredients, allLists, allRecipes, getState, ingredientIndex, setSettings, update } from '../store.js';
import {
  Button, Chip, Empty, IconButton, Link, Screen, SearchField, Section, Stepper, choose, html, toast, useRemembered,
} from '../ui/kit.js';
import { CATEGORY_NAMES, askAmount, askDate, ingredientName, pickIngredient } from '../ui/menu.js';
import { scanBarcode } from '../ui/codes.js';
import { go } from '../ui/router.js';

const addBatch = (ingredient, batch) => update((s) => change.addToPantry(s, [{ ingredientId: ingredient.id, ...batch }]));

async function addManually() {
  const ingredient = await pickIngredient({ title: 'Dodaj do spiżarni' });
  const batch = ingredient && (await askAmount({ title: 'Ile dodajesz?', ingredient }));
  if (batch) addBatch(ingredient, batch);
}

async function scan() {
  const code = await scanBarcode();
  if (!code) return;
  const known = change.findByBarcode(getState(), code);
  if (!known) {
    const ingredient = await pickIngredient({ title: 'Nowy kod – co to za produkt?' });
    const size = ingredient && unitOf(ingredient, 'opakowanie');
    const batch = ingredient && (await askAmount({ title: 'Ile zawiera jedno opakowanie?', ingredient, batch: size && { grams: size.grams } }));
    if (!batch) return;
    await update((s) => change.addBarcode(s, ingredient.id, { code, packageGrams: batch.grams }));
    return addBatch(ingredient, batch);
  }
  const grams = known.barcodes.find((barcode) => barcode.code === code).packageGrams;
  await addBatch(known, { grams, expiresOn: null });
  toast(`Dodano: ${known.name}, ${weight(grams)}`, {
    label: 'Ustaw termin',
    run: async () => {
      const date = await askDate('Ustaw termin', 'Termin ważności');
      if (date) update((s) => change.editPantry(s, [known.id], (_, batches) => withExpiry(batches, grams, date)));
    },
  });
}

const DAYS = [1, 2, 3, 5, 7, 14];
async function askSoonDays() {
  const { soonDays } = getState().settings;
  const chosen = await choose({
    title: 'Ile dni przed terminem wyróżniać?',
    items: DAYS.map((days) => ({ days, label: days === 1 ? '1 dzień' : `${days} dni`, icon: days === soonDays ? 'check' : undefined })),
  });
  if (chosen) setSettings({ soonDays: chosen.days });
}

function expiryText(expiresOn) {
  const days = daysBetween(today(), expiresOn);
  if (days < 0) return `termin minął ${dateLabel(expiresOn)}`;
  if (days === 0) return 'ostatni dzień terminu';
  if (days === 1) return 'ważne do jutra';
  return days <= 14 ? `ważne jeszcze ${days} dni` : `ważne do ${dateLabel(expiresOn)}`;
}

function Batch({ batch }) {
  const ingredient = ingredientIndex().get(batch.ingredientId);
  const replace = (next) => update((s) => change.editPantry(s, [ingredient.id], (_, batches) => [...batches.filter((other) => other.expiresOn !== batch.expiresOn), ...next]));
  const edit = async () => {
    const next = await askAmount({ title: 'Ile masz w domu?', ingredient, batch, allowZero: true });
    if (next) replace([next]);
  };
  return html`<li class="row"><button type="button" class="row" onClick=${edit}>
    <span>${ingredient.name}${batch.expiresOn && html`<small class=${batch.expiresOn < today() ? 'error' : ''}>${expiryText(batch.expiresOn)}</small>`}</span>
    <span class="value">${recipeAmount(batch.grams, shoppingUnit(ingredient))}</span></button>
    <${IconButton} icon="close" label=${`Usuń: ${ingredient.name}`} onClick=${() => replace([])} /></li>`;
}

export function PantryScreen() {
  const [query, setQuery] = useRemembered('pantry', '');
  const { pantry, settings } = getState();
  const order = new Map(allIngredients().map((ingredient, index) => [ingredient.id, index]));
  const visible = pantry.filter((batch) => matchesQuery(ingredientName(batch.ingredientId), query))
    .sort((a, b) => order.get(a.ingredientId) - order.get(b.ingredientId));
  const state = (batch) => freshness(batch, today(), settings.soonDays);
  const dated = (name) => visible.filter((batch) => state(batch) === name).sort((a, b) => (a.expiresOn < b.expiresOn ? -1 : 1));
  const groups = [
    { title: 'Po terminie', danger: true, batches: dated('expired') },
    { title: 'Zużyj wkrótce', batches: dated('soon') },
    ...CATEGORIES.map((category) => ({
      title: CATEGORY_NAMES[category],
      batches: visible.filter((batch) => state(batch) === 'fresh' && ingredientIndex().get(batch.ingredientId).category === category),
    })),
  ].filter((group) => group.batches.length);
  return html`
    <${Screen} title="Spiżarnia" actions=${html`
      ${pantry.length > 0 && html`<${IconButton} icon="settings" label="Terminy ważności" onClick=${askSoonDays} />`}
      <${IconButton} icon="scan" label="Skanuj kod" onClick=${scan} /><${IconButton} icon="add" label="Dodaj do spiżarni" onClick=${addManually} />`}>
      ${!pantry.length ? html`<${Empty} action=${html`<${Button} kind="filled" onClick=${scan}>Skanuj kod<//>`}>
          Spiżarnia jest pusta. Dodaj produkty przyciskiem +, zeskanuj kod z opakowania albo przenieś kupione rzeczy z listy zakupów.<//>` : html`
        <${Button} kind="filled" onClick=${() => go('/spizarnia/co-ugotuje')}>Co ugotuję z tego, co mam?<//>
        <${SearchField} value=${query} onChange=${setQuery} />
        ${groups.map((group) => html`<${Section} key=${group.title} title=${group.title} danger=${group.danger}>
          <ul class="list">${group.batches.map((batch) => html`<${Batch} key=${`${batch.ingredientId} ${batch.expiresOn}`} batch=${batch} />`)}</ul><//>`)}
        ${!groups.length && html`<p>Nic nie znaleziono.</p>`}`}
    <//>`;
}

/** Najnowsze listy wystarczą: do starych, zamkniętych zakupów nikt już nie dopisuje. */
const RECENT_LISTS = 5;

async function buyMissing(match) {
  const chosen = await choose({
    title: 'Do której listy dopisać?',
    items: [{ label: 'Nowa lista zakupów', icon: 'add' }, ...allLists().slice(0, RECENT_LISTS).map((list) => ({ list, label: list.name }))],
  });
  if (!chosen) return;
  const target = chosen.list ?? { id: crypto.randomUUID(), name: `Zakupy: ${match.recipe.name}`, createdAt: Date.now(), items: [] };
  await update((s) => change.saveList(s, addMissing(target, match.missing, ingredientIndex())));
  toast(`Dopisano do listy „${target.name}”`, { label: 'Otwórz', run: () => go(`/lista/${target.id}`) });
}

export function MatchScreen() {
  const [options, setOptions] = useRemembered('match', { servings: 1, ignoreSpices: true, expiringFirst: false });
  const [limit, setLimit] = useState(30);
  const set = (next) => setOptions({ ...options, ...next });
  const { pantry, substituteGroups: groups, settings } = getState();
  const usable = pantry.filter((batch) => isUsable(batch, today()));
  const expiring = new Set(usable.filter((batch) => freshness(batch, today(), settings.soonDays) === 'soon').map((batch) => batch.ingredientId));
  const matches = rankByPantry(allRecipes(), { pantry: usable, groups, ingredients: ingredientIndex(), expiring, ...options });
  const names = (ids) => ids.map(ingredientName).join(', ');
  return html`
    <${Screen} title="Co ugotuję?" parent="/spizarnia">
      <div class="split"><span>Porcje</span><${Stepper} value=${options.servings} onChange=${(servings) => set({ servings })} /></div>
      <div class="chips wrap"><${Chip} selected=${options.ignoreSpices} onClick=${() => set({ ignoreSpices: !options.ignoreSpices })}>Pomijaj przyprawy<//>
        ${expiring.size > 0 && html`<${Chip} selected=${options.expiringFirst} onClick=${() => set({ expiringFirst: !options.expiringFirst })}>Najpierw kończące się<//>`}</div>
      ${!matches.length && html`<p>Żaden przepis nie pasuje do zawartości spiżarni.</p>`}
      ${matches.slice(0, limit).map((match) => html`<div class="card" key=${match.recipe.id}>
        <${Link} to=${`/przepis/${match.recipe.id}`} query=${{ porcje: options.servings }}>${match.recipe.name}<//>
        <p class="accent">${match.missing.length ? `Masz ${match.available} z ${match.required}` : 'Masz wszystko'}</p>
        ${match.expiring.length > 0 && html`<p class="small">Zużyje kończące się: ${names(match.expiring)}</p>`}
        ${match.swaps.length > 0 && html`<p class="small">Zamiennik: ${match.swaps.map((swap) => `${ingredientName(swap.ingredientId)} → ${ingredientName(swap.item.ingredientId)}`).join(', ')}</p>`}
        ${match.missing.length > 0 && html`<p class="small">Brakuje: ${match.missing.map(({ ingredientId, grams }) => `${ingredientName(ingredientId)} (${weight(grams)})`).join(', ')}</p>
          <${Button} icon="cart" onClick=${() => buyMissing(match)}>Kup brakujące<//>`}</div>`)}
      ${matches.length > limit && html`<${Button} onClick=${() => setLimit(limit + 30)}>Pokaż więcej<//>`}
    <//>`;
}
