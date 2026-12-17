import { useState } from '../../vendor/preact-htm.js';
import { decodeBundle, encodeBundle, selectParts } from '../domain/bundle.js';
import { applyImport } from '../domain/changes.js';
import { dateLabel, today } from '../domain/dates.js';
import { planImport } from '../domain/importer.js';
import { getState, photosOf, savePhoto, setSettings, update } from '../store.js';
import { Button, Dialog, Screen, Section, Switch, html, openDialog, toast } from '../ui/kit.js';
import { InstallHint, deliverFile, pickFile } from '../ui/platform.js';

const PARTS = [
  ['ingredients', 'Składniki i zamienniki'], ['recipes', 'Przepisy i zestawy'], ['shoppingLists', 'Listy zakupów'],
  ['mealPlan', 'Plan posiłków'], ['pantry', 'Spiżarnia'], ['goal', 'Dzienny cel i domownicy'],
];
const STATS = [
  ['ingredients', 'Składniki'], ['substituteGroups', 'Grupy zamienników'], ['recipes', 'Przepisy'], ['shoppingLists', 'Listy zakupów'],
  ['mealPlan', 'Plan posiłków'], ['pantry', 'Spiżarnia'], ['goal', 'Dzienny cel'], ['people', 'Domownicy'], ['priceHistory', 'Historia cen'],
  ['recipeSets', 'Zestawy przepisów'],
];
const ERRORS = {
  'not-a-bundle': 'To nie jest plik z danymi Moje Menu.',
  'newer-version': 'Plik pochodzi z nowszej wersji aplikacji. Zaktualizuj aplikację.',
  corrupted: 'Plik jest uszkodzony i nie został zaimportowany.',
};

function ImportDialog({ stats, close }) {
  const [strategy, setStrategy] = useState('mine');
  const rows = STATS.map(([key, label]) => ({ label, ...stats[key] })).filter(({ added, conflicting, unchanged }) => added + conflicting + unchanged);
  const conflicts = rows.some((row) => row.conflicting);
  const nothingNew = !conflicts && rows.every((row) => !row.added);
  return html`
    <${Dialog} title="Zawartość pliku" close=${close} confirm=${{ label: 'Importuj', run: () => close(strategy) }}>
      <ul class="stats">${rows.map((row) => html`<li>${row.label}: nowe ${row.added}, różniące się ${row.conflicting}, bez zmian ${row.unchanged}</li>`)}</ul>
      ${nothingNew && html`<p>Wszystko z tego pliku już masz.</p>`}
      ${conflicts && html`<fieldset><legend>Niektóre pozycje masz już w innej wersji. Co z nimi zrobić?</legend>
        ${[['mine', 'Zostaw moje'], ['theirs', 'Zastąp wersją z pliku'], ['both', 'Zachowaj obie (składniki i zamienniki zostają moje)']].map(([value, label]) => html`
          <label class="row check"><input type="radio" name="strategy" checked=${strategy === value} onChange=${() => setStrategy(value)} /><span>${label}</span></label>`)}</fieldset>`}
    <//>`;
}

async function importFile(setWorking) {
  // Bez filtra po typie: iPhone wyszarza pliki JSON zapisane przez niektóre aplikacje
  const file = await pickFile('');
  if (!file) return;
  setWorking(true);
  try {
    const { data, photos } = await decodeBundle(await file.text());
    const strategy = await openDialog((close) => html`<${ImportDialog} stats=${planImport(data, getState(), 'mine').stats} close=${close} />`);
    if (!strategy) return;
    const { toSave } = planImport(data, getState(), strategy);
    const needed = new Set(toSave.recipes.map((recipe) => recipe.photo));
    for (const [name, bytes] of photos) if (needed.has(name)) await savePhoto(bytes);
    await update((s) => applyImport(s, toSave));
    toast('Import zakończony');
  } catch (error) {
    console.error(error);
    toast(ERRORS[error.reason] ?? 'Nie udało się odczytać pliku.');
  } finally {
    setWorking(false);
  }
}

export function TransferScreen() {
  const [parts, setParts] = useState(new Set(PARTS.map(([key]) => key)));
  const [working, setWorking] = useState(false);
  const { lastBackup } = getState().settings;
  const toggle = (key) => {
    const next = new Set(parts);
    if (!next.delete(key)) next.add(key);
    setParts(next);
  };
  const exportData = async () => {
    setWorking(true);
    try {
      const data = selectParts(getState(), parts);
      const delivered = await deliverFile(`moje-menu-${today()}.json`, encodeBundle(data, await photosOf(data.recipes)));
      if (delivered && parts.size === PARTS.length) setSettings({ lastBackup: Date.now() });
    } catch (error) {
      console.error(error);
      toast('Nie udało się zapisać pliku');
    } finally {
      setWorking(false);
    }
  };
  return html`
    <${Screen} title="Import i eksport" parent="/przepisy">
      <p>Dane są tylko w tym telefonie. Przenosisz je plikiem, także między iPhone’em a Androidem. Pełny eksport to zarazem kopia zapasowa.</p>
      <${Section} title="Import"><${Button} kind="filled" disabled=${working} onClick=${() => importFile(setWorking)}>Wybierz plik<//><//>
      <${Section} title="Eksport">
        ${PARTS.map(([key, label]) => html`<${Switch} key=${key} label=${label} checked=${parts.has(key)} onChange=${() => toggle(key)} />`)}
        <${Button} kind="filled" disabled=${working || !parts.size} onClick=${exportData}>Zapisz lub wyślij plik<//>
        <p class="small">Ostatnia pełna kopia: ${lastBackup ? dateLabel(today(new Date(lastBackup))) : 'jeszcze żadnej'}. Usunięcie ikony aplikacji kasuje dane, więc zapisuj kopię regularnie, np. w aplikacji Pliki.</p>
      <//>
      <${InstallHint} />
    <//>`;
}
