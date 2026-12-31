import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatValue, parseTyped, rulerConfig, ticksAround, valueAfterDrag } from '../src/core/ruler';

const g = rulerConfig('g');

test('arrastrar la regla a la izquierda sube el valor, a la derecha lo baja, de 5 en 5', () => {
  assert.equal(valueAfterDrag(100, -170, g), 200); // 170 px = 100 g
  assert.equal(valueAfterDrag(100, 170, g), 0);
  assert.equal(valueAfterDrag(100, -8.5, g), 105);
  assert.equal(valueAfterDrag(100, -3, g), 100); // un roce no mueve nada
});

test('no baja de 0 ni pasa del máximo', () => {
  assert.equal(valueAfterDrag(20, 4000, g), 0);
  assert.equal(valueAfterDrag(19990, -4000, g), 20000);
});

test('las marcas: la central está en el centro y cada 50 lleva número', () => {
  const ticks = ticksAround(300, 400, g);
  const at300 = ticks.find((t) => t.value === 300)!;
  assert.equal(at300.x, 200);
  assert.equal(at300.label, '300');
  assert.ok(ticks.find((t) => t.value === 305)!.label === null);
  assert.ok(ticks.every((t) => t.x > -20 && t.x < 420)); // solo lo que cabe en pantalla (con un margen)
  assert.equal(ticksAround(10, 400, g).find((t) => t.value < 0), undefined); // no hay marcas negativas
});

test('unidades: marcas de uno en uno', () => {
  const ud = rulerConfig('ud');
  assert.equal(valueAfterDrag(2, -56, ud), 3);
  assert.deepEqual(ticksAround(2, 300, ud).filter((t) => t.major).map((t) => t.label), ['0', '1', '2', '3', '4', '5']); // el 5 asoma justo por el borde
});

test('escribir a mano', () => {
  assert.equal(parseTyped('137', g), 137);
  assert.equal(parseTyped('137,5 g', g), 137.5);
  assert.equal(parseTyped('abc', g), null);
  assert.equal(parseTyped('', g), null);
  assert.equal(parseTyped('99999', g), 20000);
  assert.equal(formatValue(137.5, 'g'), '137,5 g');
  assert.equal(formatValue(300, 'ml'), '300 ml');
});
