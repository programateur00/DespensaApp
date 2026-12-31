import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPantry, InMemoryPantryStorage, PantryStorage } from '../src/core/pantry';
import { Product, emptyMacros } from '../src/core/types';

const prod = (id: string, name = id): Product => ({
  id,
  barcode: id,
  name,
  brand: null,
  basis: 'g',
  packageSize: 200,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 5, fat: 2, carbs: 10 },
  servingSize: null,
  source: 'openfoodfacts',
  complete: true,
  learnedAt: '2026-01-01',
});

test('añadir productos repetidos suma cantidad en una sola línea', async () => {
  const storage = new InMemoryPantryStorage();
  const pantry = createPantry(storage, () => 5);
  await pantry.load();
  await pantry.add([prod('A'), prod('B'), prod('A')]);
  const items = pantry.getItems();
  assert.equal(items.length, 2);
  assert.equal(items.find((i) => i.id === 'A')!.quantity, 2);
  assert.equal(storage.items.length, 2); // guardado
});

test('borrar una línea la quita de la lista y del almacenamiento; deshacer la devuelve', async () => {
  const storage = new InMemoryPantryStorage();
  const pantry = createPantry(storage, () => 5);
  await pantry.load();
  await pantry.add([prod('A'), prod('B')]);
  const removed = pantry.remove('A');
  assert.equal(removed?.id, 'A');
  await pantry.flush();
  assert.deepEqual(pantry.getItems().map((i) => i.id), ['B']);
  assert.deepEqual(storage.items.map((i) => i.id), ['B']);

  pantry.restore(removed!);
  await pantry.flush();
  assert.deepEqual(pantry.getItems().map((i) => i.id).sort(), ['A', 'B']);
  assert.equal(storage.items.length, 2);
});

test('borrar algo que no existe no hace nada', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  assert.equal(pantry.remove('nope'), null);
});

test('cantidad: cambiar, y llegar a 0 borra la línea', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.add([prod('A')]);
  pantry.setQuantity('A', 3);
  assert.equal(pantry.getItems()[0]!.quantity, 3);
  pantry.setQuantity('A', 0);
  assert.equal(pantry.getItems().length, 0);
});

test('vaciar devuelve lo que había (para deshacer) y deja la despensa vacía y guardada', async () => {
  const storage = new InMemoryPantryStorage();
  const pantry = createPantry(storage);
  await pantry.load();
  await pantry.add([prod('A'), prod('B')]);
  const old = pantry.clear();
  await pantry.flush();
  assert.equal(old.length, 2);
  assert.equal(pantry.getItems().length, 0);
  assert.equal(storage.items.length, 0);
});

test('lo guardado se recupera al abrir de nuevo', async () => {
  const storage = new InMemoryPantryStorage();
  const first = createPantry(storage);
  await first.load();
  await first.add([prod('A')]);
  await first.flush();

  const second = createPantry(storage);
  await second.load();
  assert.equal(second.getItems()[0]!.id, 'A');
});

test('dos borrados seguidos no se pisan al guardar', async () => {
  const storage = new InMemoryPantryStorage();
  const slow: PantryStorage = {
    load: () => storage.load(),
    save: async (items) => {
      await new Promise((r) => setTimeout(r, items.length === 2 ? 20 : 0)); // la primera escritura tarda más
      await storage.save(items);
    },
  };
  const pantry = createPantry(slow);
  await pantry.load();
  await pantry.add([prod('A'), prod('B'), prod('C')]);
  await pantry.flush();
  pantry.remove('A');
  pantry.remove('B');
  await pantry.flush();
  assert.deepEqual(storage.items.map((i) => i.id), ['C']);
});

test('un cambio hecho mientras aún carga no se pierde ni pisa lo guardado', async () => {
  const storage = new InMemoryPantryStorage([{ id: 'OLD', name: 'OLD', unit: 'unidad', product: prod('OLD'), quantity: 1, addedAt: 1 }]);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const lazy: PantryStorage = {
    load: async () => {
      await gate;
      return storage.load();
    },
    save: (items) => storage.save(items),
  };
  const pantry = createPantry(lazy);
  const loading = pantry.load();
  const adding = pantry.add([prod('NEW')]);
  release();
  await loading;
  await adding;
  await pantry.flush();
  assert.deepEqual(storage.items.map((i) => i.id).sort(), ['NEW', 'OLD']);
});

test('notifica a los suscriptores en cada cambio con una referencia nueva', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  let calls = 0;
  const before = pantry.getItems();
  pantry.subscribe(() => calls++);
  await pantry.add([prod('A')]);
  assert.ok(calls >= 1);
  assert.notEqual(pantry.getItems(), before);
});

import { PantryDraft } from '../src/core/pantry';

const line = (id: string, ticketId?: string, unit: PantryDraft['unit'] = 'unidad'): PantryDraft => ({
  id,
  name: `línea ${id}`,
  quantity: 1,
  unit,
  ticketId,
  purchasedAt: '2026-09-01',
});

test('añadir líneas de ticket es idempotente: el mismo ticket dos veces no duplica', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts([line('t1-0', 't1'), line('t1-1', 't1')]);
  await pantry.addDrafts([line('t1-0', 't1'), line('t1-1', 't1')]);
  assert.equal(pantry.getItems().length, 2);
  assert.equal(pantry.hasTicket('t1'), true);
  assert.equal(pantry.hasTicket('otro'), false);
});

test('quitar un ticket borra solo sus líneas, deja lo escaneado, y se puede deshacer', async () => {
  const storage = new InMemoryPantryStorage();
  const pantry = createPantry(storage);
  await pantry.load();
  await pantry.addDrafts([line('t1-0', 't1'), line('t1-1', 't1'), line('t2-0', 't2')]);
  await pantry.add([prod('SCAN')]);

  const removed = pantry.removeByTicket('t1');
  await pantry.flush();
  assert.equal(removed.length, 2);
  assert.deepEqual(pantry.getItems().map((i) => i.id).sort(), ['SCAN', 't2-0']);
  assert.deepEqual(storage.items.map((i) => i.id).sort(), ['SCAN', 't2-0']);
  assert.equal(pantry.hasTicket('t1'), false);
  assert.deepEqual(pantry.removeByTicket('t1'), []); // ya no queda nada

  pantry.restoreMany(removed);
  await pantry.flush();
  assert.equal(pantry.getItems().length, 4);
  assert.equal(pantry.hasTicket('t1'), true);
  // y tras quitarlo se puede volver a añadir limpio
  pantry.removeByTicket('t1');
  await pantry.addDrafts([line('t1-0', 't1')]);
  assert.equal(pantry.getItems().filter((i) => i.ticketId === 't1').length, 1);
});

test('el peso y las unidades admiten decimales (queda 0,75 de un envase tras comer un cuarto)', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts([line('kg', 't1', 'kg'), line('u', 't1', 'unidad')]);
  pantry.setQuantity('kg', 0.893);
  pantry.setQuantity('u', 2.7);
  assert.equal(pantry.getItems().find((i) => i.id === 'kg')!.quantity, 0.893);
  assert.equal(pantry.getItems().find((i) => i.id === 'u')!.quantity, 2.7);
  pantry.setQuantity('u', 0.75); // antes se truncaba a 0 y quedaba una línea fantasma
  assert.equal(pantry.getItems().find((i) => i.id === 'u')!.quantity, 0.75);
  pantry.setQuantity('u', 0.0001);
  assert.equal(pantry.getItems().some((i) => i.id === 'u'), false);
});

test('borrar dos comidas del mismo producto devuelve todo el stock, en cualquier orden', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const pantry = createPantry(new InMemoryPantryStorage());
    await pantry.load();
    await pantry.addDrafts([line('u', 't1', 'unidad')]); // 1 unidad
    const tokens = [pantry.consume('u', 0.25)!, pantry.consume('u', 0.75)!]; // la segunda agota la línea
    assert.equal(pantry.getItems().length, 0);
    pantry.unconsume(tokens[order[0]!]!);
    pantry.unconsume(tokens[order[1]!]!);
    assert.equal(pantry.getItems().length, 1);
    assert.equal(pantry.getItems()[0]!.quantity, 1);
  }
});

test('al cargar se descartan líneas rotas (sin id o con cantidad no válida)', async () => {
  const storage = new InMemoryPantryStorage([
    { id: 'ok', name: 'Bien', quantity: 1, unit: 'unidad', addedAt: 1 },
    { id: 'nan', name: 'Rota', quantity: Number.NaN, unit: 'unidad', addedAt: 1 },
    { name: 'Sin id', quantity: 1, unit: 'unidad', addedAt: 1 } as any,
    null as any,
  ]);
  const pantry = createPantry(storage);
  await pantry.load();
  assert.deepEqual(pantry.getItems().map((i) => i.id), ['ok']);
});

test('volver a escanear un producto ya enlazado a una línea del ticket suma a esa línea, no crea otra', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts([{ id: 't1-0', name: 'IOGURT GREC', quantity: 2, unit: 'unidad', ticketId: 't1' }]);
  const p = prod('8400000000017', 'Yogur griego');
  pantry.setProduct('t1-0', p);
  await pantry.add([p]);
  assert.equal(pantry.getItems().length, 1);
  assert.equal(pantry.getItems()[0]!.quantity, 3);
});
