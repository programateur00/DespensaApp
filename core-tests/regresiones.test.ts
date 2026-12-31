// Fallos encontrados en la revisión del 30/11/2026: cada test fallaba antes del arreglo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFood, searchCandidates, wordsMatch } from '../src/core/foodMatch';
import { parseAmountInput, parseMealText } from '../src/core/foodText';
import { createPantry, PantryItem } from '../src/core/pantry';
import { createFoodLog, FoodLogDraft, FoodLogEntry } from '../src/core/foodLog';
import { createRecipes, Recipe } from '../src/core/recipes';
import { createDismissedSet } from '../src/core/dismissed';

test('las palabras cortas solo admiten plural: «sal» no es «salsa» ni «col» es «cola»', () => {
  for (const [a, b] of [['sal', 'salsa'], ['col', 'cola'], ['col', 'colin'], ['pan', 'panga'], ['ron', 'ronda'], ['rape', 'rapel']]) {
    assert.equal(wordsMatch(a!, b!), false, `${a} / ${b}`);
  }
  for (const [a, b] of [['pan', 'panes'], ['uva', 'uvas'], ['sal', 'sales'], ['mora', 'moras'], ['yogur', 'yogures'], ['huevo', 'huevos'], ['lomo', 'lomos']]) {
    assert.equal(wordsMatch(a!, b!), true, `${a} / ${b}`);
  }
});

test('decir «cola» no registra la verdura «col» sin preguntar', () => {
  const r = resolveFood(parseMealText('200 ml de cola')[0]!, { pantry: [], products: [] });
  assert.notEqual(r.status, 'ready');
});

const first = (t: string) => {
  const p = parseMealText(t)[0]!;
  return { query: p.query, n: p.amount.type === 'metric' ? p.amount.value : p.amount.count, type: p.amount.type };
};

test('fracciones escritas con barra o con símbolo', () => {
  assert.deepEqual(first('1/2 aguacate'), { query: 'aguacate', n: 0.5, type: 'count' });
  assert.deepEqual(first('½ aguacate'), { query: 'aguacate', n: 0.5, type: 'count' });
  assert.deepEqual(first('1 1/2 platanos'), { query: 'platanos', n: 1.5, type: 'count' });
  assert.deepEqual(first('1/4 de kilo de pollo'), { query: 'pollo', n: 250, type: 'metric' });
  assert.deepEqual(first('3/4 de litro de leche'), { query: 'leche', n: 750, type: 'metric' });
  assert.deepEqual(first('1/2 kilo de arroz'), { query: 'arroz', n: 500, type: 'metric' });
});

/** Disco que falla la primera lectura (p. ej. un error puntual del almacenamiento) y luego funciona. */
function flaky<T>(stored: T[]) {
  const disk = { data: stored, reads: 0, saves: 0 };
  return {
    disk,
    storage: {
      async load() {
        if (disk.reads++ === 0) throw new Error('lectura fallida');
        return disk.data;
      },
      async save(next: T[]) {
        disk.saves++;
        disk.data = next;
      },
    },
  };
}

test('si falla la lectura inicial, el siguiente cambio no machaca la despensa guardada', async () => {
  const { disk, storage } = flaky<PantryItem>([{ id: 'a', name: 'Arroz', quantity: 1, unit: 'kg', addedAt: 1 }]);
  const pantry = createPantry(storage);
  await assert.rejects(pantry.load());
  await pantry.addDrafts([{ id: 'b', name: 'Leche', quantity: 1, unit: 'l' }]);
  assert.deepEqual(disk.data.map((i) => i.id).sort(), ['a', 'b']);
});

test('si el disco sigue sin leerse, no se escribe nada', async () => {
  let saves = 0;
  const pantry = createPantry({ load: async () => { throw new Error('x'); }, save: async () => { saves++; } });
  await assert.rejects(pantry.load());
  await assert.rejects(pantry.addDrafts([{ id: 'b', name: 'Leche', quantity: 1, unit: 'l' }]));
  assert.equal(saves, 0);
  assert.equal(pantry.getItems().length, 1); // en pantalla sí está
});

test('lo mismo con el diario, las recetas y los tickets descartados', async () => {
  const macros = { kcal: 1, protein: 0, fat: 0, carbs: 0 };
  const log = flaky<FoodLogEntry>([{ id: 'old', at: 1, day: '2026-01-01', raw: '', name: 'x', productId: null, amount: 1, basis: 'g', macros, consumed: null }]);
  const foodLog = createFoodLog(log.storage);
  await assert.rejects(foodLog.load());
  foodLog.add([{ raw: '', name: 'y', productId: null, amount: 1, basis: 'g', macros, consumed: null } as FoodLogDraft]);
  await foodLog.flush();
  assert.equal(log.disk.data.length, 2);

  const rec = flaky<Recipe>([{ id: 'old', name: 'Pesto', ingredients: [], yieldGrams: null, createdAt: 1 }]);
  const recipes = createRecipes(rec.storage);
  await assert.rejects(recipes.load());
  recipes.add({ name: 'Otra', ingredients: [], yieldGrams: null });
  await recipes.flush();
  assert.equal(rec.disk.data.length, 2);

  const dis = flaky<string>(['old']);
  const set = createDismissedSet(dis.storage);
  await assert.rejects(set.load());
  await set.add('new');
  assert.deepEqual([...dis.disk.data].sort(), ['new', 'old']);
});

test('el buscador manual sigue encontrando palabras a medio escribir', () => {
  assert.ok(searchCandidates('per', { pantry: [], products: [] }).some((c) => c.name === 'pera' || c.name === 'Pera'));
});

test('al corregir una cantidad también valen «½» y «1/2»', () => {
  assert.deepEqual(parseAmountInput('½'), { type: 'count', count: 0.5, packaging: false, word: null });
  assert.deepEqual(parseAmountInput('1/2'), { type: 'count', count: 0.5, packaging: false, word: null });
});

test('«un yogur y medio» es uno y medio; «un yogur y medio aguacate» son dos cosas', () => {
  assert.deepEqual(first('un yogur y medio'), { query: 'yogur', n: 1.5, type: 'count' });
  assert.deepEqual(first('2 huevos y medio'), { query: 'huevos', n: 2.5, type: 'count' });
  assert.equal(parseMealText('un yogur y medio, 100 g de pan')[0]!.amount.type === 'count' && (parseMealText('un yogur y medio, 100 g de pan')[0]!.amount as { count: number }).count, 1.5);
  assert.deepEqual(parseMealText('un yogur y medio aguacate').map((p) => p.query), ['yogur', 'aguacate']);
  assert.deepEqual(parseMealText('100 g de pan y medio aguacate').map((p) => p.query), ['pan', 'aguacate']);
});
