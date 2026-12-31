import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gs1CheckDigit, normalizeBarcode } from '../src/core/barcode';

test('acepta EAN-13 válido (Nutella)', () => {
  assert.equal(normalizeBarcode('3017620422003'), '3017620422003');
});

test('acepta EAN-8 válido', () => {
  const body = '9638507';
  const code = body + gs1CheckDigit(body);
  assert.equal(normalizeBarcode(code), code);
});

test('UPC-A (12 dígitos) se convierte a EAN-13 con cero inicial', () => {
  const body = '03600029145';
  const upc = body + gs1CheckDigit(body);
  assert.equal(normalizeBarcode(upc), '0' + upc);
});

test('rechaza dígito de control incorrecto', () => {
  assert.equal(normalizeBarcode('3017620422004'), null);
});

test('rechaza longitudes inválidas y texto', () => {
  assert.equal(normalizeBarcode('12345'), null);
  assert.equal(normalizeBarcode('hola'), null);
  assert.equal(normalizeBarcode(''), null);
});

test('ignora espacios y guiones', () => {
  assert.equal(normalizeBarcode('3017 6204-22003'), '3017620422003');
});
