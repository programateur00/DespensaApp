import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFoodLog, dayKey, InMemoryFoodLogStorage } from '../src/core/foodLog';
import { resolveFood, searchCandidates, withUnitWeight, wordsMatch } from '../src/core/foodMatch';
import { parseMealText } from '../src/core/foodText';
import { nameFromOff, productFromOff } from '../src/core/openfoodfacts';
import { createPantry, InMemoryPantryStorage, PantryItem } from '../src/core/pantry';
import { emptyMacros, Product } from '../src/core/types';

const prod = (id: string, name: string, extra: Partial<Product> = {}): Product => ({
  id,
  barcode: id,
  name,
  brand: null,
  basis: 'g',
  packageSize: 500,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 },
  servingSize: null,
  source: 'openfoodfacts',
  complete: true,
  learnedAt: '2026-01-01',
  ...extra,
});

const line = (id: string, name: string, extra: Partial<PantryItem> = {}): PantryItem => ({
  id,
  name,
  quantity: 1,
  unit: 'unidad',
  addedAt: 1,
  ...extra,
});

const scanned = (p: Product, quantity = 1): PantryItem => line(p.id, p.name, { product: p, quantity });
const first = (text: string) => parseMealText(text)[0]!;

// ---------- emparejado ----------

test('wordsMatch: plurales sí, falsos amigos no', () => {
  assert.ok(wordsMatch('yogur', 'yogures'));
  assert.ok(wordsMatch('huevo', 'huevos'));
  assert.ok(wordsMatch('tomate', 'tomates'));
  assert.ok(!wordsMatch('sal', 'salmon'));
  assert.ok(!wordsMatch('pan', 'panceta'));
  assert.ok(!wordsMatch('leche', 'lechuga'));
});

test('"100 g de yogur griego" encuentra el yogur de la despensa, calcula macros y descuenta del envase', () => {
  const yogur = prod('111', 'Yogur griego natural', { brand: 'Milbona', packageSize: 500 });
  const r = resolveFood(first('100 g de yogur griego'), { pantry: [scanned(yogur, 2)], products: [yogur] });
  assert.equal(r.status, 'ready');
  if (r.status !== 'ready') return;
  assert.equal(r.grams, 100);
  assert.deepEqual(r.macros, { kcal: 100, protein: 10, fat: 2, carbs: 5 });
  assert.equal(r.deduction?.itemId, '111');
  assert.equal(r.deduction?.delta, 0.2); // 100 g de un envase de 500 g
});

test('si no está en la despensa pero sí escaneado, calcula macros y avisa de que no descuenta', () => {
  const yogur = prod('111', 'Yogur griego natural');
  const r = resolveFood(first('100 g de yogur griego'), { pantry: [], products: [yogur] });
  assert.equal(r.status, 'ready');
  if (r.status !== 'ready') return;
  assert.equal(r.deduction, null);
  assert.equal(r.noDeductionReason, 'not_in_pantry');
});

test('si no está escaneado → unknown con sugerencias parecidas', () => {
  const leche = prod('222', 'Leche entera');
  const r = resolveFood(first('100 g de yogur griego'), { pantry: [], products: [leche] });
  assert.equal(r.status, 'unknown');
  if (r.status === 'unknown') assert.equal(r.suggestions.length, 0); // "Leche entera" no se parece en nada
});

test('todas las palabras dichas deben aparecer: "yogur griego" no casa con "Yogur natural"', () => {
  const natural = prod('3', 'Yogur natural');
  const r = resolveFood(first('100 g de yogur griego'), { pantry: [scanned(natural)], products: [natural] });
  assert.equal(r.status, 'unknown');
  if (r.status === 'unknown') assert.equal(r.suggestions[0]!.product?.id, '3'); // pero se ofrece como sugerencia
});

test('línea de ticket sin macros → needs_scan', () => {
  const r = resolveFood(first('100 g de yogur griego'), { pantry: [line('t1', 'YOGUR GRIEGO NAT.')], products: [] });
  // "nat." no importa: "yogur" y "griego" están
  assert.equal(r.status, 'needs_scan');
});

test('ticket + producto escaneado con nombre parecido: macros del producto, stock de la línea del ticket', () => {
  const yogur = prod('111', 'Yogur griego natural', { packageSize: 500 });
  const ticketLine = line('t1', 'Yogur griego', { quantity: 2, unit: 'unidad' });
  const r = resolveFood(first('100 g de yogur griego'), { pantry: [ticketLine], products: [yogur] });
  assert.equal(r.status, 'ready');
  if (r.status !== 'ready') return;
  assert.equal(r.product.id, '111');
  assert.equal(r.deduction?.itemId, 't1');
  assert.equal(r.deduction?.delta, 0.2);
});

test('dos productos posibles: gana el único que está en la despensa; si hay varios, pregunta', () => {
  const a = prod('1', 'Leche entera');
  const b = prod('2', 'Leche desnatada');
  const sola = resolveFood(first('200 ml de leche'), { pantry: [scanned(b)], products: [a, b] });
  assert.equal(sola.status, 'ready');
  if (sola.status === 'ready') assert.equal(sola.product.id, '2');

  const dudosa = resolveFood(first('200 ml de leche'), { pantry: [scanned(a), scanned(b)], products: [a, b] });
  assert.equal(dudosa.status, 'ambiguous');
  const ninguna = resolveFood(first('200 ml de leche'), { pantry: [], products: [a, b] });
  assert.equal(ninguna.status, 'ambiguous');
});

test('elección manual del usuario (choiceKey)', () => {
  const a = prod('1', 'Leche entera');
  const b = prod('2', 'Leche desnatada');
  const ctx = { pantry: [scanned(a), scanned(b)], products: [a, b] };
  const r = resolveFood(first('200 ml de leche'), ctx, { choiceKey: 'p:2' });
  assert.equal(r.status, 'ready');
  if (r.status === 'ready') assert.equal(r.product.id, '2');
});

test('unidades: "2 yogures" usa la ración del producto; sin ración pregunta cuánto pesa', () => {
  const sinRacion = prod('1', 'Yogur natural', { packageSize: 500, servingSize: null });
  const r = resolveFood(first('2 yogures'), { pantry: [scanned(sinRacion)], products: [] });
  assert.equal(r.status, 'needs_unit_weight');

  const conRacion = withUnitWeight(sinRacion, 125, false);
  const ok = resolveFood(first('2 yogures'), { pantry: [scanned(conRacion)], products: [] });
  assert.equal(ok.status, 'ready');
  if (ok.status !== 'ready') return;
  assert.equal(ok.grams, 250);
  assert.equal(ok.deduction?.delta, 0.5); // 250 g de 500 g

  // el peso dado a mano en esta consulta
  const manual = resolveFood(first('2 yogures'), { pantry: [scanned(sinRacion)], products: [] }, { unitWeight: 100 });
  assert.equal(manual.status === 'ready' && manual.grams, 200);
});

test('envases: "una lata de atún" usa el tamaño del envase y gasta una lata entera', () => {
  const atun = prod('9', 'Atún claro', { packageSize: 80 });
  const r = resolveFood(first('una lata de atún'), { pantry: [scanned(atun, 3)], products: [] });
  assert.equal(r.status, 'ready');
  if (r.status !== 'ready') return;
  assert.equal(r.grams, 80);
  assert.equal(r.deduction?.delta, 1);
});

test('línea a peso (kg) se descuenta en kg; sin tamaño de envase y en gramos no se puede descontar', () => {
  const pollo = prod('p', 'Pechuga de pollo', { packageSize: null });
  const peso = line('t2', 'Pechuga de pollo', { quantity: 1.2, unit: 'kg', product: pollo });
  const r = resolveFood(first('300 g de pollo crudo'), { pantry: [peso], products: [] });
  assert.equal(r.status === 'ready' && r.deduction?.delta, 0.3);

  const ud = line('t3', 'Pechuga de pollo', { quantity: 1, unit: 'unidad', product: pollo });
  const r2 = resolveFood(first('300 g de pollo crudo'), { pantry: [ud], products: [] });
  assert.equal(r2.status, 'ready');
  if (r2.status === 'ready') {
    assert.equal(r2.deduction, null);
    assert.equal(r2.noDeductionReason, 'no_package_size');
  }
});

test('comer más de lo que hay: descuenta lo que queda y lo marca', () => {
  const yogur = prod('1', 'Yogur griego', { packageSize: 500 });
  const r = resolveFood(first('800 g de yogur griego'), { pantry: [scanned(yogur, 1)], products: [] });
  assert.equal(r.status, 'ready');
  if (r.status === 'ready') {
    assert.equal(r.deduction?.short, true);
    assert.equal(r.deduction?.delta, 1);
  }
});

test('el buscador manual filtra por lo escrito y lista todo si está vacío', () => {
  const a = prod('1', 'Leche entera');
  const b = prod('2', 'Yogur griego');
  const ctx = { pantry: [scanned(a)], products: [a, b] };
  assert.deepEqual(searchCandidates('', ctx).map((c) => c.key), ['p:1', 's:2']);
  assert.deepEqual(searchCandidates('yogur', ctx).map((c) => c.key), ['s:2']);
});

// ---------- despensa: consumir ----------

test('consumir parte de un envase deja una fracción; agotar lo quita; deshacer lo devuelve', async () => {
  const storage = new InMemoryPantryStorage();
  const pantry = createPantry(storage, () => 1);
  await pantry.load();
  await pantry.add([prod('A', 'A')]);
  const t1 = pantry.consume('A', 0.25)!;
  assert.equal(pantry.getItems()[0]!.quantity, 0.75);
  const t2 = pantry.consume('A', 0.75)!;
  assert.equal(pantry.getItems().length, 0);
  assert.ok(t2.removed);
  pantry.unconsume(t2);
  assert.equal(pantry.getItems()[0]!.quantity, 0.75);
  pantry.unconsume(t1);
  assert.equal(pantry.getItems()[0]!.quantity, 1);
  await pantry.flush();
  assert.equal(storage.items[0]!.quantity, 1);
});

test('consumir algo que ya no existe no hace nada; renombrar cambia línea y producto', async () => {
  const pantry = createPantry(new InMemoryPantryStorage(), () => 1);
  await pantry.load();
  assert.equal(pantry.consume('nope', 1), null);
  await pantry.add([prod('A', 'Producto sin nombre')]);
  pantry.rename('A', '  Yogur griego ');
  assert.equal(pantry.getItems()[0]!.name, 'Yogur griego');
  assert.equal(pantry.getItems()[0]!.product?.name, 'Yogur griego');
});

// ---------- diario ----------

test('el diario suma macros por día, guarda y borra', async () => {
  const storage = new InMemoryFoodLogStorage();
  let t = new Date(2026, 9, 14, 9, 0).getTime();
  const log = createFoodLog(storage, () => t);
  await log.load();
  const draft = (kcal: number) => ({
    raw: 'x', name: 'x', productId: 'x', amount: 100, basis: 'g' as const,
    macros: { kcal, protein: 10, fat: 1.5, carbs: 2.25 }, consumed: null,
  });
  log.add([draft(100), draft(50)]);
  t = new Date(2026, 9, 15, 9, 0).getTime();
  log.add([draft(999)]);
  await log.flush();
  assert.deepEqual(log.totalsForDay('2026-10-14'), { kcal: 150, protein: 20, fat: 3, carbs: 4.5 });
  assert.equal(log.forDay('2026-10-15').length, 1);
  assert.equal(storage.entries.length, 3);
  const gone = log.remove(log.forDay('2026-10-15')[0]!.id);
  assert.equal(gone?.macros.kcal, 999);
  await log.flush();
  assert.equal(storage.entries.length, 2);
  assert.equal(dayKey(new Date(2026, 0, 5).getTime()), '2026-01-05');
});

test('el diario no pisa lo guardado si se escribe antes de terminar de cargar', async () => {
  const old = {
    id: 'old', at: 1, day: '2026-10-13', raw: 'a', name: 'a', productId: null, amount: 1, basis: 'g' as const,
    macros: { kcal: 1, protein: 0, fat: 0, carbs: 0 }, consumed: null,
  };
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const saved: number[] = [];
  const log = createFoodLog({
    load: async () => {
      await gate;
      return [old];
    },
    save: async (e) => {
      saved.push(e.length);
    },
  });
  const loading = log.load();
  log.add([{ raw: 'b', name: 'b', productId: null, amount: 1, basis: 'g', macros: { kcal: 2, protein: 0, fat: 0, carbs: 0 }, consumed: null }]);
  release();
  await loading;
  await log.flush();
  assert.deepEqual(saved, [2]);
});

// ---------- nombre desde OFF ----------

test('OFF sin product_name: usa nombre genérico, categoría o marca; nunca vacío', () => {
  assert.equal(nameFromOff({ product_name: '  ', generic_name: 'Yogur griego' }, 'Milbona'), 'Yogur griego');
  assert.equal(nameFromOff({ categories: 'Lácteos, Postres lácteos, es:Yogures griegos' }, 'Milbona'), 'Yogures griegos (Milbona)');
  assert.equal(nameFromOff({}, 'Milbona'), 'Producto Milbona');
  assert.equal(nameFromOff({}, null), 'Producto sin nombre');
  const p = productFromOff('123', { brands: 'Milbona', categories: 'Yogures', nutriments: {} });
  assert.equal(p.name, 'Yogures (Milbona)');
});

// ---------- líquido o sólido ----------

import { looksLiquid } from '../src/core/basis';

test('líquido o sólido por el nombre y las categorías', () => {
  assert.ok(looksLiquid('Leche entera'));
  assert.ok(looksLiquid('Aceite de oliva virgen extra'));
  assert.ok(looksLiquid('Agua mineral'));
  assert.ok(looksLiquid('Bebida de avena'));
  assert.ok(!looksLiquid('Chocolate con leche'));
  assert.ok(!looksLiquid('Cola Cao'));
  assert.ok(!looksLiquid('Aceitunas rellenas'));
  assert.ok(!looksLiquid('Yogur griego'));
  assert.ok(looksLiquid('Producto Hacendado', 'Alimentos, es:Bebidas, es:Leches'));
  assert.ok(looksLiquid('X', 'Plant-based foods, Plant-based milk'));
  assert.ok(!looksLiquid('X', 'Snacks, Milk chocolates'));
});

test('OFF sin unidad en el envase: la leche sale en ml y el yogur en g', () => {
  const leche = productFromOff('1', { product_name: 'Leche semidesnatada', nutriments: {} });
  assert.equal(leche.basis, 'ml');
  const yogur = productFromOff('2', { product_name: 'Yogur griego', nutriments: {} });
  assert.equal(yogur.basis, 'g');
  // si el envase sí dice la unidad, manda el envase
  const agua = productFromOff('3', { product_name: 'Agua', quantity: '1,5 L', nutriments: {} });
  assert.equal(agua.basis, 'ml');
  assert.equal(agua.packageSize, 1500);
});
