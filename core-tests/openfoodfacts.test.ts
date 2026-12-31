import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOffClient, parseQuantity } from '../src/core/openfoodfacts';

const UA = 'DespensaApp/0.1 (test)';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const FULL = {
  status: 1,
  code: '3017620422003',
  product: {
    code: '3017620422003',
    product_name: 'Nutella',
    brands: 'Ferrero, Nutella',
    quantity: '400 g',
    product_quantity: '400',
    serving_quantity: 15,
    nutriments: {
      'energy-kcal_100g': 539,
      'energy-kj_100g': 2252,
      proteins_100g: 6.3,
      fat_100g: 30.9,
      'saturated-fat_100g': 10.6,
      carbohydrates_100g: 57.5,
      sugars_100g: 56.3,
      fiber_100g: 0,
      salt_100g: 0.107,
    },
  },
};

test('producto completo: macros por 100 g, marca y tamaño de envase', async () => {
  const off = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse(FULL) });
  const r = await off.lookupBarcode('3017620422003');
  assert.equal(r.status, 'found');
  if (r.status !== 'found') return;
  assert.equal(r.product.name, 'Nutella');
  assert.equal(r.product.brand, 'Ferrero');
  assert.equal(r.product.packageSize, 400);
  assert.equal(r.product.basis, 'g');
  assert.equal(r.product.macros100g.kcal, 539);
  assert.equal(r.product.macros100g.protein, 6.3);
  assert.equal(r.product.servingSize, 15);
  assert.equal(r.product.source, 'openfoodfacts');
});

test('envía User-Agent y pide solo los campos necesarios', async () => {
  let seenUrl = '';
  let seenUa = '';
  const off = createOffClient({
    userAgent: UA,
    fetchImpl: async (url, init) => {
      seenUrl = String(url);
      seenUa = (init?.headers as Record<string, string>)['User-Agent'] ?? '';
      return jsonResponse(FULL);
    },
  });
  await off.lookupBarcode('3017620422003');
  assert.match(seenUrl, /\/api\/v2\/product\/3017620422003\.json\?fields=/);
  assert.equal(seenUa, UA);
});

test('sin kcal pero con kJ: convierte kJ → kcal', async () => {
  const body = {
    status: 1,
    product: { product_name: 'X', nutriments: { energy_100g: 1046, proteins_100g: 1, fat_100g: 1, carbohydrates_100g: 1 } },
  };
  const off = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse(body) });
  const r = await off.lookupBarcode('3017620422003');
  assert.equal(r.status, 'found');
  if (r.status === 'found') assert.equal(r.product.macros100g.kcal, 250);
});

test('producto sin macros clave → incomplete, con nombre para precargar', async () => {
  const body = { status: 1, product: { product_name: 'Galletas', nutriments: { proteins_100g: 5 } } };
  const off = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse(body) });
  const r = await off.lookupBarcode('3017620422003');
  assert.equal(r.status, 'incomplete');
  if (r.status === 'incomplete') {
    assert.equal(r.product.name, 'Galletas');
    assert.equal(r.product.complete, false);
  }
});

test('404 y status 0 → not_found', async () => {
  const a = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse({ status: 0 }, 404) });
  assert.equal((await a.lookupBarcode('3017620422003')).status, 'not_found');
  const b = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse({ status: 0 }) });
  assert.equal((await b.lookupBarcode('3017620422003')).status, 'not_found');
});

test('código inválido no llega a hacer la petición', async () => {
  let calls = 0;
  const off = createOffClient({ userAgent: UA, fetchImpl: async () => (calls++, jsonResponse(FULL)) });
  assert.equal((await off.lookupBarcode('123')).status, 'invalid_barcode');
  assert.equal(calls, 0);
});

test('error de red, HTTP 500 y timeout se distinguen', async () => {
  const net = createOffClient({
    userAgent: UA,
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });
  const r1 = await net.lookupBarcode('3017620422003');
  assert.deepEqual(r1.status === 'error' && r1.reason, 'network');

  const http = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse({}, 500) });
  const r2 = await http.lookupBarcode('3017620422003');
  assert.deepEqual(r2.status === 'error' && r2.reason, 'http');

  const slow = createOffClient({
    userAgent: UA,
    timeoutMs: 20,
    fetchImpl: (_url, init) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new Error('aborted');
          e.name = 'AbortError';
          rej(e);
        });
      }),
  });
  const r3 = await slow.lookupBarcode('3017620422003');
  assert.deepEqual(r3.status === 'error' && r3.reason, 'timeout');
});

test('líquidos: product_quantity_unit en litros se pasa a ml', async () => {
  const body = {
    status: 1,
    product: {
      product_name: 'Leche',
      product_quantity: 1,
      product_quantity_unit: 'l',
      nutriments: { 'energy-kcal_100g': 46, proteins_100g: 3.2, fat_100g: 1.6, carbohydrates_100g: 4.7 },
    },
  };
  const off = createOffClient({ userAgent: UA, fetchImpl: async () => jsonResponse(body) });
  const r = await off.lookupBarcode('3017620422003');
  assert.equal(r.status, 'found');
  if (r.status === 'found') {
    assert.equal(r.product.basis, 'ml');
    assert.equal(r.product.packageSize, 1000);
  }
});

test('parseQuantity: unidades y multipacks', () => {
  assert.deepEqual(parseQuantity('500 g'), { size: 500, basis: 'g' });
  assert.deepEqual(parseQuantity('1,5 L'), { size: 1500, basis: 'ml' });
  assert.deepEqual(parseQuantity('33 cl'), { size: 330, basis: 'ml' });
  assert.deepEqual(parseQuantity('4 x 125 g'), { size: 500, basis: 'g' });
  assert.equal(parseQuantity('una caja'), null);
  assert.equal(parseQuantity(undefined), null);
});
