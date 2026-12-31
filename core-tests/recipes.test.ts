import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveFood } from '../src/core/foodMatch';
import { parseMealText } from '../src/core/foodText';
import { createPantry, InMemoryPantryStorage, PantryItem } from '../src/core/pantry';
import {
  canUseAsIngredient, createRecipes, expandRecipe, expandRecipesIn, findRecipe, InMemoryRecipeStorage, recipeDependencies, recipesUsing, recipeTotals,
  recipeYield, Recipe,
} from '../src/core/recipes';
import { emptyMacros, Product } from '../src/core/types';

const prod = (id: string, name: string, kcal: number, protein: number, fat: number, carbs: number): Product => ({
  id,
  barcode: id,
  name,
  brand: null,
  basis: 'g',
  packageSize: 500,
  macros100g: { ...emptyMacros(), kcal, protein, fat, carbs },
  servingSize: null,
  source: 'manual',
  complete: true,
  learnedAt: '2026-01-01',
});

const pasta = prod('p1', 'Espaguetis', 350, 12, 1.5, 70);
const panceta = prod('p2', 'Panceta', 400, 15, 38, 0);
const huevo = prod('p3', 'Huevos', 150, 12.5, 10.5, 1);

const carbonara: Recipe = {
  id: 'r1',
  name: 'Espaguetis carbonara',
  createdAt: 1,
  yieldGrams: 600,
  ingredients: [
    { name: 'Espaguetis', productId: 'p1', grams: 200 },
    { name: 'Panceta', productId: 'p2', grams: 100 },
    { name: 'Huevos', productId: 'p3', grams: 100 },
  ],
};

test('findRecipe: «espaguetis a la carbonara» es la receta; «espaguetis» a secas no', () => {
  assert.equal(findRecipe('espaguetis a la carbonara', [carbonara])?.id, 'r1');
  assert.equal(findRecipe('espagueti carbonara', [carbonara])?.id, 'r1'); // plural/singular
  assert.equal(findRecipe('espaguetis', [carbonara]), null);
  assert.equal(findRecipe('carbonara con queso', [carbonara]), null);
});

test('150 g de un plato de 600 g = un cuarto de cada ingrediente, en crudo (sin factor de cocción)', () => {
  const lines = expandRecipe(carbonara, { type: 'metric', value: 150, basis: 'g' });
  assert.deepEqual(lines.map((l) => [l.query, l.amount.type === 'metric' ? l.amount.value : -1]), [
    ['Espaguetis', 50],
    ['Panceta', 25],
    ['Huevos', 25],
  ]);
  assert.ok(lines.every((l) => l.rawWeight && l.fromRecipe === 'Espaguetis carbonara'));
  const ctx = { pantry: [], products: [pasta, panceta, huevo] };
  const r = resolveFood(lines[0]!, ctx);
  assert.equal(r.status, 'ready');
  if (r.status === 'ready') {
    assert.equal(r.product.id, 'p1'); // el producto guardado en la receta
    assert.equal(r.macros.carbs, 35); // 50 g secos × 70 / 100, sin dividir por 2,2
  }
});

test('«una carbonara» es la receta entera; sin peso final se usa la suma de ingredientes', () => {
  const lines = expandRecipe(carbonara, { type: 'count', count: 1, packaging: false, word: null });
  assert.deepEqual(lines.map((l) => (l.amount.type === 'metric' ? l.amount.value : -1)), [200, 100, 100]);
  assert.equal(recipeYield({ ...carbonara, yieldGrams: null }), 400);
});

test('expandRecipesIn: sustituye solo lo que es receta y deja lo demás', () => {
  const list = parseMealText('150 g de espaguetis a la carbonara y 100 g de yogur');
  const out = expandRecipesIn(list, [carbonara]);
  assert.equal(out.length, 4);
  assert.equal(out[3]!.query, 'yogur');
  assert.equal(out[0]!.fromRecipe, 'Espaguetis carbonara');
});

test('los ingredientes de una receta se descuentan de la despensa', () => {
  const stock: PantryItem = { id: 'p1', name: 'Espaguetis', quantity: 1, unit: 'unidad', addedAt: 1, product: pasta };
  const line = expandRecipe(carbonara, { type: 'metric', value: 150, basis: 'g' })[0]!;
  const r = resolveFood(line, { pantry: [stock], products: [pasta] });
  assert.equal(r.status, 'ready');
  if (r.status === 'ready') assert.equal(r.deduction?.delta, 0.1); // 50 g de un paquete de 500 g
  void createPantry; void InMemoryPantryStorage;
});

test('recipeTotals suma toda la receta y cuenta lo que no se puede calcular', () => {
  const ctx = { pantry: [], products: [pasta, panceta] };
  const conRara: Recipe = { ...carbonara, ingredients: [...carbonara.ingredients, { name: 'Gochujang', productId: null, grams: 10 }] };
  const { totals, unresolved } = recipeTotals(conRara, ctx);
  assert.equal(unresolved, 1); // el gochujang no está en ningún sitio
  assert.ok(totals.carbs >= 140 && totals.carbs < 142); // 200 g × 0,7 + los huevos (valor medio, casi sin hidratos)
});

test('createRecipes: añadir, editar, borrar y recargar', async () => {
  const storage = new InMemoryRecipeStorage();
  const recipes = createRecipes(storage, () => 1000);
  const r = recipes.add({ name: '  Tortilla  ', yieldGrams: 0, ingredients: [{ name: 'Huevos', productId: 'p3', grams: 120 }, { name: 'Nada', productId: null, grams: 0 }] });
  assert.equal(r.name, 'Tortilla');
  assert.equal(r.yieldGrams, null); // 0 = sin peso final
  assert.equal(r.ingredients.length, 1); // el ingrediente de 0 g se descarta
  recipes.update(r.id, { name: 'Tortilla de huevo', yieldGrams: 100, ingredients: r.ingredients });
  await recipes.flush();
  assert.equal(storage.recipes[0]!.name, 'Tortilla de huevo');
  const again = createRecipes(storage);
  await again.load();
  assert.equal(again.getRecipes().length, 1);
  again.remove(r.id);
  await again.flush();
  assert.equal(storage.recipes.length, 0);
});

// ---------- recetas dentro de recetas ----------

const tomate = prod('t1', 'Tomate triturado', 30, 1.5, 0.2, 5);
const aceite = prod('a1', 'Aceite de oliva', 900, 0, 100, 0);
const carne = prod('c1', 'Carne picada', 200, 20, 13, 0);
const placas = prod('l1', 'Placas de lasaña', 350, 12, 1.5, 70);

/** salsa (400 g hechos) ← boloñesa (800 g) ← lasaña (1200 g): tres niveles. */
const salsa: Recipe = {
  id: 'salsa', name: 'Salsa de tomate casera', createdAt: 1, yieldGrams: 400,
  ingredients: [{ name: 'Tomate triturado', productId: 't1', grams: 500 }, { name: 'Aceite de oliva', productId: 'a1', grams: 20 }],
};
const bolonesa: Recipe = {
  id: 'bol', name: 'Boloñesa', createdAt: 2, yieldGrams: 800,
  ingredients: [{ name: 'Carne picada', productId: 'c1', grams: 500 }, { name: 'Salsa de tomate casera', productId: null, grams: 400, recipeId: 'salsa' }],
};
const lasana: Recipe = {
  id: 'las', name: 'Lasaña', createdAt: 3, yieldGrams: 1200,
  ingredients: [
    { name: 'Placas de lasaña', productId: 'l1', grams: 250 },
    { name: 'Boloñesa', productId: null, grams: 400, recipeId: 'bol' },
    { name: 'Aceite de oliva', productId: 'a1', grams: 10 },
  ],
};
const all = [salsa, bolonesa, lasana];
const val = (lines: ReturnType<typeof expandRecipe>) => Object.fromEntries(lines.map((l) => [l.query, l.amount.type === 'metric' ? l.amount.value : -1]));

test('una receta dentro de otra se reparte en proporción a los gramos que lleva', () => {
  // 400 g de boloñesa (de 800) = la mitad: 250 g de carne + 200 g de salsa (de 400) = 250 g tomate + 10 g aceite
  assert.deepEqual(val(expandRecipe(bolonesa, { type: 'metric', value: 400, basis: 'g' }, all)), {
    'Carne picada': 250, 'Tomate triturado': 250, 'Aceite de oliva': 10,
  });
});

test('tres niveles (lasaña → boloñesa → salsa) y el mismo producto por dos caminos se junta', () => {
  const lines = expandRecipe(lasana, { type: 'metric', value: 1200, basis: 'g' }, all);
  // aceite: 10 g directos + 10 g que vienen de la salsa de la boloñesa
  assert.deepEqual(val(lines), { 'Placas de lasaña': 250, 'Carne picada': 250, 'Tomate triturado': 250, 'Aceite de oliva': 20 });
  assert.ok(lines.every((l) => l.rawWeight));
  assert.equal(lines.find((l) => l.query === 'Tomate triturado')!.fromRecipe, 'Lasaña › Salsa de tomate casera');
  // solo salen productos: ninguna receta intermedia aparece como línea (una receta no es stock)
  assert.ok(lines.every((l) => l.productId));
});

test('decir «300 g de lasaña» reparte también lo anidado, y los macros cuadran', () => {
  const lines = expandRecipesIn(parseMealText('300 g de lasaña'), all);
  assert.deepEqual(val(lines), { 'Placas de lasaña': 62.5, 'Carne picada': 62.5, 'Tomate triturado': 62.5, 'Aceite de oliva': 5 });
  const ctx = { pantry: [], products: [tomate, aceite, carne, placas] };
  const { totals, unresolved } = recipeTotals(lasana, ctx, all);
  assert.equal(unresolved, 0);
  assert.equal(totals.kcal, Math.round(250 * 3.5 + 250 * 2 + 250 * 0.3 + 20 * 9));
});

test('cambiar la receta base cambia todas las que la usan', () => {
  const ajo = { name: 'Ajo', productId: null, grams: 40 };
  const salsa2 = { ...salsa, ingredients: [...salsa.ingredients, ajo] };
  const lines = expandRecipe(lasana, { type: 'metric', value: 1200, basis: 'g' }, [salsa2, bolonesa, lasana]);
  assert.equal(val(lines).Ajo, 20); // la lasaña lleva media boloñesa, y esa boloñesa lleva la salsa entera: la mitad de 40 g
});

test('no se puede crear un bucle: ni usarse a sí misma ni a una que ya la lleva', () => {
  assert.deepEqual([...recipeDependencies(lasana, all)].sort(), ['bol', 'salsa']);
  assert.equal(canUseAsIngredient('salsa', lasana, all), false); // la lasaña ya lleva salsa
  assert.equal(canUseAsIngredient('salsa', salsa, all), false);
  assert.equal(canUseAsIngredient('las', salsa, all), true);
  assert.equal(canUseAsIngredient(null, lasana, all), true);
  assert.deepEqual(recipesUsing('salsa', all).map((r) => r.id), ['bol']);
  // y aunque llegara un bucle guardado de antes, repartir no se cuelga
  const a: Recipe = { id: 'a', name: 'A', createdAt: 1, yieldGrams: null, ingredients: [{ name: 'B', productId: null, grams: 100, recipeId: 'b' }, { name: 'Tomate triturado', productId: 't1', grams: 100 }] };
  const b: Recipe = { id: 'b', name: 'B', createdAt: 2, yieldGrams: null, ingredients: [{ name: 'A', productId: null, grams: 100, recipeId: 'a' }] };
  assert.ok(expandRecipe(a, { type: 'metric', value: 200, basis: 'g' }, [a, b]).length > 0);
});

test('el almacén rechaza bucles al guardar y, al borrar una receta base, las que la usan se quedan con sus ingredientes', async () => {
  const store = createRecipes(new InMemoryRecipeStorage(), () => 1);
  await store.load();
  const s1 = store.add({ name: salsa.name, ingredients: salsa.ingredients, yieldGrams: 400 });
  const b1 = store.add({ name: 'Boloñesa', yieldGrams: 800, ingredients: [{ name: 'Carne picada', productId: 'c1', grams: 500 }, { name: s1.name, productId: null, grams: 200, recipeId: s1.id }] });
  // intentar meter la boloñesa dentro de la salsa: ese ingrediente se descarta
  const upd = store.update(s1.id, { name: s1.name, yieldGrams: 400, ingredients: [...s1.ingredients, { name: 'Boloñesa', productId: null, grams: 50, recipeId: b1.id }] })!;
  assert.equal(upd.ingredients.some((i) => i.recipeId), false);
  // una receta que apunta a otra que no existe tampoco se guarda con ese ingrediente
  const x = store.add({ name: 'X', yieldGrams: null, ingredients: [{ name: 'Fantasma', productId: null, grams: 50, recipeId: 'nope' }, { name: 'Ajo', productId: null, grams: 5 }] });
  assert.equal(x.ingredients.length, 1);

  store.remove(s1.id);
  const after = store.getRecipes().find((r) => r.id === b1.id)!;
  assert.equal(after.ingredients.some((i) => i.recipeId), false);
  // 200 g de una salsa de 400 g = la mitad de sus ingredientes
  assert.deepEqual(after.ingredients.map((i) => [i.name, i.grams]), [['Carne picada', 500], ['Tomate triturado', 250], ['Aceite de oliva', 10]]);
  assert.equal(after.yieldGrams, 800);
});
