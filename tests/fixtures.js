// Małe, zmyślone dane testowe.
import { EMPTY } from '../app/src/domain/bundle.js';

export const ingredient = (id, over = {}) => ({
  id, name: id, category: 'GRAINS', kcal: 100, protein: 10, carbs: 10, fat: 2, fiber: 1, sugar: 1, salt: 0.1,
  units: [], skipShopping: false, barcodes: [], price: null, ...over,
});
export const item = (ingredientId, grams, over = {}) => ({ ingredientId, grams, unit: null, section: null, ...over });
export const recipe = (id, items, over = {}) => ({
  id, name: id, mealType: 'LUNCH', servings: 1, items, steps: [], notes: '', favorite: false, tags: [], photo: null, ...over,
});
export const entry = (id, over = {}) => ({
  id, date: '2026-12-17', mealType: 'LUNCH', recipeId: 'zupa', servings: 1, eaten: false, portions: {}, eatenBy: [], ...over,
});
export const batch = (ingredientId, grams, expiresOn = null) => ({ ingredientId, grams, expiresOn });
export const state = (over = {}) => ({ ...EMPTY, ...over });
