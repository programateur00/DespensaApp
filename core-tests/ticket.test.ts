import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOCK_TICKET } from '../src/data/mockTicket';
import { ticketIdOf, ticketToPantryItems } from '../src/services/ticketToPantry';
import { createDismissedSet, InMemoryDismissedStorage } from '../src/core/dismissed';

test('el ticket de ejemplo se convierte en una línea de despensa por producto, con ids únicos y estables', () => {
  const a = ticketToPantryItems(MOCK_TICKET);
  const b = ticketToPantryItems(MOCK_TICKET);
  assert.equal(a.length, MOCK_TICKET.items.length);
  assert.equal(new Set(a.map((i) => i.id)).size, a.length);
  assert.deepEqual(a.map((i) => i.id), b.map((i) => i.id));
  assert.ok(a.every((i) => i.ticketId === ticketIdOf(MOCK_TICKET) && i.purchasedAt === '2026-01-15'));
  assert.ok(a.every((i) => i.product === undefined)); // aún sin enlazar con ningún código
});

test('peso variable → kg con decimales; multiplicador → unidades', () => {
  const items = ticketToPantryItems(MOCK_TICKET);
  const pan = items.find((i) => i.name === 'PIT SENCER')!;
  assert.equal(pan.unit, 'kg');
  assert.equal(pan.quantity, 0.893);
  const ous = items.find((i) => i.name === 'OUS 12L')!;
  assert.equal(ous.unit, 'unidad');
  assert.equal(ous.quantity, 4);
});

test('dos tickets distintos no comparten id', () => {
  assert.notEqual(ticketIdOf(MOCK_TICKET), ticketIdOf({ ...MOCK_TICKET, fecha: '2026-09-02' }));
  assert.notEqual(ticketIdOf(MOCK_TICKET), ticketIdOf({ ...MOCK_TICKET, total: 10 }));
});

test('descartados: se guardan, se recuperan al reabrir y se pueden volver a mostrar', async () => {
  const storage = new InMemoryDismissedStorage();
  const first = createDismissedSet(storage);
  await first.load();
  await first.add('t1');
  await first.add('t1'); // repetido: sin duplicar
  assert.deepEqual(storage.ids, ['t1']);

  const second = createDismissedSet(storage);
  await second.load();
  assert.equal(second.has('t1'), true);
  await second.remove('t1');
  assert.deepEqual(storage.ids, []);
  assert.equal(second.has('t1'), false);
});

test('descartar antes de terminar de cargar no pisa lo ya guardado', async () => {
  const storage = new InMemoryDismissedStorage(['viejo']);
  const set = createDismissedSet(storage);
  const loading = set.load();
  const adding = set.add('nuevo');
  await loading;
  await adding;
  await set.flush();
  assert.deepEqual([...storage.ids].sort(), ['nuevo', 'viejo']);
});
