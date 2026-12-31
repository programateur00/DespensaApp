import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { InMemoryProductStore } from '../src/core/store';
import { emptyMacros, Product } from '../src/core/types';
import { ProductosScreen } from '../src/screens/ProductosScreen';
import { computeTargets, EMPTY_PROFILE, Profile } from '../src/core/profile';
import { SettingsSheet } from '../src/ui/SettingsSheet';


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
const text = (r: ReactTestRenderer.ReactTestRenderer) => flat(r.toJSON()).replace(/ /g, ' ');
const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
const press = async (r: ReactTestRenderer.ReactTestRenderer, id: string) => {
  const el = r.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  if (!el) throw new Error(`No existe el botón ${id}`);
  await act(async () => {
    el.props.onPress();
    await flush();
  });
};
const type = async (r: ReactTestRenderer.ReactTestRenderer, id: string, value: string) => {
  await act(async () => {
    r.root.findByProps({ testID: id }).props.onChangeText(value);
    await flush();
  });
};

const mk = (id: string, name: string, kcal: number, brand: string | null = null): Product => ({
  id,
  barcode: id,
  name,
  brand,
  basis: 'g',
  packageSize: 400,
  macros100g: { ...emptyMacros(), kcal, protein: 5, fat: 10, carbs: 20 },
  servingSize: null,
  source: 'openfoodfacts',
  complete: true,
  learnedAt: '2026-01-01',
});
const nutella = mk('N1', 'Nutella', 539, 'Ferrero');
const yogur = mk('Y1', 'Yogur griego natural', 100, 'Milbona');

async function setup(opts: { products?: Product[]; usePantry?: boolean; inPantry?: Product[] } = {}) {
  const store = new InMemoryProductStore();
  for (const p of opts.products ?? []) await store.put(p);
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  if (opts.inPantry?.length) await pantry.add(opts.inPantry);
  const onScan = jest.fn();
  const onSettings = jest.fn();
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(
      <ProductosScreen pantry={pantry} store={store} usePantry={opts.usePantry ?? true} onScan={onScan} onSettings={onSettings} />,
    );
    await flush();
  });
  mounted.push(r);
  return { r, store, pantry, onScan, onSettings };
}

describe('productos', () => {
  test('vacío: explica que se escanea una vez y lleva a escanear', async () => {
    const { r, onScan } = await setup();
    expect(has(r, 'productos-empty')).toBe(true);
    await press(r, 'btn-go-scan');
    expect(onScan).toHaveBeenCalled();
  });

  test('lista lo escaneado con marca y kcal/100 g, sin necesidad de despensa', async () => {
    const { r } = await setup({ products: [nutella, yogur], usePantry: false });
    expect(has(r, 'product-N1')).toBe(true);
    expect(has(r, 'product-Y1')).toBe(true);
    expect(text(r)).toContain('Ferrero, 539 kcal/100 g');
    expect(text(r)).toContain('2 guardados');
    expect(text(r)).not.toContain('En despensa');
  });

  test('con despensa marca "En despensa" solo lo que hay en stock', async () => {
    const { r } = await setup({ products: [nutella, yogur], inPantry: [nutella] });
    expect(text(r)).toContain('En despensa');
    const rowText = (id: string) => flat(r.root.findByProps({ testID: id }).children);
    expect(rowText('product-N1')).toContain('En despensa');
    expect(rowText('product-Y1')).not.toContain('En despensa');
  });

  test('buscar filtra por nombre o marca y avisa si no hay nada', async () => {
    const { r } = await setup({ products: [nutella, yogur] });
    await type(r, 'input-productos-search', 'milbona');
    expect(has(r, 'product-Y1')).toBe(true);
    expect(has(r, 'product-N1')).toBe(false);
    await type(r, 'input-productos-search', 'zzz');
    expect(text(r)).toContain('Nada que coincida');
  });

  test('abrir un producto y guardar la ficha lo actualiza en la base de productos', async () => {
    const { r, store } = await setup({ products: [nutella] });
    await press(r, 'product-N1');
    expect(has(r, 'product-sheet')).toBe(true);
    await type(r, 'sheet-kcal', '500');
    await press(r, 'sheet-save');
    expect((await store.getByBarcode('N1'))!.macros100g.kcal).toBe(500);
    expect(text(r)).toContain('500 kcal/100 g');
  });

  test('guardar la ficha de algo que está en la despensa actualiza también la despensa', async () => {
    const { r, pantry } = await setup({ products: [nutella], inPantry: [nutella] });
    await press(r, 'product-N1');
    await type(r, 'sheet-kcal', '500');
    await press(r, 'sheet-save');
    expect(pantry.getItems()[0]!.product!.macros100g.kcal).toBe(500);
  });

  test('eliminar quita el producto de la base y "Deshacer" lo devuelve', async () => {
    const { r, store } = await setup({ products: [nutella, yogur] });
    await press(r, 'product-N1');
    await press(r, 'sheet-delete');
    expect(await store.getByBarcode('N1')).toBeNull();
    expect(has(r, 'product-N1')).toBe(false);
    expect(text(r)).toContain('Eliminado: Nutella');
    await press(r, 'btn-productos-undo');
    expect((await store.getByBarcode('N1'))!.name).toBe('Nutella');
    expect(has(r, 'product-N1')).toBe(true);
  });

  test('"Añadir a la despensa" desde la ficha, con deshacer; no aparece si no se usa despensa', async () => {
    const { r, pantry } = await setup({ products: [nutella] });
    await press(r, 'product-N1');
    await press(r, 'sheet-add-pantry');
    expect(pantry.getItems().map(i => i.product?.id)).toEqual(['N1']);
    await press(r, 'btn-productos-undo');
    expect(pantry.getItems()).toHaveLength(0);

    const off = await setup({ products: [nutella], usePantry: false });
    await press(off.r, 'product-N1');
    expect(has(off.r, 'sheet-add-pantry')).toBe(false);
  });

  test('Ajustes abre los ajustes', async () => {
    const { r, onSettings } = await setup();
    await press(r, 'btn-settings');
    expect(onSettings).toHaveBeenCalled();
  });
});

describe('ajustes', () => {
  test('elegir despensa y tema llama a los cambios', async () => {
    const onUsePantry = jest.fn();
    const onTheme = jest.fn();
    let r!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      r = ReactTestRenderer.create(
        <SettingsSheet visible onClose={() => {}} themeMode="system" onTheme={onTheme} usePantry onUsePantry={onUsePantry} profile={EMPTY_PROFILE} onProfile={() => {}} computed={null} />,
      );
    });
    mounted.push(r);
    await press(r, 'pantry-off');
    expect(onUsePantry).toHaveBeenCalledWith(false);
    await press(r, 'theme-dark');
    expect(onTheme).toHaveBeenCalledWith('dark');
  });

  test('el perfil se rellena y calcula el objetivo como franja de calorías y macros', async () => {
    function Wrapper() {
      const [p, setP] = React.useState<Profile>(EMPTY_PROFILE);
      return (
        <SettingsSheet visible onClose={() => {}} themeMode="system" onTheme={() => {}} usePantry onUsePantry={() => {}} profile={p} onProfile={setP} computed={computeTargets(p)} />
      );
    }
    let r!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      r = ReactTestRenderer.create(<Wrapper />);
    });
    mounted.push(r);
    const line = (id: string) => flat(r.root.findByProps({ testID: id }).children).replace(/ /g, ' ');

    expect(has(r, 'summary-empty')).toBe(true); // sin datos: objetivo genérico
    await press(r, 'sex-male');
    await type(r, 'profile-age', '27');
    await type(r, 'profile-heightCm', '175');
    expect(has(r, 'summary-empty')).toBe(true); // aún falta el peso
    await type(r, 'profile-weightKg', '75');
    await press(r, 'goal-lose');
    expect(has(r, 'summary-empty')).toBe(false);
    expect(line('summary-kcal')).toBe('Calorías: 2160–2360 kcal');
    expect(line('summary-protein')).toBe('Proteínas: 135–165 g');
    expect(line('summary-fat')).toBe('Grasas: 60–75 g');
    expect(line('summary-carbs')).toBe('Hidratos: 230–295 g');

    await press(r, 'goal-gain'); // cambiar el objetivo recalcula
    expect(line('summary-kcal')).toBe('Calorías: 2860–2960 kcal');
    await type(r, 'profile-weightKg', ''); // vaciar un dato vuelve al genérico
    expect(has(r, 'summary-empty')).toBe(true);
  });
});
