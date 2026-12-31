import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candKeyForProduct, resolveFood } from '../src/core/foodMatch';
import { parseAmountInput, parseMealText } from '../src/core/foodText';
import { createLineScan } from '../src/core/lineScan';
import { createOffClient } from '../src/core/openfoodfacts';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { InMemoryProductStore } from '../src/core/store';
import { emptyMacros, Product } from '../src/core/types';

const A = '3017620422003';
const offOk = (name: string) =>
  new Response(
    JSON.stringify({
      status: 1,
      product: { product_name: name, quantity: '400 g', nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, fat_100g: 30.9, carbohydrates_100g: 57.5 } },
    }),
    { status: 200 },
  );

function deps(fetchImpl: (url: string) => Response | Promise<Response>) {
  const store = new InMemoryProductStore();
  const off = createOffClient({ userAgent: 'test', fetchImpl: (async (u: any) => fetchImpl(String(u))) as any });
  return { store, off };
}

const yogur: Product = {
  id: 'Y1', barcode: 'Y1', name: 'Yogur griego natural', brand: 'Milbona', basis: 'g', packageSize: 500,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 },
  servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '2026-01-01',
};

test('un código conocido por OpenFoodFacts se resuelve y se guarda para siempre', async () => {
  const d = deps(() => offOk('Nutella'));
  const scan = createLineScan(d);
  const ev = await scan.handleCode(A);
  assert.equal(ev.type, 'resolved');
  if (ev.type === 'resolved') assert.equal(ev.product.name, 'Nutella');
  assert.equal((await d.store.list!()).length, 1);
});

test('el mismo código disparado muchas veces por la cámara solo cuenta una vez', async () => {
  let calls = 0;
  const d = deps(async () => {
    calls++;
    return offOk('Nutella');
  });
  const scan = createLineScan(d);
  const evs = await Promise.all([scan.handleCode(A), scan.handleCode(A), scan.handleCode(A)]);
  assert.equal(evs.filter((e) => e.type === 'resolved').length, 1);
  assert.equal(evs.filter((e) => e.type === 'ignored').length, 2);
  assert.equal(calls, 1);
});

test('código que OpenFoodFacts no tiene: pide la tabla y conserva el código', async () => {
  const d = deps(() => new Response('{}', { status: 404 }));
  const scan = createLineScan(d);
  const ev = await scan.handleCode(A);
  assert.equal(ev.type, 'needs_label');
  if (ev.type === 'needs_label') {
    assert.equal(ev.barcode, A);
    assert.equal(ev.reason, 'not_found');
  }
  // se puede volver a intentar el mismo código tras resolverlo a mano
  scan.reset();
  assert.equal((await scan.handleCode(A)).type, 'needs_label');
});

test('un código inválido se ignora sin bloquear el siguiente', async () => {
  const d = deps(() => offOk('Nutella'));
  const scan = createLineScan(d);
  const bad = await scan.handleCode('123');
  assert.deepEqual(bad, { type: 'ignored', reason: 'invalid' });
  assert.equal((await scan.handleCode(A)).type, 'resolved');
});

test('lo ya aprendido no vuelve a consultar OpenFoodFacts', async () => {
  let calls = 0;
  const d = deps(async () => {
    calls++;
    return offOk('Nutella');
  });
  await d.store.put({ ...yogur, id: A, barcode: A, name: 'Nutella aprendida' });
  const scan = createLineScan(d);
  const ev = await scan.handleCode(A);
  assert.equal(ev.type, 'resolved');
  assert.equal(calls, 0);
});

test('candKeyForProduct: la línea de la despensa si la hay, si no el producto aprendido', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  assert.equal(candKeyForProduct(yogur, { pantry: [], products: [yogur] }), 's:Y1');
  await pantry.add([yogur]);
  assert.equal(candKeyForProduct(yogur, { pantry: pantry.getItems(), products: [yogur] }), `p:${pantry.getItems()[0]!.id}`);
  assert.equal(candKeyForProduct(yogur, { pantry: [], products: [] }), null);
});

test('escanear una línea sin datos: queda enlazada y se resuelve, sin tocar las demás', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts([{ id: 't1', name: 'YOGUR GRIEGO', quantity: 4, unit: 'unidad', ticketId: 'T' }]);
  const parsed = parseMealText('100 g de yogur griego, 2 galletas');
  const before = parsed.map((p) => resolveFood(p, { pantry: pantry.getItems(), products: [] }));
  assert.equal(before[0]!.status, 'needs_scan');
  assert.equal(before[1]!.status, 'unknown');

  const line = before[0]!;
  assert.equal(line.status, 'needs_scan');
  if (line.status !== 'needs_scan') return;
  pantry.setProduct(line.pantryItem.id, yogur);
  const ctx = { pantry: pantry.getItems(), products: [yogur] };
  const key = candKeyForProduct(yogur, ctx)!;
  const after = resolveFood(parsed[0]!, ctx, { choiceKey: key });
  assert.equal(after.status, 'ready');
  if (after.status === 'ready') assert.equal(after.deduction?.itemId, 't1'); // descuenta de la línea del ticket
  assert.equal(resolveFood(parsed[1]!, ctx).status, 'unknown'); // la otra línea sigue pendiente
});

test('parseAmountInput entiende cantidades escritas a mano', () => {
  assert.deepEqual(parseAmountInput('150 g'), { type: 'metric', value: 150, basis: 'g' });
  assert.deepEqual(parseAmountInput('1,5 l'), { type: 'metric', value: 1500, basis: 'ml' });
  assert.deepEqual(parseAmountInput('200ml'), { type: 'metric', value: 200, basis: 'ml' });
  assert.deepEqual(parseAmountInput('2'), { type: 'count', count: 2, packaging: false, word: null });
  assert.deepEqual(parseAmountInput('media'), { type: 'count', count: 0.5, packaging: false, word: null });
  assert.deepEqual(parseAmountInput('2 lonchas'), { type: 'count', count: 2, packaging: false, word: 'loncha' });
  assert.equal(parseAmountInput(''), null);
  assert.equal(parseAmountInput('hola'), null);
});
