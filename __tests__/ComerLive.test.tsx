import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createFoodLog, InMemoryFoodLogStorage } from '../src/core/foodLog';
import { createOffClient } from '../src/core/openfoodfacts';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { createRecipes, InMemoryRecipeStorage } from '../src/core/recipes';
import { InMemoryProductStore } from '../src/core/store';
import { emptyMacros, Product } from '../src/core/types';
import { createVoiceInput, PermissionResult, VoiceEvent, VoiceNative } from '../src/core/voice';
import { ComerScreen } from '../src/screens/ComerScreen';
import { MOCK_TICKET } from '../src/data/mockTicket';
import { ticketToPantryItems } from '../src/services/ticketToPantry';

const g = globalThis as any;
const A = '3017620422003'; // código válido
const TABLE_TEXT = `Por 100 g
Valor energético 1046 kJ / 250 kcal
Grasas 12 g
Hidratos de carbono 28 g
Proteínas 7,5 g
Sal 1,1 g`;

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
const scan = async (code: string) => {
  await act(async () => {
    g.__scanHandler([{ value: code, type: 'ean-13' }]);
    await flush();
  });
};
const entryText = (r: ReactTestRenderer.ReactTestRenderer, i: number) => flat(r.root.findByProps({ testID: `entry-${i}` }).children);

const yogur: Product = {
  id: '111', barcode: '111', name: 'Yogur griego natural', brand: 'Milbona', basis: 'g', packageSize: 500,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 },
  servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '2026-01-01',
};

const offProduct = (name: string) => ({
  status: 1,
  product: {
    product_name: name,
    quantity: '500 g',
    nutriments: { 'energy-kcal_100g': 97, proteins_100g: 9, fat_100g: 5, carbohydrates_100g: 4 },
  },
});

function fakeNative(opts: { available?: boolean; permission?: PermissionResult } = {}) {
  const listeners = new Set<(e: VoiceEvent) => void>();
  const calls: string[] = [];
  const native: VoiceNative = {
    isAvailable: async () => opts.available ?? true,
    ensurePermission: async () => opts.permission ?? 'granted',
    start: async l => {
      calls.push(`start:${l}`);
    },
    stop: () => {
      calls.push('stop');
    },
    cancel: () => {
      calls.push('cancel');
    },
    subscribe: l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { native, calls, emit: async (e: VoiceEvent) => act(async () => { listeners.forEach(l => l(e)); await flush(); }) };
}

async function setup(opts: {
  inPantry?: boolean;
  known?: Product[];
  drafts?: boolean;
  ticket?: boolean;
  voice?: ReturnType<typeof fakeNative>;
  scan?: boolean;
  fetch?: (url: string) => Response | Promise<Response>;
  ocr?: string | Error;
  /** Una receta guardada: «bol de yogur» = 200 g de yogur griego + 100 g de granola (el plato pesa 300 g). */
  recipe?: boolean;
} = {}) {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  if (opts.inPantry) await pantry.add([yogur, yogur]);
  if (opts.ticket) await pantry.addDrafts(ticketToPantryItems(MOCK_TICKET));
  if (opts.drafts) await pantry.addDrafts([{ id: 't1', name: 'YOGUR GRIEGO', quantity: 4, unit: 'unidad', ticketId: 'T' }]);
  const store = new InMemoryProductStore();
  for (const p of opts.known ?? []) await store.put(p);
  const foodLog = createFoodLog(new InMemoryFoodLogStorage());
  await foodLog.load();
  const recipes = createRecipes(new InMemoryRecipeStorage());
  const recipe = opts.recipe
    ? recipes.add({ name: 'Bol de yogur', yieldGrams: 300, ingredients: [{ name: 'Yogur griego natural', productId: '111', grams: 200 }, { name: 'Granola', productId: '222', grams: 100 }] })
    : null;
  const fetchImpl = jest.fn(async (url: any) => (opts.fetch ?? (() => new Response('{}', { status: 404 })))(String(url)));
  const recognizeText = jest.fn(async () => {
    if (opts.ocr instanceof Error) throw opts.ocr;
    return opts.ocr ?? TABLE_TEXT;
  });
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  g.__capture = jest.fn(async () => ({ filePath: '/data/cache/photo.jpg' }));
  const goScan = jest.fn();
  const voice = opts.voice ? createVoiceInput(opts.voice.native) : undefined;
  const scanServices =
    opts.scan === false
      ? undefined
      : { off: createOffClient({ userAgent: 'test', fetchImpl: fetchImpl as any }), store, recognizeText };
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(
      <ComerScreen pantry={pantry} store={store} foodLog={foodLog} recipes={recipes} active onGoScan={goScan} voice={voice} scanServices={scanServices} />,
    );
    await flush();
  });
  mounted.push(r);
  return { r, pantry, store, foodLog, recipe, goScan, fetchImpl, recognizeText };
}

describe('dictado dentro de la app', () => {
  test('Hablar → se ve lo que vas diciendo → al terminar aparece la lista para confirmar', async () => {
    const v = fakeNative();
    const { r } = await setup({ known: [yogur], voice: v });
    expect(has(r, 'btn-mic')).toBe(true);
    await press(r, 'btn-mic');
    expect(v.calls).toEqual(['start:es-ES']);
    expect(flat(r.root.findByProps({ testID: 'btn-mic' }).children)).toContain('Parar');
    expect(text(r)).toContain('Escuchando');

    await v.emit({ type: 'partial', text: 'cien gramos de yogur' });
    expect(r.root.findByProps({ testID: 'input-meal' }).props.value).toBe('cien gramos de yogur');

    await v.emit({ type: 'end' });
    await v.emit({ type: 'result', text: '100 gramos de yogur griego y 2 galletas' });
    expect(r.root.findByProps({ testID: 'input-meal' }).props.value).toBe('100 gramos de yogur griego y 2 galletas');
    expect(has(r, 'entry-0-ready')).toBe(true); // se analiza solo
    expect(has(r, 'entry-1')).toBe(true); // las galletas: aún sin datos
    expect(has(r, 'btn-confirm-meal')).toBe(true);
  });

  test('lo dictado se añade a lo que ya estaba escrito', async () => {
    const v = fakeNative();
    const { r } = await setup({ known: [yogur], voice: v });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-mic');
    await v.emit({ type: 'result', text: 'dos galletas' });
    expect(r.root.findByProps({ testID: 'input-meal' }).props.value).toBe('100 g de yogur griego, dos galletas');
  });

  test('pulsar Parar para de escuchar y deja llegar lo dicho', async () => {
    const v = fakeNative();
    const { r } = await setup({ known: [yogur], voice: v });
    await press(r, 'btn-mic');
    await press(r, 'btn-mic');
    expect(v.calls).toEqual(['start:es-ES', 'stop']);
    await v.emit({ type: 'result', text: '100 g de yogur griego' });
    expect(has(r, 'entry-0-ready')).toBe(true);
  });

  test('si no te entiende, lo dice y se puede reintentar', async () => {
    const v = fakeNative();
    const { r } = await setup({ voice: v });
    await press(r, 'btn-mic');
    await v.emit({ type: 'error', code: 'no_match' });
    expect(text(r)).toContain('No te he entendido');
    expect(has(r, 'btn-mic')).toBe(true);
    expect(flat(r.root.findByProps({ testID: 'btn-mic' }).children)).toContain('Hablar');
  });

  test('sin permiso de micrófono, lo explica', async () => {
    const v = fakeNative({ permission: 'blocked' });
    const { r } = await setup({ voice: v });
    await press(r, 'btn-mic');
    expect(text(r)).toContain('permiso de micrófono');
    expect(v.calls).toEqual([]);
  });

  test('un móvil sin dictado: no hay botón de hablar y se indica el teclado', async () => {
    const v = fakeNative({ available: false });
    const { r } = await setup({ voice: v });
    expect(has(r, 'btn-mic')).toBe(false);
    expect(text(r)).toContain('micrófono de tu teclado');
    expect(has(r, 'btn-analyze')).toBe(true);
  });

  test('sin dictado en la app (sin `voice`) todo sigue funcionando por texto', async () => {
    const { r } = await setup({ known: [yogur] });
    expect(has(r, 'btn-mic')).toBe(false);
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    expect(has(r, 'entry-0-ready')).toBe(true);
  });
});

describe('escanear solo la línea que falta', () => {
  test('sin datos: salen dos opciones, escanear el código o foto de la tabla', async () => {
    const { r } = await setup();
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    expect(has(r, 'btn-scan-0')).toBe(true);
    expect(has(r, 'btn-photo-0')).toBe(true);
  });

  test('escanear el código resuelve SOLO esa línea y guarda el producto', async () => {
    const { r, store, goScan } = await setup({ fetch: () => new Response(JSON.stringify(offProduct('Yogur griego natural')), { status: 200 }) });
    await type(r, 'input-meal', '100 g de yogur griego, 2 galletas');
    await press(r, 'btn-analyze');
    expect(entryText(r, 0)).toContain('No tengo');
    expect(entryText(r, 1)).toContain('No tengo');

    await press(r, 'btn-scan-0');
    expect(has(r, 'line-scan')).toBe(true);
    expect(flat(r.root.findByProps({ testID: 'line-scan-query' }).children)).toBe('«yogur griego»');
    expect(goScan).not.toHaveBeenCalled(); // no se sale de Comer

    await scan(A);
    expect(has(r, 'line-scan')).toBe(false); // se cierra sola
    expect(has(r, 'entry-0-ready')).toBe(true);
    expect(entryText(r, 1)).toContain('No tengo'); // la otra línea sigue pendiente
    expect(text(r)).toContain('Guardado: Yogur griego natural');
    expect((await store.getByBarcode(A))?.name).toBe('Yogur griego natural');
  });

  test('aunque el producto escaneado no se llame igual que lo dicho, queda elegido para esa línea', async () => {
    const { r } = await setup({ fetch: () => new Response(JSON.stringify(offProduct('Skyr natural Milbona')), { status: 200 }) });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-scan-0');
    await scan(A);
    expect(has(r, 'entry-0-ready')).toBe(true);
    expect(text(r)).toContain('Skyr natural Milbona');
  });

  test('la cámara dispara el código muchas veces y solo se consulta una', async () => {
    const { r, fetchImpl } = await setup({ fetch: () => new Response(JSON.stringify(offProduct('Yogur griego natural')), { status: 200 }) });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-scan-0');
    await act(async () => {
      g.__scanHandler([{ value: A, type: 'ean-13' }]);
      g.__scanHandler([{ value: A, type: 'ean-13' }]);
      g.__scanHandler([{ value: A, type: 'ean-13' }]);
      await flush();
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('foto de la tabla: OCR → ficha con el nombre ya puesto → guarda y resuelve la línea', async () => {
    const { r, store, recognizeText } = await setup();
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-photo-0');
    expect(has(r, 'line-scan-shutter')).toBe(true); // abre directamente en modo tabla

    await press(r, 'line-scan-shutter');
    expect(recognizeText).toHaveBeenCalledWith('file:///data/cache/photo.jpg');
    expect(has(r, 'confirm-label-card')).toBe(true);
    expect(find(r, 'input-name', 'onChangeText').props.value).toBe('Yogur griego'); // lo que dijiste
    expect(find(r, 'input-kcal', 'onChangeText').props.value).toBe('250');

    await press(r, 'save');
    expect(has(r, 'line-scan')).toBe(false);
    expect(has(r, 'entry-0-ready')).toBe(true);
    const saved = (await store.list!())[0]!;
    expect(saved.id).toMatch(/^manual:/);
    expect(saved.macros100g.kcal).toBe(250);
    expect(saved.source).toBe('label_ocr');
  });

  test('si el OCR falla, se puede teclear a mano', async () => {
    const { r } = await setup({ ocr: new Error('sin ML Kit') });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-photo-0');
    await press(r, 'line-scan-shutter');
    expect(has(r, 'confirm-label-card')).toBe(true);
    await type(r, 'input-kcal', '100');
    await type(r, 'input-protein', '10');
    await type(r, 'input-fat', '2');
    await type(r, 'input-carbs', '5');
    await press(r, 'save');
    expect(has(r, 'entry-0-ready')).toBe(true);
  });

  test('código que OpenFoodFacts no tiene: pasa a la tabla recordando el código, y se guarda con él', async () => {
    const { r, store } = await setup();
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-scan-0');
    await scan(A);
    expect(has(r, 'line-scan-shutter')).toBe(true);
    expect(text(r)).toContain('no está en OpenFoodFacts');
    expect(text(r)).toContain(`Código ${A}`);

    await press(r, 'line-scan-shutter');
    await press(r, 'save');
    expect(has(r, 'entry-0-ready')).toBe(true);
    expect((await store.getByBarcode(A))?.macros100g.kcal).toBe(250);
  });

  test('se puede cambiar de código a tabla (y al revés) dentro de la hoja', async () => {
    const { r } = await setup();
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-scan-0');
    expect(has(r, 'input-linecode')).toBe(true);
    await press(r, 'mode-table');
    expect(has(r, 'line-scan-shutter')).toBe(true);
    expect(text(r)).toContain('Sin código');
    await press(r, 'mode-code');
    expect(has(r, 'input-linecode')).toBe(true);
  });

  test('teclear el código a mano también vale', async () => {
    const { r } = await setup({ fetch: () => new Response(JSON.stringify(offProduct('Yogur griego natural')), { status: 200 }) });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-scan-0');
    await type(r, 'input-linecode', A);
    await press(r, 'btn-linecode');
    expect(has(r, 'entry-0-ready')).toBe(true);
  });

  test('cerrar la hoja sin escanear deja todo como estaba', async () => {
    const { r } = await setup();
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-scan-0');
    await press(r, 'line-scan-close');
    expect(has(r, 'line-scan')).toBe(false);
    expect(entryText(r, 0)).toContain('No tengo');
  });

  test('una línea del ticket sin macros se enlaza con lo escaneado y descuenta de ella', async () => {
    const { r, pantry } = await setup({ drafts: true, fetch: () => new Response(JSON.stringify(offProduct('Yogur griego natural')), { status: 200 }) });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    expect(entryText(r, 0)).toContain('aún no tiene macros');
    await press(r, 'btn-scan-0');
    await scan(A);
    expect(has(r, 'entry-0-ready')).toBe(true);
    expect(pantry.getItems()[0]!.product?.id).toBe(A); // la línea del ticket ya tiene su producto
    await press(r, 'btn-confirm-meal');
    expect(pantry.getItems()[0]!.quantity).toBe(3.8); // 100 g de un envase de 500 g = 0,2 de 4
  });

  test('sin `scanServices` se mantiene el botón de siempre, que va a la pestaña Escanear', async () => {
    const { r, goScan } = await setup({ scan: false });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    expect(has(r, 'btn-photo-0')).toBe(false);
    await press(r, 'btn-scan-0');
    expect(goScan).toHaveBeenCalled();
    expect(has(r, 'line-scan')).toBe(false);
  });

  test('sin permiso de cámara, la hoja lo pide', async () => {
    const { r } = await setup();
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    g.__permission = { hasPermission: false, canRequestPermission: true, requestPermission: jest.fn(async () => true) };
    await press(r, 'btn-scan-0');
    expect(has(r, 'line-scan-permission')).toBe(true);
    expect(g.__permission.requestPermission).toHaveBeenCalled();
  });
});

describe('lista de confirmación', () => {
  test('registra solo las líneas listas y deja las otras escritas para resolverlas', async () => {
    const { r, foodLog } = await setup({ known: [yogur] });
    await type(r, 'input-meal', '100 g de yogur griego, 2 galletas');
    await press(r, 'btn-analyze');
    expect(text(r)).toContain('Se registran las 1 que están listas');
    await press(r, 'btn-confirm-meal');
    expect(foodLog.getEntries()).toHaveLength(1);
    expect(has(r, 'entry-0')).toBe(true);
    expect(has(r, 'entry-1')).toBe(false);
    expect(r.root.findByProps({ testID: 'input-meal' }).props.value).toBe('2 galletas'); // lo registrado ya no está
  });

  test('cambiar la cantidad de una línea recalcula los macros', async () => {
    const { r } = await setup({ known: [yogur] });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    expect(flat(r.root.findByProps({ testID: 'entry-0-macros' }).children)).toContain('100kcal');
    await press(r, 'btn-amount-0');
    expect(has(r, 'amount-sheet-ruler')).toBe(true); // la regla a todo el ancho
    await press(r, 'amount-sheet-preset250'); // un toque, sin escribir ni confirmar
    expect(entryText(r, 0)).toContain('250 g');
    expect(flat(r.root.findByProps({ testID: 'entry-0-macros' }).children)).toContain('250kcal');
    await press(r, 'amount-sheet-nudge1');
    expect(entryText(r, 0)).toContain('251 g');
    await press(r, 'amount-sheet-done');
  });

  test('en la hoja de cantidad también se puede escribir el número exacto', async () => {
    const { r } = await setup({ known: [yogur] });
    await type(r, 'input-meal', '100 g de yogur griego');
    await press(r, 'btn-analyze');
    await press(r, 'btn-amount-0');
    await press(r, 'amount-sheet-value');
    await type(r, 'amount-sheet-input', '137');
    const el = find(r, 'amount-sheet-input', 'onEndEditing');
    await act(async () => {
      el.props.onEndEditing();
      await flush();
    });
    expect(entryText(r, 0)).toContain('137 g');
  });

  test('"2 yogures" sin saber cuánto pesa uno: cambiar a gramos lo resuelve', async () => {
    const { r } = await setup({ known: [yogur] });
    await type(r, 'input-meal', '2 yogur griego');
    await press(r, 'btn-analyze');
    expect(has(r, 'btn-weight-0')).toBe(true);
    await press(r, 'btn-amount-0');
    await press(r, 'amount-sheet-alt'); // «Mejor en gramos»
    expect(has(r, 'entry-0-ready')).toBe(true);
  });
});

describe('recetas', () => {
  const granola: Product = {
    id: '222', barcode: '222', name: 'Granola', brand: null, basis: 'g', packageSize: 500,
    macros100g: { ...emptyMacros(), kcal: 400, protein: 8, fat: 12, carbs: 60 },
    servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '2026-01-01',
  };

  test('«150 g de bol de yogur» se reparte en sus ingredientes, que se pueden editar antes de registrar', async () => {
    const { r, foodLog } = await setup({ known: [yogur, granola], recipe: true });
    await type(r, 'input-meal', '150 g de bol de yogur');
    await press(r, 'btn-analyze');
    expect(entryText(r, 0)).toContain('De «Bol de yogur»');
    expect(entryText(r, 0)).toContain('100 g'); // 200 g del plato de 300 × 150 / 300
    expect(entryText(r, 1)).toContain('50 g');
    await press(r, 'btn-amount-1'); // se corrige un ingrediente con la regla
    await press(r, 'amount-sheet-preset100');
    await press(r, 'amount-sheet-done');
    await press(r, 'btn-confirm-meal');
    expect(foodLog.getEntries().map((e) => [e.name, e.amount])).toEqual([['Yogur griego natural', 100], ['Granola', 100]]);
  });

  test('tocar la ficha de la receta, deslizar la cantidad y añadir', async () => {
    const { r, recipe } = await setup({ known: [yogur, granola], recipe: true });
    await press(r, `recipe-chip-${recipe!.id}`);
    expect(has(r, 'recipe-sheet-ruler')).toBe(true);
    await press(r, 'recipe-sheet-preset300'); // el plato entero
    await press(r, 'recipe-sheet-done');
    expect(entryText(r, 0)).toContain('200 g');
    expect(entryText(r, 1)).toContain('100 g');
  });
});

describe('un día con el ticket de Lidl (en catalán), dictando en castellano', () => {
  const lecheOff = {
    status: 1,
    product: {
      product_name: 'Leche semidesnatada',
      quantity: '1 l',
      nutriments: { 'energy-kcal_100g': 46, proteins_100g: 3.3, fat_100g: 1.6, carbohydrates_100g: 4.8 },
    },
  };

  test('dices leche y croissants → cada línea del ticket pide sus datos → se escanean → se registra y descuenta', async () => {
    const { r, pantry, foodLog } = await setup({ ticket: true, fetch: () => new Response(JSON.stringify(lecheOff), { status: 200 }) });
    const qty = (name: string) => pantry.getItems().find(i => i.name === name || i.product?.name === name)?.quantity;
    expect(qty('PACK LLET SEMI')).toBe(1);
    expect(qty('CROISSANTS AMB CACAU')).toBe(2);

    await type(r, 'input-meal', 'para desayunar un vaso de leche y 100 g de croissants');
    await press(r, 'btn-analyze');
    expect(entryText(r, 0)).toContain('«PACK LLET SEMI» está en tu despensa'); // castellano → catalán
    expect(entryText(r, 1)).toContain('«CROISSANTS AMB CACAU» está en tu despensa');
    expect(r.root.findByProps({ testID: 'btn-confirm-meal' }).props.disabled).toBe(true);

    // la leche: se escanea el código
    await press(r, 'btn-scan-0');
    await scan(A);
    expect(has(r, 'entry-0-ready')).toBe(true);
    expect(entryText(r, 1)).toContain('«CROISSANTS AMB CACAU»'); // el otro sigue pendiente
    expect(text(r)).toContain('Registrar (1)');

    // los croissants: foto de la tabla (OCR) y se indica el peso del envase
    await press(r, 'btn-photo-1');
    await press(r, 'line-scan-shutter');
    await type(r, 'input-size', '110');
    await press(r, 'save');
    expect(has(r, 'entry-1-ready')).toBe(true);
    expect(text(r)).toContain('Registrar (2)');

    await press(r, 'btn-confirm-meal');
    // leche: 200 ml × 46 = 92 kcal; croissants: 100 g × 250 = 250 kcal
    expect(foodLog.getEntries().map(e => e.macros.kcal).sort()).toEqual([250, 92]);
    expect(flat(r.root.findByProps({ testID: 'today-kcal' }).children)).toBe('342');
    expect(qty('Leche semidesnatada')).toBe(0.8); // 1 − 200/1000
    expect(pantry.getItems().find(i => i.id.includes('croissants'))?.quantity).toBeCloseTo(1.091, 3); // 2 − 100/110
    expect(r.root.findByProps({ testID: 'input-meal' }).props.value).toBe('');
  });
});

describe('fruta y verdura sin código de barras', () => {
  test('"150 g de pimiento rojo y un plátano": valores medios, sin escanear, y se descuenta de las líneas del ticket', async () => {
    const { r, pantry, foodLog } = await setup();
    await act(async () => {
      await pantry.addDrafts([
        { id: 'v1', name: 'PIMENTÓ VERMELL', quantity: 0.612, unit: 'kg', ticketId: 'T' },
        { id: 'v2', name: 'PLÀTAN', quantity: 0.654, unit: 'kg', ticketId: 'T' },
      ]);
    });
    await type(r, 'input-meal', '150 g de pimiento rojo y un plátano');
    await press(r, 'btn-analyze');
    expect(has(r, 'entry-0-ready')).toBe(true);
    expect(has(r, 'entry-1-ready')).toBe(true);
    expect(entryText(r, 0)).toContain('valor medio');
    expect(entryText(r, 0)).toContain('Se descuenta 0,15 de «PIMENTÓ VERMELL»');
    expect(text(r)).toContain('Registrar (2)');

    await press(r, 'btn-confirm-meal');
    // pimiento: 150 g × 31 = 46,5 → 47 kcal; plátano: 120 g × 89 = 106,8 → 107 kcal
    expect(foodLog.getEntries().map(e => e.macros.kcal).sort((a, b) => a - b)).toEqual([47, 107]);
    const qty = (id: string) => pantry.getItems().find(i => i.id.endsWith(id))?.quantity;
    expect(qty('v1')).toBeCloseTo(0.462, 3);
    expect(qty('v2')).toBeCloseTo(0.534, 3);
  });
});
