import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveFood } from '../src/core/foodMatch';
import { parseMealText } from '../src/core/foodText';
import { emptyMacros, Product } from '../src/core/types';

// Producto dado de alta a mano con la tabla del envase: espaguetis SECOS, 70 g de hidratos por 100 g.
const espaguetis: Product = {
  id: 'manual:1',
  barcode: null,
  name: 'Espaguetis',
  brand: null,
  basis: 'g',
  packageSize: 500,
  macros100g: { ...emptyMacros(), kcal: 350, protein: 12, fat: 1.5, carbs: 70 },
  servingSize: null,
  source: 'manual',
  complete: true,
  learnedAt: '2026-01-01',
};
const ctx = { pantry: [], products: [espaguetis] };
const resolve = (text: string, overrides = {}) => {
  const r = resolveFood(parseMealText(text)[0]!, ctx, overrides);
  assert.equal(r.status, 'ready');
  if (r.status !== 'ready') throw new Error('no ready');
  return r;
};

test('sin decir nada, 300 g se toman como peso COCINADO y se convierte a seco (y la pantalla lo avisa)', () => {
  const r = resolve('300 g de espagueti');
  assert.equal(r.macros.carbs, 95.5); // 300 / 2,2 = 136,4 g secos × 70 / 100
  assert.deepEqual(r.cook, { yield: 2.2, dryGrams: 136.4, applied: true });
});

test('«crudo»/«seco» dicho en la frase: 300 g × 70 / 100 = 210 g de hidratos, sin conversión', () => {
  for (const t of ['300 g de espaguetis crudos', '300 g de espaguetis secos']) {
    const r = resolve(t);
    assert.equal(r.macros.carbs, 210);
    assert.equal(r.macros.protein, 36);
    assert.equal(r.cook, undefined); // lo dijiste tú: no hay nada que corregir
  }
});

test('el toque «Era en seco/crudo» (override raw) da lo mismo que decir «crudo»', () => {
  const r = resolve('300 g de espagueti', { raw: true });
  assert.equal(r.macros.carbs, 210);
  assert.equal(r.macros.kcal, 1050);
  assert.deepEqual(r.cook, { yield: 2.2, dryGrams: 136.4, applied: false }); // sigue pudiendo volver a «cocinado»
});

test('un producto que no cambia al cocinarse (yogur) no ofrece nada de cocinado', () => {
  const yogur: Product = { ...espaguetis, id: 'manual:2', name: 'Yogur griego', macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 } };
  const r = resolveFood(parseMealText('300 g de yogur griego')[0]!, { pantry: [], products: [yogur] });
  assert.equal(r.status, 'ready');
  if (r.status === 'ready') {
    assert.equal(r.macros.carbs, 15);
    assert.equal(r.cook, undefined);
  }
});
