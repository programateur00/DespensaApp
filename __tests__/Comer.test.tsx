import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createFoodLog, InMemoryFoodLogStorage } from '../src/core/foodLog';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { InMemoryProductStore } from '../src/core/store';
import { emptyMacros, Product } from '../src/core/types';
import { ComerScreen } from '../src/screens/ComerScreen';
import { DespensaScreen } from '../src/screens/DespensaScreen';
import type { MacroTargets } from '../src/core/profile';

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()!.unmount();
  });
});

const flush = () => new Promise<void>(res => setTimeout(res, 0));
const flat = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flat).join('');
  return flat(node.children);
};
const text = (r: ReactTestRenderer.ReactTestRenderer) => flat(r.toJSON());
const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
const find = (r: ReactTestRenderer.ReactTestRenderer, id: string, prop: string) => {
  const el = r.root.findAll(n => n.props.testID === id && typeof n.props[prop] === 'function')[0];
  if (!el) throw new Error(`No existe ${id}`);
  return el;
};
const press = async (r: ReactTestRenderer.ReactTestRenderer, id: string) => {
  const el = find(r, id, 'onPress');
  await act(async () => {
    el.props.onPress();
    await flush();
  });
};
const type = async (r: ReactTestRenderer.ReactTestRenderer, id: string, value: string) => {
  const el = find(r, id, 'onChangeText');
  await act(async () => {
    el.props.onChangeText(value);
    await flush();
  });
};

const yogur: Product = {
  id: '111',
  barcode: '111',
  name: 'Yogur griego natural',
  brand: 'Milbona',
  basis: 'g',
  packageSize: 500,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 },
  servingSize: null,
  source: 'openfoodfacts',
  complete: true,
  learnedAt: '2026-01-01',
};

async function setup(opts: { inPantry?: boolean; known?: Product[]; usePantry?: boolean; goals?: MacroTargets } = {}) {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  if (opts.inPantry) await pantry.add([yogur, yogur]); // 2 envases
  const store = new InMemoryProductStore();
  for (const p of opts.known ?? []) await store.put(p);
  const foodLog = createFoodLog(new InMemoryFoodLogStorage());
  await foodLog.load();
  const goScan = jest.fn();
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<ComerScreen pantry={pantry} store={store} foodLog={foodLog} active usePantry={opts.usePantry} goals={opts.goals} onGoScan={goScan} />);
    await flush();
  });
  mounted.push(r);
  return { r, pantry, store, foodLog, goScan };
}

test('"100 g de yogur griego": reconoce el yogur de la despensa, muestra macros, registra y descuenta', async () => {
  const { r, pantry, foodLog } = await setup({ inPantry: true, known: [yogur] });
  await type(r, 'input-meal', '100 g de yogur griego');
  await press(r, 'btn-analyze');

  expect(has(r, 'entry-0-ready')).toBe(true);
  expect(text(r)).toContain('Yogur griego natural');
  expect(flat(r.root.findByProps({ testID: 'entry-0-macros' }).children)).toContain('100kcal');
  // la barra fija de arriba enseña lo que está por registrar antes de confirmar
  expect(flat(r.root.findByProps({ testID: 'today-bar-kcal' }).children)).toBe('0 kcal');
  expect(flat(r.root.findByProps({ testID: 'today-bar-pending' }).children)).toContain('+ 100 kcal por registrar');
  expect(text(r)).toContain('de tu despensa');

  await press(r, 'btn-confirm-meal');
  expect(pantry.getItems()[0]!.quantity).toBe(1.8); // 2 envases − 100 g de 500 g
  expect(foodLog.getEntries()).toHaveLength(1);
  expect(text(r)).toContain('Registrado');
  expect(r.root.findByProps({ testID: 'today-totals' })).toBeTruthy();
  expect(flat(r.root.findByProps({ testID: 'today-kcal' }).children)).toBe('100');
  expect(flat(r.root.findByProps({ testID: 'today-bar-kcal' }).children)).toBe('100 kcal'); // y pasa a «Hoy»
  expect(has(r, 'today-bar-pending')).toBe(false);
  expect((r.root.findByProps({ testID: 'input-meal' }).props.value as string)).toBe(''); // todo resuelto → se limpia
});

test('borrar un registro devuelve el stock a la despensa', async () => {
  const { r, pantry, foodLog } = await setup({ inPantry: true, known: [yogur] });
  await type(r, 'input-meal', '250 g de yogur griego');
  await press(r, 'btn-analyze');
  await press(r, 'btn-confirm-meal');
  expect(pantry.getItems()[0]!.quantity).toBe(1.5);
  await press(r, `btn-del-log-${foodLog.getEntries()[0]!.id}`);
  expect(pantry.getItems()[0]!.quantity).toBe(2);
  expect(foodLog.getEntries()).toHaveLength(0);
  expect(has(r, 'log-empty')).toBe(true);
});

test('escaneado pero fuera de la despensa: cuenta macros y avisa de que no descuenta', async () => {
  const { r, pantry } = await setup({ known: [yogur] });
  await type(r, 'input-meal', '100 g de yogur griego');
  await press(r, 'btn-analyze');
  expect(has(r, 'entry-0-ready')).toBe(true);
  expect(text(r)).toContain('no se descuenta nada');
  await press(r, 'btn-confirm-meal');
  expect(pantry.getItems()).toHaveLength(0);
});

test('lo que no conozco pide escanear, y al volver (con el producto ya aprendido) se resuelve', async () => {
  const { r, store, goScan } = await setup();
  await type(r, 'input-meal', '100 g de yogur griego');
  await press(r, 'btn-analyze');
  expect(text(r)).toContain('No tengo');
  expect(find(r, 'btn-confirm-meal', 'onPress').props.disabled).toBe(true);

  await press(r, 'btn-scan-0');
  expect(goScan).toHaveBeenCalled();

  await store.put(yogur); // como si se hubiera escaneado
  await press(r, 'btn-recheck');
  expect(has(r, 'entry-0-ready')).toBe(true);
});

test('línea de ticket sin macros: avisa de que falta escanear', async () => {
  const { r, pantry } = await setup();
  await act(async () => {
    await pantry.addDrafts([{ id: 't1', name: 'YOGUR GRIEGO', quantity: 4, unit: 'unidad', ticketId: 'T' }]);
  });
  await type(r, 'input-meal', '1 yogur griego');
  await press(r, 'btn-analyze');
  expect(text(r)).toContain('aún no tiene macros');
});

test('unidades sin peso conocido: pregunta una vez, lo guarda y calcula', async () => {
  const { r, store, pantry } = await setup({ inPantry: true, known: [yogur] });
  await type(r, 'input-meal', 'dos yogures griegos');
  await press(r, 'btn-analyze');
  expect(text(r)).toContain('¿Cuánto pesa una unidad');

  await press(r, 'btn-weight-0'); // se abre la regla: 100 g de partida
  await press(r, 'unit-sheet-nudge10');
  await press(r, 'unit-sheet-nudge10');
  for (let n = 0; n < 5; n++) await press(r, 'unit-sheet-nudge1');
  await press(r, 'unit-sheet-done');
  expect(has(r, 'entry-0-ready')).toBe(true);
  expect(text(r)).toContain('250 g'); // 2 × 125
  expect((await store.getByBarcode('111'))!.servingSize).toBe(125); // aprendido
  expect(pantry.getItems()[0]!.product!.servingSize).toBe(125);
});

test('varios productos posibles: pregunta cuál y respeta la elección', async () => {
  const entera: Product = { ...yogur, id: '1', name: 'Leche entera', brand: null, macros100g: { ...emptyMacros(), kcal: 64, protein: 3, fat: 3.6, carbs: 4.8 } };
  const desnatada: Product = { ...entera, id: '2', name: 'Leche desnatada', macros100g: { ...emptyMacros(), kcal: 35, protein: 3.3, fat: 0.1, carbs: 4.9 } };
  const { r } = await setup({ known: [entera, desnatada] });
  await type(r, 'input-meal', '200 ml de leche');
  await press(r, 'btn-analyze');
  expect(text(r)).toContain('¿Cuál de estos es?');
  await press(r, 'opt-0-s:2');
  expect(flat(r.root.findByProps({ testID: 'entry-0-macros' }).children)).toContain('70kcal'); // 35 × 2
});

test('buscador manual: elige un producto con otro nombre', async () => {
  const skyr: Product = { ...yogur, id: '9', name: 'Skyr natural', brand: null };
  const { r } = await setup({ known: [skyr] });
  await type(r, 'input-meal', '100 g de yogur griego');
  await press(r, 'btn-analyze');
  await press(r, 'btn-change-0');
  await type(r, 'input-picker', 'skyr');
  await press(r, 'pick-s:9');
  expect(text(r)).toContain('Skyr natural');
  expect(has(r, 'entry-0-ready')).toBe(true);
});

test('texto que no es comida: mensaje claro', async () => {
  const { r } = await setup();
  await type(r, 'input-meal', 'he comido');
  await press(r, 'btn-analyze');
  expect(text(r)).toContain('No he entendido');
});

test('quitar una línea del análisis', async () => {
  const { r } = await setup({ known: [yogur] });
  await type(r, 'input-meal', '100 g de yogur griego y una manzana');
  await press(r, 'btn-analyze');
  expect(has(r, 'entry-1')).toBe(true);
  await press(r, 'btn-drop-1');
  expect(has(r, 'entry-1')).toBe(false);
  expect(has(r, 'entry-0-ready')).toBe(true);
});

async function mountDespensa(pantry: ReturnType<typeof createPantry>, store: InMemoryProductStore) {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<DespensaScreen pantry={pantry} store={store} />);
    await flush();
  });
  mounted.push(r);
  return r;
}

test('Despensa: al pulsar un producto se ve su ficha con macros y se puede corregir nombre y tipo', async () => {
  const sinNombre: Product = { ...yogur, name: 'Producto sin nombre', basis: 'g' };
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.add([sinNombre]);
  const store = new InMemoryProductStore();
  await store.put(sinNombre);
  const r = await mountDespensa(pantry, store);

  await press(r, 'pantry-item-111');
  expect(has(r, 'product-sheet')).toBe(true);
  expect((r.root.findByProps({ testID: 'sheet-kcal' }).props.value as string)).toBe('100'); // se ven los macros
  expect((r.root.findByProps({ testID: 'sheet-protein' }).props.value as string)).toBe('10');

  await type(r, 'sheet-name', 'Leche entera');
  await press(r, 'basis-ml'); // es un líquido
  await press(r, 'sheet-save');

  const item = pantry.getItems()[0]!;
  expect(item.name).toBe('Leche entera');
  expect(item.product!.basis).toBe('ml');
  const learned = (await store.getByBarcode('111'))!;
  expect(learned.name).toBe('Leche entera');
  expect(learned.basis).toBe('ml');
  expect(text(r).replace(/\u00A0/g, ' ')).toContain('kcal/100 ml'); // la lista ya lo muestra en ml
});

test('ficha: corregir macros y validar que no falte ninguno de los cuatro principales', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.add([yogur]);
  const store = new InMemoryProductStore();
  const r = await mountDespensa(pantry, store);
  await press(r, 'pantry-item-111');
  await type(r, 'sheet-kcal', '');
  await press(r, 'sheet-save');
  expect(has(r, 'sheet-error')).toBe(true);
  expect(pantry.getItems()[0]!.product!.macros100g.kcal).toBe(100); // no se guardó nada

  await type(r, 'sheet-kcal', '120,5');
  await press(r, 'sheet-save');
  const p = pantry.getItems()[0]!.product!;
  expect(p.macros100g.kcal).toBe(120.5);
  expect(p.source).toBe('manual'); // ya no son los de OpenFoodFacts
});

test('línea de ticket sin macros: se rellenan a mano desde la ficha y queda enlazada', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts([{ id: 't1', name: 'Leche semidesnatada', quantity: 6, unit: 'unidad', ticketId: 'T' }]);
  const store = new InMemoryProductStore();
  const r = await mountDespensa(pantry, store);
  await press(r, 'pantry-item-t1');
  expect(text(r)).toContain('Sin macros todavía');
  // como se llama "Leche…", la ficha propone líquido
  await type(r, 'sheet-kcal', '46');
  await type(r, 'sheet-protein', '3,3');
  await type(r, 'sheet-fat', '1,6');
  await type(r, 'sheet-carbs', '4,8');
  await press(r, 'sheet-save');
  const item = pantry.getItems()[0]!;
  expect(item.product?.basis).toBe('ml');
  expect(item.product?.macros100g.protein).toBe(3.3);
  expect(item.product?.source).toBe('manual');
  expect((await store.list!()).length).toBe(1);
  expect(item.quantity).toBe(6);
});

test('borrar desde la ficha', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.add([yogur]);
  const r = await mountDespensa(pantry, new InMemoryProductStore());
  await press(r, 'pantry-item-111');
  await press(r, 'sheet-delete');
  expect(pantry.getItems()).toHaveLength(0);
});

test('sin despensa: usa el producto escaneado, cuenta macros y no toca ni menciona la despensa', async () => {
  const { r, pantry, foodLog } = await setup({ inPantry: true, known: [yogur], usePantry: false });
  await type(r, 'input-meal', '100 g de yogur griego');
  await press(r, 'btn-analyze');
  expect(has(r, 'entry-0-ready')).toBe(true);
  expect(flat(r.root.findByProps({ testID: 'entry-0-macros' }).children)).toContain('100kcal');
  expect(text(r)).not.toContain('despensa');
  await press(r, 'btn-confirm-meal');
  expect(foodLog.getEntries()).toHaveLength(1);
  expect(pantry.getItems()[0]!.quantity).toBe(2); // el stock que hubiera queda intacto
});

test('"Hoy" marca la franja objetivo de calorías y macros: falta, dentro o te pasas', async () => {
  const goals: MacroTargets = { kcal: { min: 140, max: 160 }, protein: { min: 8, max: 9 }, fat: { min: 60, max: 70 }, carbs: { min: 5, max: 6 } };
  const { r } = await setup({ inPantry: true, known: [yogur], goals });
  const left = (id: string) => flat(r.root.findByProps({ testID: `${id}-left` }).children);
  expect(left('goal-kcal')).toBe('Faltan 140 kcal'); // vacío: hasta llegar al mínimo de la franja
  expect(left('goal-protein')).toBe('Faltan 8 g');

  await type(r, 'input-meal', '100 g de yogur griego');
  await press(r, 'btn-analyze');
  expect(left('goal-kcal')).toBe('Faltan 140 kcal'); // lo analizado aún no cuenta: solo se ve en claro
  expect(r.root.findByProps({ testID: 'goal-kcal-bar' }).props.accessibilityValue).toEqual({ min: 0, max: 160, now: 0 });

  await press(r, 'btn-confirm-meal');
  expect(left('goal-kcal')).toBe('Faltan 40 kcal'); // 100 de un mínimo de 140
  expect(r.root.findByProps({ testID: 'goal-kcal-bar' }).props.accessibilityValue).toEqual({ min: 0, max: 160, now: 100 });
  expect(left('goal-fat')).toBe('Faltan 58 g'); // 2 g, mínimo 60
  expect(left('goal-carbs')).toBe('En tu objetivo'); // 5 g dentro de 5–6
  expect(left('goal-protein')).toBe('Te pasas 1 g'); // 10 g, máximo 9
  expect(has(r, 'today-bar-goal')).toBe(true);
});
