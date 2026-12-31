import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOCK_TICKET } from '../src/data/mockTicket';
import { linkCandidates, planPantryLinks, unlinkedLines } from '../src/core/pantryLink';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { Product } from '../src/core/types';
import { ticketToPantryItems } from '../src/services/ticketToPantry';

const prod = (id: string, name: string, brand: string | null = null): Product => ({
  id, barcode: id, name, brand, basis: 'g', packageSize: 500,
  macros100g: { kcal: 100, protein: 1, fat: 1, carbs: 1, saturatedFat: null, sugars: null, fiber: null, salt: null },
  servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '',
});

async function withTicket() {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts(ticketToPantryItems(MOCK_TICKET));
  return pantry;
}

test('el producto escaneado se enlaza con su línea del ticket en catalán', async () => {
  const pantry = await withTicket();
  const items = pantry.getItems();
  const cases: [Product, string][] = [
    [prod('1', 'Leche semidesnatada', 'Hacendado'), 'PACK LLET SEMI'],
    [prod('2', 'Huevos camperos clase L', 'Lidl'), 'OUS 12L'],
    [prod('3', 'Macarrones nº 6', 'Pastas Gallo'), 'MACARRÓ Nº6'],
    [prod('4', 'Tomate frito', 'Solís'), 'TOMÀQUET FREGIT'],
    [prod('5', 'Aceite de girasol', 'Coosur'), 'OLI DE GIRA-SOL'],
    [prod('6', 'Croissants de chocolate', 'Lidl'), 'CROISSANTS AMB CACAU'],
    [prod('7', 'Pechuga entera de pollo', null), 'PIT SENCER'],
  ];
  for (const [p, line] of cases) {
    const c = linkCandidates(p, items);
    assert.deepEqual(c.map((i) => i.name), [line], p.name);
  }
});

test('lo que no se parece a ninguna línea no se enlaza, y una línea no responde por un producto más general', async () => {
  const pantry = await withTicket();
  const items = pantry.getItems();
  assert.deepEqual(linkCandidates(prod('9', 'Yogur natural'), items), []);
  assert.deepEqual(linkCandidates(prod('9', 'Cacahuetes salados'), items), []);
  const plan = planPantryLinks([prod('9', 'Yogur natural')], items);
  assert.deepEqual(plan, [{ kind: 'new' }]);
});

test('varias líneas posibles → pregunta; con la elección, enlaza; «nuevo» la ignora', async () => {
  const pantry = await withTicket();
  const items = pantry.getItems();
  const queso = prod('Q', 'Queso Burgos', 'Hacendado');
  const [p] = planPantryLinks([queso], items);
  assert.equal(p!.kind, 'choose');
  if (p!.kind !== 'choose') return;
  assert.ok(p!.options.length >= 2);
  assert.ok(p!.options.every((o) => o.name.startsWith('FORMATGE BURGOS')));

  const pick = p!.options[1]!;
  const [q] = planPantryLinks([queso], items, { Q: pick.id });
  assert.deepEqual(q, { kind: 'link', item: pick });
  const [r] = planPantryLinks([queso], items, { Q: 'new' });
  assert.deepEqual(r, { kind: 'new' });
});

test('cada línea se usa una sola vez; las elegidas a mano no se las quita otro producto', async () => {
  const pantry = await withTicket();
  const items = pantry.getItems();
  const a = prod('A', 'Leche semidesnatada');
  const b = prod('B', 'Leche semidesnatada sin lactosa');
  const [pa, pb] = planPantryLinks([a, b], items);
  assert.equal(pa!.kind, 'link');
  assert.equal(pb!.kind, 'new'); // la única línea de leche ya es de A
  // si el usuario eligió la línea de leche para B, A se queda sin ella
  const llet = items.find((i) => i.name === 'PACK LLET SEMI')!;
  const [qa, qb] = planPantryLinks([a, b], items, { B: llet.id });
  assert.equal(qa!.kind, 'new');
  assert.deepEqual(qb, { kind: 'link', item: llet });
});

test('si ya hay una línea con este producto, no se enlaza otra: se suma a esa', async () => {
  const pantry = await withTicket();
  const leche = prod('1', 'Leche semidesnatada');
  pantry.setProduct(pantry.getItems().find((i) => i.name === 'PACK LLET SEMI')!.id, leche);
  const [p] = planPantryLinks([leche], pantry.getItems());
  assert.deepEqual(p, { kind: 'new' });
});

test('unlinkedLines: las del ticket sin macros', async () => {
  const pantry = await withTicket();
  const total = pantry.getItems().length;
  assert.equal(unlinkedLines(pantry.getItems()).length, total);
  const first = pantry.getItems()[0]!;
  pantry.setProduct(first.id, prod('1', 'Lo que sea'));
  assert.equal(unlinkedLines(pantry.getItems()).length, total - 1);
});
