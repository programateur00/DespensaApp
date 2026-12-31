import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOffClient } from '../src/core/openfoodfacts';
import { InMemoryProductStore } from '../src/core/store';
import { createScanSession } from '../src/core/scanSession';
import { macrosForAmount, parseDecimal } from '../src/core/nutrition';
import { manualLabelResult } from '../src/core/labelReader';
import { emptyMacros } from '../src/core/types';

const A = '3017620422003'; // válido
const B = '5449000000996'; // válido

function productBody(name: string) {
  return {
    status: 1,
    product: {
      product_name: name,
      quantity: '400 g',
      nutriments: { 'energy-kcal_100g': 500, proteins_100g: 6, fat_100g: 30, carbohydrates_100g: 55 },
    },
  };
}

function makeSession(responder: (url: string) => Promise<Response> | Response) {
  const calls: string[] = [];
  const off = createOffClient({
    userAgent: 'test',
    fetchImpl: async (url) => {
      calls.push(String(url));
      return responder(String(url));
    },
  });
  const store = new InMemoryProductStore();
  return { session: createScanSession({ store, off }, () => 1000), calls, store };
}

const ok = (name: string) => () => new Response(JSON.stringify(productBody(name)), { status: 200 });

test('añade productos uno tras otro sin cerrar la sesión', async () => {
  const { session } = makeSession((url) => ok(url.includes(A) ? 'Nutella' : 'Cola')());
  const e1 = await session.handleCode(A);
  const e2 = await session.handleCode(B);
  assert.equal(e1.type, 'added');
  assert.equal(e2.type, 'added');
  assert.deepEqual(
    session.getItems().map((i) => i.barcode),
    [A, B],
  );
});

test('el mismo código disparado muchas veces seguidas solo hace una consulta', async () => {
  const { session, calls } = makeSession(ok('Nutella'));
  const results = await Promise.all([session.handleCode(A), session.handleCode(A), session.handleCode(A)]);
  assert.equal(results.filter((r) => r.type === 'added').length, 1);
  assert.equal(results.filter((r) => r.type === 'ignored').length, 2);
  assert.equal(calls.length, 1);
  assert.equal(session.getItems().length, 1);
});

test('códigos inválidos se ignoran y no bloquean el siguiente', async () => {
  const { session } = makeSession(ok('X'));
  assert.deepEqual(await session.handleCode('12345'), { type: 'ignored', reason: 'invalid' });
  assert.equal((await session.handleCode(A)).type, 'added');
});

test('undoLast quita el último y permite volver a escanearlo', async () => {
  const { session } = makeSession(ok('X'));
  await session.handleCode(A);
  await session.handleCode(B);
  assert.equal(session.undoLast()?.barcode, B);
  assert.equal(session.getItems().length, 1);
  assert.equal((await session.handleCode(B)).type, 'added');
  assert.equal(new InMemoryProductStore().all().length, 0);
});

test('undoLast en sesión vacía devuelve null', () => {
  const { session } = makeSession(ok('X'));
  assert.equal(session.undoLast(), null);
});

test('producto sin datos queda pendiente; retry lo resuelve cuando vuelve la red', async () => {
  let online = false;
  const { session } = makeSession(() => {
    if (!online) throw new TypeError('offline');
    return ok('Nutella')();
  });
  const e = await session.handleCode(A);
  assert.equal(e.type === 'added' && e.item.outcome.status, 'needs_label');
  const id = session.getItems()[0]!.id;

  online = true;
  const updated = await session.retry(id);
  assert.equal(updated?.outcome.status, 'resolved');
  assert.equal(session.getItems()[0]!.outcome.status, 'resolved');
});

test('markResolved sustituye el pendiente por el producto dado de alta', async () => {
  const { session } = makeSession(() => new Response('{}', { status: 404 }));
  await session.handleCode(A);
  const item = session.getItems()[0]!;
  assert.equal(item.outcome.status, 'needs_label');

  const product = {
    id: A,
    barcode: A,
    name: 'Galletas',
    brand: null,
    basis: 'g' as const,
    packageSize: 200,
    macros100g: { ...emptyMacros(), kcal: 400, protein: 6, fat: 12, carbs: 65 },
    servingSize: null,
    source: 'manual' as const,
    complete: true,
    learnedAt: 'now',
  };
  session.markResolved(item.id, product);
  const after = session.getItems()[0]!;
  assert.equal(after.outcome.status === 'resolved' && after.outcome.product.name, 'Galletas');
});

test('subscribe notifica cada cambio y la lista es una referencia nueva', async () => {
  const { session } = makeSession(ok('X'));
  let notified = 0;
  const unsub = session.subscribe(() => notified++);
  const before = session.getItems();
  await session.handleCode(A);
  assert.equal(notified, 1);
  assert.notEqual(session.getItems(), before);
  unsub();
  await session.handleCode(B);
  assert.equal(notified, 1);
});

test('macrosForAmount escala por 100 g / 100 ml', () => {
  const m = macrosForAmount({ ...emptyMacros(), kcal: 539, protein: 6.3, fat: 30.9, carbs: 57.5, salt: null }, 400);
  assert.equal(m.kcal, 2156);
  assert.equal(m.protein, 25.2);
  assert.equal(m.fat, 123.6);
  assert.equal(m.carbs, 230);
  assert.equal(m.salt, null);
});

test('parseDecimal acepta coma, punto y unidades; rechaza basura', () => {
  assert.equal(parseDecimal('12,5'), 12.5);
  assert.equal(parseDecimal(' 12.5 g '), 12.5);
  assert.equal(parseDecimal('250 kcal'), 250);
  assert.equal(parseDecimal('0'), 0);
  assert.equal(parseDecimal(''), null);
  assert.equal(parseDecimal('abc'), null);
  assert.equal(parseDecimal('-3'), null);
  assert.equal(parseDecimal('1,2,3'), null);
});

test('manualLabelResult: todo vacío y faltan los cuatro campos clave', () => {
  const r = manualLabelResult();
  assert.equal(r.source, 'manual');
  assert.deepEqual([...r.missing].sort(), ['carbs', 'fat', 'kcal', 'protein']);
});

test('addManual añade un producto sin código de barras a la lista', async () => {
  const { session } = makeSession(ok('X'));
  const product = {
    id: 'manual:abc',
    barcode: null,
    name: 'Pan a granel',
    brand: null,
    basis: 'g' as const,
    packageSize: null,
    macros100g: { ...emptyMacros(), kcal: 270, protein: 8, fat: 3, carbs: 50 },
    servingSize: null,
    source: 'manual' as const,
    complete: true,
    learnedAt: 'now',
  };
  const item = session.addManual(product);
  assert.equal(item.outcome.status, 'resolved');
  assert.equal(session.getItems().length, 1);
  assert.equal(session.getItems()[0]!.barcode, 'manual:abc');
});

test('si el almacenamiento falla, el código queda pendiente (no se pierde ni se bloquea)', async () => {
  const off = createOffClient({ userAgent: 'test', fetchImpl: async () => ok('X')() });
  const brokenStore = {
    async getByBarcode(): Promise<null> {
      throw new Error('disco lleno');
    },
    async put(): Promise<void> {},
  };
  const session = createScanSession({ store: brokenStore, off });
  const e = await session.handleCode(A);
  assert.equal(e.type === 'added' && e.item.outcome.status, 'needs_label');
  const item = session.getItems()[0]!;
  assert.equal(item.outcome.status === 'needs_label' && item.outcome.reason, 'lookup_failed');
  // retry con almacenamiento aún roto no rompe nada
  assert.equal((await session.retry(item.id))?.id, item.id);
});

test('remove quita un producto concreto y permite volver a escanearlo', async () => {
  const { session } = makeSession(ok('Nutella'));
  const ev = await session.handleCode(A);
  assert.equal(ev.type, 'added');
  await session.handleCode(B);
  const first = session.getItems()[0]!;
  assert.equal(session.remove(first.id)?.barcode, A);
  assert.equal(session.getItems().length, 1);
  assert.equal(session.remove(9999), null);
  assert.equal((await session.handleCode(A)).type, 'added');
});

test('clear descarta todo el lote y deja escanear de nuevo lo mismo', async () => {
  const { session } = makeSession(ok('Nutella'));
  await session.handleCode(A);
  await session.handleCode(B);
  assert.equal(session.clear().length, 2);
  assert.equal(session.getItems().length, 0);
  assert.equal((await session.handleCode(A)).type, 'added');
});

test('takeResolved saca solo los resueltos y deja los pendientes', async () => {
  const { session } = makeSession((url) => (url.includes(A) ? ok('Nutella')() : new Response('{}', { status: 404 })));
  await session.handleCode(A);
  await session.handleCode(B); // 404 → pendiente
  const taken = session.takeResolved();
  assert.deepEqual(taken.map((p) => p.name), ['Nutella']);
  const left = session.getItems();
  assert.equal(left.length, 1);
  assert.equal(left[0]!.outcome.status, 'needs_label');
  assert.deepEqual(session.takeResolved(), []);
  assert.equal((await session.handleCode(A)).type, 'added'); // ya no cuenta como duplicado
});
