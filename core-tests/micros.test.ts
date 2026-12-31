import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMicros, formatMicro, MICROS, microsFromNutriments, nrvPercent, scaleMicros } from '../src/core/micros';
import { sumTotals } from '../src/core/foodMatch';
import { productFromOff } from '../src/core/openfoodfacts';

const def = (k: string) => MICROS.find((d) => d.key === k)!;

test('OpenFoodFacts da gramos por 100 g: se pasan a mg o µg', () => {
  const m = microsFromNutriments({ 'vitamin-c_100g': 0.08, 'vitamin-d_100g': 0.000005, calcium_100g: 0.12, iron_100g: 'x' });
  assert.equal(m.vitC, 80);
  assert.equal(m.vitD, 5);
  assert.equal(m.calcium, 120);
  assert.equal(m.iron, undefined);
});

test('escalar y sumar vitaminas', () => {
  const half = scaleMicros({ vitC: 80, calcium: 120 }, 50);
  assert.deepEqual(half, { vitC: 40, calcium: 60 });
  assert.deepEqual(addMicros(half, { vitC: 10, iron: 1 }), { vitC: 50, calcium: 60, iron: 1 });
  assert.equal(scaleMicros(undefined, 100), undefined);
});

test('formato y porcentaje del valor de referencia', () => {
  assert.equal(formatMicro(def('vitC'), 40), '40 mg');
  assert.equal(formatMicro(def('b12'), 1.25), '1,25 µg');
  assert.equal(nrvPercent(def('vitC'), 40), 50);
});

test('sumTotals suma los extras solo si existen', () => {
  const plain = sumTotals([{ kcal: 100, protein: 1, fat: 1, carbs: 1 }]);
  assert.deepEqual(plain, { kcal: 100, protein: 1, fat: 1, carbs: 1 });
  const t = sumTotals([
    { kcal: 100, protein: 1, fat: 1, carbs: 1, fiber: 2, micros: { vitC: 10 } },
    { kcal: 50, protein: 1, fat: 1, carbs: 1, fiber: 1.5, micros: { vitC: 5, iron: 1 } },
  ]);
  assert.equal(t.fiber, 3.5);
  assert.deepEqual(t.micros, { vitC: 15, iron: 1 });
  assert.equal(t.sugars, undefined);
});

test('un producto de OFF con vitaminas las guarda en micros100g', () => {
  const p = productFromOff('1', { product_name: 'Naranja', nutriments: { 'energy-kcal_100g': 47, proteins_100g: 1, fat_100g: 0.1, carbohydrates_100g: 9, 'vitamin-c_100g': 0.05 } });
  assert.deepEqual(p.micros100g, { vitC: 50 });
  const q = productFromOff('2', { product_name: 'Agua', nutriments: { 'energy-kcal_100g': 0, proteins_100g: 0, fat_100g: 0, carbohydrates_100g: 0 } });
  assert.equal(q.micros100g, undefined);
});
