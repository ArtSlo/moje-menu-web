import { html, render, useEffect, useState } from '../vendor/preact-htm.js';
import { openStore, subscribe } from './store.js';
import { Icon, Link, Overlays, toast } from './ui/kit.js';
import { enableOffline } from './ui/platform.js';
import { useRoute } from './ui/router.js';
import { TimerBar } from './ui/timers.js';
import { CookingScreen } from './screens/cooking.js';
import { GroupScreen, GroupsScreen, IngredientScreen, IngredientsScreen, PricesScreen } from './screens/ingredients.js';
import { MatchScreen, PantryScreen } from './screens/pantry.js';
import { HouseholdScreen, PlannerScreen, SuggestScreen } from './screens/planner.js';
import { RecipeEditScreen, RecipeScreen, RecipesScreen } from './screens/recipes.js';
import { SetScreen, SetsScreen } from './screens/sets.js';
import { ListScreen, NewListScreen, ShoppingScreen } from './screens/shopping.js';
import { TransferScreen } from './screens/transfer.js';

/** [adres, ekran, zakładka]; kolejność ma znaczenie, bo "nowy" pasuje też do :id. */
const ROUTES = [
  ['/przepisy', RecipesScreen, 'recipes'],
  ['/przepis/nowy', RecipeEditScreen, 'recipes'],
  ['/przepis/:id', RecipeScreen, 'recipes'],
  ['/przepis/:id/edycja', RecipeEditScreen, 'recipes'],
  ['/zestawy', SetsScreen, 'recipes'],
  ['/zestaw/nowy', SetScreen, 'recipes'],
  ['/zestaw/:id', SetScreen, 'recipes'],
  ['/gotuj/:id', CookingScreen, 'recipes'],
  ['/dane', TransferScreen, 'recipes'],
  ['/plan', PlannerScreen, 'plan'],
  ['/plan/uloz/:date', SuggestScreen, 'plan'],
  ['/domownicy', HouseholdScreen, 'plan'],
  ['/zakupy', ShoppingScreen, 'cart'],
  ['/zakupy/nowe', NewListScreen, 'cart'],
  ['/lista/:id', ListScreen, 'cart'],
  ['/spizarnia', PantryScreen, 'pantry'],
  ['/spizarnia/co-ugotuje', MatchScreen, 'pantry'],
  ['/skladniki', IngredientsScreen, 'ingredients'],
  ['/skladnik/nowy', IngredientScreen, 'ingredients'],
  ['/skladnik/:id', IngredientScreen, 'ingredients'],
  ['/ceny', PricesScreen, 'ingredients'],
  ['/zamienniki', GroupsScreen, 'ingredients'],
  ['/zamiennik/nowy', GroupScreen, 'ingredients'],
  ['/zamiennik/:id', GroupScreen, 'ingredients'],
].map(([pattern, screen, tab]) => ({ pattern: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), screen, tab }));

const TABS = [['recipes', '/przepisy', 'Przepisy'], ['plan', '/plan', 'Plan'], ['cart', '/zakupy', 'Zakupy'], ['pantry', '/spizarnia', 'Spiżarnia'], ['ingredients', '/skladniki', 'Składniki']];

function findScreen(path) {
  for (const { pattern, screen, tab } of ROUTES) {
    const match = path.match(pattern);
    if (match) return { screen, tab, params: match.groups ?? {} };
  }
  return { screen: RecipesScreen, tab: 'recipes', params: {} };
}

function App() {
  const route = useRoute();
  const [, setVersion] = useState(0);
  useEffect(() => subscribe(() => setVersion((version) => version + 1)), []);
  const { screen: Current, tab, params } = findScreen(route.path);
  return html`
    <div class="app">
      <${Current} key=${route.id} ...${params} query=${route.query} visit=${route.id} />
      <${TimerBar} />
      <nav class="tabs" aria-label="Główne">${TABS.map(([name, to, label]) => html`
        <${Link} key=${name} to=${to} aria-current=${name === tab ? 'page' : undefined}><${Icon} name=${name} /><span>${label}</span><//>`)}</nav>
    </div>
    <${Overlays} />`;
}

const root = document.getElementById('root');
try {
  await openStore({
    onSaveError: (error) => {
      console.error(error);
      toast('Nie udało się zapisać zmian w pamięci telefonu.');
    },
  });
  root.textContent = '';
  render(html`<${App} />`, root);
  enableOffline();
} catch (error) {
  console.error(error);
  root.textContent = 'Nie udało się uruchomić aplikacji. Zamknij ją i otwórz ponownie. Aplikacja nie działa w trybie prywatnym.';
}
