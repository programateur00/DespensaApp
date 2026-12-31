import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aisleOf, AISLES, AISLE_ORDER } from '../src/core/aisle';

const cases: [string, string | null, string][] = [
  ['Yogur griego natural', null, 'lacteos'],
  ['Leche semidesnatada', null, 'lacteos'],
  ['Huevos camperos L', null, 'lacteos'],
  ['Queso fresco batido', null, 'lacteos'],
  ['Plátano de Canarias', null, 'fruta'],
  ['Tomate frito', null, 'despensa'],
  ['Tomates pera', null, 'fruta'],
  ['Patatas fritas onduladas', null, 'dulces'],
  ['Patatas', null, 'fruta'],
  ['Pechuga de pollo', null, 'carne'],
  ['Atún en aceite de oliva', null, 'despensa'],
  ['Atún claro en lata', null, 'despensa'],
  ['Filetes de atún fresco', null, 'carne'],
  ['Salmón ahumado', null, 'carne'],
  ['Pan de molde integral', null, 'pan'],
  ['Pan rallado', null, 'despensa'],
  ['Avena en copos', null, 'pan'],
  ['Agua mineral', null, 'bebidas'],
  ['Zumo de naranja', null, 'bebidas'],
  ['Cerveza rubia', null, 'bebidas'],
  ['Chocolate con leche', null, 'dulces'],
  ['Galletas María', null, 'dulces'],
  ['Arroz redondo', null, 'despensa'],
  ['Espaguetis', null, 'despensa'],
  ['Aceite de oliva virgen extra', null, 'despensa'],
  ['Lentejas pardinas', null, 'despensa'],
  ['Papel higiénico', null, 'hogar'],
  ['Detergente líquido', null, 'hogar'],
  ['Gel de ducha', null, 'hogar'],
  ['Cosa rara 123', null, 'otros'],
  ['Producto sin nombre', null, 'otros'],
  ['Yogur de piña', null, 'lacteos'],
];

for (const [name, cats, expected] of cases) {
  test(`pasillo: ${name} → ${expected}`, () => {
    assert.equal(aisleOf(name, cats), expected);
  });
}

test('usa las categorías de OpenFoodFacts cuando el nombre no dice nada', () => {
  assert.equal(aisleOf('Producto Hacendado', 'en:dairies, en:fermented-milk-products, en:yogurts'), 'lacteos');
  assert.equal(aisleOf('Producto sin nombre', 'en:beverages, en:waters'), 'bebidas');
  assert.equal(aisleOf('Producto Lidl', ['es:Carnes', 'es:Pollo']), 'carne');
});

test('el nombre pesa más que las categorías', () => {
  assert.equal(aisleOf('Yogur con cereales', 'en:breakfast-cereals'), 'lacteos');
});

test('cada pasillo tiene metadatos y orden', () => {
  for (const id of AISLE_ORDER) {
    assert.ok(AISLES[id].label);
    assert.match(AISLES[id].color, /^#[0-9A-F]{6}$/i);
  }
  assert.equal(new Set(AISLE_ORDER).size, Object.keys(AISLES).length);
});

const catalan: [string, string][] = [
  ['PAPER CUINA 3 CAPES', 'hogar'],
  ['CROISSANTS AMB CACAU', 'pan'],
  ['PACK LLET SEMI', 'lacteos'],
  ['MACARRÓ Nº6', 'despensa'],
  ['MONGETES TENDRES', 'fruta'],
  ['OLI DE GIRA-SOL', 'despensa'],
  ['SPAGHETTI', 'despensa'],
  ['FORMATGE BURGOS 0%', 'lacteos'],
  ['FORMATGE BURGOS', 'lacteos'],
  ['CORNET VAINILLA XOCO', 'dulces'],
  ['CORNET SOFT', 'dulces'],
  ['BURGER MEAT PORC', 'carne'],
  ['PIT SENCER', 'carne'],
  ['NABIU 500 g', 'fruta'],
  ['OUS 12L', 'lacteos'],
];
for (const [name, expected] of catalan) {
  test(`pasillo (ticket en catalán): ${name} → ${expected}`, () => {
    assert.equal(aisleOf(name), expected);
  });
}
