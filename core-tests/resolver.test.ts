import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOffClient } from '../src/core/openfoodfacts';
import { InMemoryProductStore } from '../src/core/store';
import { registerProductFromLabel, RegisterProductError, resolveBarcode } from '../src/core/resolver';
import type { LabelReadResult } from '../src/core/labelReader';
import { emptyMacros } from '../src/core/types';

const CODE = '3017620422003';

const OFF_FULL = {
  status: 1,
  product: {
    product_name: 'Nutella',
    quantity: '400 g',
    nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, fat_100g: 30.9, carbohydrates_100g: 57.5 },
  },
};

function offWith(handler: () => Response | Promise<Response>) {
  let calls = 0;
  const off = createOffClient({
    userAgent: 'test',
    fetchImpl: async () => {
      calls++;
      return handler();
    },
  });
  return { off, calls: () => calls };
}

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });

const LABEL: LabelReadResult = {
  source: 'label_ocr',
  basis: 'g',
  servingSize: 30,
  macros: { ...emptyMacros(), kcal: 360, protein: 8, fat: 10, carbs: 60 },
  missing: [],
  confidence: 'high',
  warnings: [],
};

test('OFF encuentra el producto → se guarda y la segunda vez sale de la caché sin red', async () => {
  const store = new InMemoryProductStore();
  const { off, calls } = offWith(() => json(OFF_FULL));

  const first = await resolveBarcode(CODE, { store, off });
  assert.equal(first.status, 'resolved');
  if (first.status === 'resolved') assert.equal(first.via, 'openfoodfacts');

  const second = await resolveBarcode(CODE, { store, off });
  assert.equal(second.status, 'resolved');
  if (second.status === 'resolved') assert.equal(second.via, 'store');
  assert.equal(calls(), 1);
});

test('no existe en OFF → needs_label (not_found)', async () => {
  const { off } = offWith(() => json({ status: 0 }, 404));
  const r = await resolveBarcode(CODE, { store: new InMemoryProductStore(), off });
  assert.deepEqual(r, { status: 'needs_label', barcode: CODE, reason: 'not_found' });
});

test('OFF incompleto → needs_label con datos parciales y sin guardar nada', async () => {
  const store = new InMemoryProductStore();
  const { off } = offWith(() => json({ status: 1, product: { product_name: 'Galletas', quantity: '200 g' } }));
  const r = await resolveBarcode(CODE, { store, off });
  assert.equal(r.status, 'needs_label');
  if (r.status === 'needs_label') {
    assert.equal(r.reason, 'incomplete');
    assert.equal(r.partial?.name, 'Galletas');
    assert.equal(r.partial?.packageSize, 200);
  }
  assert.equal(store.all().length, 0);
});

test('sin conexión → needs_label (lookup_failed), el escaneo no se pierde', async () => {
  const off = createOffClient({
    userAgent: 'test',
    fetchImpl: async () => {
      throw new TypeError('offline');
    },
  });
  const r = await resolveBarcode(CODE, { store: new InMemoryProductStore(), off });
  assert.equal(r.status === 'needs_label' && r.reason, 'lookup_failed');
});

test('código inválido', async () => {
  const { off, calls } = offWith(() => json(OFF_FULL));
  const r = await resolveBarcode('999', { store: new InMemoryProductStore(), off });
  assert.equal(r.status, 'invalid_barcode');
  assert.equal(calls(), 0);
});

test('alta desde la tabla: con barcode queda enlazado y se resuelve desde caché', async () => {
  const store = new InMemoryProductStore();
  const p = await registerProductFromLabel(
    { barcode: CODE, name: ' Galletas María ', brand: 'Lidl', packageSize: 200, label: LABEL },
    store,
  );
  assert.equal(p.id, CODE);
  assert.equal(p.name, 'Galletas María');
  assert.equal(p.source, 'label_ocr');
  assert.equal(p.complete, true);

  const { off, calls } = offWith(() => json(OFF_FULL));
  const r = await resolveBarcode(CODE, { store, off });
  assert.equal(r.status === 'resolved' && r.via, 'store');
  assert.equal(calls(), 0);
});

test('alta sin barcode → id manual; los valores confirmados por el usuario mandan', async () => {
  const store = new InMemoryProductStore();
  const p = await registerProductFromLabel(
    { name: 'Pan a granel', label: LABEL, confirmedMacros: { kcal: 270, protein: undefined } },
    store,
  );
  assert.match(p.id, /^manual:/);
  assert.equal(p.barcode, null);
  assert.equal(p.macros100g.kcal, 270);
  assert.equal(p.macros100g.protein, 8); // undefined no pisa la lectura
});

test('alta rechaza nombre vacío, barcode inválido o macros clave sin valor', async () => {
  const store = new InMemoryProductStore();
  await assert.rejects(() => registerProductFromLabel({ name: '  ', label: LABEL }, store), RegisterProductError);
  await assert.rejects(
    () => registerProductFromLabel({ name: 'X', barcode: '123', label: LABEL }, store),
    RegisterProductError,
  );
  const partial: LabelReadResult = { ...LABEL, macros: { ...LABEL.macros, fat: null }, missing: ['fat'] };
  await assert.rejects(() => registerProductFromLabel({ name: 'X', label: partial }, store), /fat/);
  // …pero si el usuario completa el valor en la tarjeta, se acepta
  const ok = await registerProductFromLabel({ name: 'X', label: partial, confirmedMacros: { fat: 9 } }, store);
  assert.equal(ok.macros100g.fat, 9);
  assert.equal(store.all().length, 1);
});
