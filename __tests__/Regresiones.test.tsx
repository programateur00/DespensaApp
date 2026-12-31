/** Fallos de pantalla encontrados en la revisión del 30/11/2026: cada test fallaba antes del arreglo. */
import React from 'react';
import { Alert, Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createDismissedSet, InMemoryDismissedStorage } from '../src/core/dismissed';
import { createFoodLog, InMemoryFoodLogStorage } from '../src/core/foodLog';
import { createOffClient } from '../src/core/openfoodfacts';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { createRecipes, InMemoryRecipeStorage } from '../src/core/recipes';
import { InMemoryProductStore } from '../src/core/store';
import { emptyMacros, Product } from '../src/core/types';
import { MOCK_TICKET } from '../src/data/mockTicket';
import { ComerScreen } from '../src/screens/ComerScreen';
import { DespensaScreen } from '../src/screens/DespensaScreen';
import { ProductosScreen } from '../src/screens/ProductosScreen';
import { RecetasScreen } from '../src/screens/RecetasScreen';
import { ScanScreen } from '../src/screens/ScanScreen';
import { TicketReceivedScreen } from '../src/screens/TicketReceivedScreen';
import { asyncStoragePantry } from '../src/storage';
import { WeightSheet } from '../src/ui/WeightSheet';

const g = globalThis as any;
const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()!.unmount();
  });
  jest.restoreAllMocks();
});

const flush = () => new Promise<void>((res) => setTimeout(res, 0));
const flat = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flat).join('');
  return flat(node.children);
};
type R = ReactTestRenderer.ReactTestRenderer;
const text = (r: R) => flat(r.toJSON());
const has = (r: R, id: string) => r.root.findAll((n) => n.props.testID === id).length > 0;
const find = (r: R, id: string, prop: string) => {
  const el = r.root.findAll((n) => n.props.testID === id && typeof n.props[prop] === 'function')[0];
  if (!el) throw new Error(`No existe ${id}`);
  return el;
};
const run = async (fn: () => void) => {
  await act(async () => {
    fn();
    await flush();
  });
};
const press = (r: R, id: string) => run(find(r, id, 'onPress').props.onPress);
const type = (r: R, id: string, value: string) => run(() => find(r, id, 'onChangeText').props.onChangeText(value));
async function render(el: React.ReactElement) {
  let r!: R;
  await run(() => {
    r = ReactTestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}

const product = (name: string, id: string, extra: Partial<Product> = {}): Product => ({
  id, barcode: id, name, brand: null, basis: 'g', packageSize: 400,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 },
  servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '2026-01-01', ...extra,
});

async function ticketSetup() {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  const dismissed = createDismissedSet(new InMemoryDismissedStorage());
  const addedStorage = new InMemoryDismissedStorage();
  const addedTickets = createDismissedSet(addedStorage);
  const el = () => <TicketReceivedScreen ticket={MOCK_TICKET} pantry={pantry} dismissed={dismissed} addedTickets={addedTickets} />;
  return { pantry, addedStorage, addedTickets, el };
}
const eatEverything = (pantry: ReturnType<typeof createPantry>) =>
  run(() => pantry.getItems().forEach((i) => pantry.consume(i.id, i.quantity)));

describe('ticket ya añadido', () => {
  test('al gastar todas sus líneas no vuelve a «Pendiente» (añadirlo otra vez inflaba el stock)', async () => {
    const { pantry, el } = await ticketSetup();
    const r = await render(el());
    await press(r, 'btn-ticket-add');
    await eatEverything(pantry);
    expect(has(r, 'btn-ticket-add')).toBe(false);
    expect(has(r, 'ticket-added')).toBe(true);
    expect(text(r)).not.toContain('Pendiente');

    await press(r, 'btn-ticket-readd'); // solo a propósito (p. ej. tras vaciar la despensa)
    expect(pantry.getItems()).toHaveLength(MOCK_TICKET.items.length);
  });

  test('se recuerda al reabrir, también si el ticket se añadió antes de esta versión', async () => {
    const { pantry, addedStorage, el } = await ticketSetup();
    const first = await render(<TicketReceivedScreen ticket={MOCK_TICKET} pantry={pantry} dismissed={createDismissedSet(new InMemoryDismissedStorage())} />);
    await press(first, 'btn-ticket-add'); // sin memoria, como la versión anterior
    await render(el()); // la versión nueva ve las líneas y lo apunta
    expect(addedStorage.ids).toHaveLength(1);
    await eatEverything(pantry);
    const again = await render(el());
    expect(has(again, 'btn-ticket-add')).toBe(false);
  });

  test('quitarlo a propósito sí lo deja pendiente, y deshacer lo recupera', async () => {
    const { pantry, addedStorage, el } = await ticketSetup();
    const r = await render(el());
    await press(r, 'btn-ticket-add');
    await press(r, 'btn-ticket-remove');
    expect(has(r, 'btn-ticket-add')).toBe(true);
    expect(addedStorage.ids).toHaveLength(0);
    await press(r, 'btn-ticket-undo');
    expect(pantry.getItems()).toHaveLength(MOCK_TICKET.items.length);
    expect(addedStorage.ids).toHaveLength(1);
  });
});

describe('regla: número tecleado', () => {
  test('se aplica aunque se pulse «Listo» sin dar a Intro; borrarlo entero deja el valor de antes', async () => {
    const changes: number[] = [];
    function Host() {
      const [v, setV] = React.useState(100);
      return <WeightSheet visible title="x" unit="g" value={v} onChange={(n) => { changes.push(n); setV(n); }} onClose={() => {}} />;
    }
    const r = await render(<Host />);
    await press(r, 'weight-sheet-value');
    await type(r, 'weight-sheet-input', '250');
    expect(changes[changes.length - 1]).toBe(250);
    await type(r, 'weight-sheet-input', '2');
    await type(r, 'weight-sheet-input', '');
    expect(changes[changes.length - 1]).toBe(100);
  });
});

async function comerSetup(known: Product[]) {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  const store = new InMemoryProductStore();
  for (const p of known) await store.put(p);
  const foodLog = createFoodLog(new InMemoryFoodLogStorage());
  const recipes = createRecipes(new InMemoryRecipeStorage());
  const el = <ComerScreen pantry={pantry} store={store} foodLog={foodLog} recipes={recipes} active onGoScan={() => {}} />;
  return { pantry, foodLog, recipes, el };
}
const meal = (r: R) => r.root.findByProps({ testID: 'input-meal' }).props.value as string;

describe('Comer: lo que queda escrito tras registrar', () => {
  test('los ingredientes de una receta sin resolver no se quedan como texto (al re-analizar se apuntaba la receta entera)', async () => {
    const { recipes, el } = await comerSetup([product('Yogur griego', '111')]);
    recipes.add({
      name: 'Bol especial', yieldGrams: null,
      ingredients: [{ name: 'Yogur griego', productId: '111', grams: 100 }, { name: 'Cosa rarisima', productId: null, grams: 30 }],
    });
    const r = await render(el);
    await type(r, 'input-meal', '130 g de bol especial, 2 galletas');
    await press(r, 'btn-analyze');
    await press(r, 'btn-confirm-meal');
    expect(meal(r)).toBe('2 galletas');
  });

  test('si cambiaste una cantidad, el texto lleva la nueva y no la que dijiste', async () => {
    const { el } = await comerSetup([product('Yogur griego', '111')]);
    const r = await render(el);
    await type(r, 'input-meal', '100 g de yogur griego, 3 croquetas raras');
    await press(r, 'btn-analyze');
    await press(r, 'btn-amount-1');
    await press(r, 'amount-sheet-preset4');
    await press(r, 'amount-sheet-done');
    await press(r, 'btn-confirm-meal');
    expect(meal(r)).toBe('4 de croquetas raras');
  });
});

describe('buscadores sin tildes', () => {
  test('Despensa: «platano» encuentra «Plátano»', async () => {
    const pantry = createPantry(new InMemoryPantryStorage());
    await pantry.load();
    await pantry.add([product('Plátano', 'P0'), ...[1, 2, 3, 4, 5, 6].map((n) => product(`Nutella ${n}`, `N${n}`))]); // el buscador sale con más de 6
    const r = await render(<DespensaScreen pantry={pantry} />);
    await type(r, 'input-pantry-search', 'platano');
    expect(text(r)).toContain('Plátano');
    expect(text(r)).not.toContain('Nutella');
  });

  test('Productos: «jamon» encuentra «Jamón»', async () => {
    const pantry = createPantry(new InMemoryPantryStorage());
    await pantry.load();
    const store = new InMemoryProductStore();
    await store.put(product('Jamón cocido', 'P0'));
    const r = await render(<ProductosScreen pantry={pantry} store={store} usePantry onScan={() => {}} onSettings={() => {}} />);
    await type(r, 'input-productos-search', 'jamon');
    expect(text(r)).toContain('Jamón cocido');
  });
});

test('abrir la cantidad y guardar sin tocar nada no la cambia', async () => {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts([{ id: 'a', name: 'Aceite', quantity: 0.333, unit: 'unidad' }]);
  const r = await render(<DespensaScreen pantry={pantry} />);
  await press(r, 'btn-edit-qty-a');
  await press(r, 'qty-sheet-done');
  expect(pantry.getItems()[0]?.quantity).toBe(0.333);
});

describe('Recetas', () => {
  async function recetasSetup() {
    const pantry = createPantry(new InMemoryPantryStorage());
    await pantry.load();
    const recipes = createRecipes(new InMemoryRecipeStorage());
    const saved = recipes.add({ name: 'Pesto', yieldGrams: null, ingredients: [{ name: 'Albahaca', productId: null, grams: 50 }] });
    const r = await render(<RecetasScreen recipes={recipes} pantry={pantry} store={new InMemoryProductStore()} usePantry active />);
    return { r, recipes, saved };
  }

  test('borrar una receta pide confirmación', async () => {
    const { r, recipes, saved } = await recetasSetup();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await press(r, `recipe-${saved.id}`);
    await press(r, 'btn-recipe-delete');
    expect(recipes.getRecipes()).toHaveLength(1);
    await run(alert.mock.calls[0]![2]!.find((b) => b.text === 'Borrar')!.onPress as () => void);
    expect(recipes.getRecipes()).toHaveLength(0);
  });

  test('no se puede guardar si todos los ingredientes están a 0 g (se guardaba vacía)', async () => {
    const { r, saved } = await recetasSetup();
    await press(r, `recipe-${saved.id}`);
    await press(r, 'btn-ing-weight-0');
    await press(r, 'recipe-weight-value');
    await type(r, 'recipe-weight-input', '0');
    await run(find(r, 'recipe-weight-input', 'onSubmitEditing').props.onSubmitEditing);
    expect(find(r, 'btn-recipe-save', 'onPress').props.disabled).toBe(true);
  });
});

test('escaneo continuo: tras «Deshacer», la cámara aún enfocando no vuelve a meter el producto', async () => {
  let clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const pantry = createPantry(new InMemoryPantryStorage());
  const off = createOffClient({
    userAgent: 'test',
    fetchImpl: (async () => new Response(JSON.stringify({ status: 1, product: { product_name: 'Nutella', quantity: '400 g', nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6, fat_100g: 30, carbohydrates_100g: 57 } } }), { status: 200 })) as any,
  });
  const r = await render(<ScanScreen services={{ off, store: new InMemoryProductStore(), recognizeText: async () => '', pantry }} />);
  await press(r, 'btn-list-toggle');
  const point = () => run(() => g.__scanHandler([{ value: '3017620422003', type: 'ean-13' }]));
  await point();
  expect(has(r, 'scan-item-3017620422003')).toBe(true);
  await press(r, 'btn-undo');
  for (let i = 0; i < 5; i++) {
    clock += 1000; // sigue enfocándolo cinco segundos
    await point();
  }
  expect(has(r, 'scan-item-3017620422003')).toBe(false);
  clock += 2500; // aparta el móvil y vuelve a enfocarlo
  await point();
  expect(has(r, 'scan-item-3017620422003')).toBe(true);
});

test('una línea rota guardada no vacía la despensa entera', async () => {
  await AsyncStorage.setItem('pantry:v1', JSON.stringify([null, { id: 'a', name: 'Arroz', quantity: 1, unit: 'kg', addedAt: 1 }]));
  const pantry = createPantry(asyncStoragePantry);
  await pantry.load();
  expect(pantry.getItems().map((i) => i.id)).toEqual(['a']);
});
