import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { createRecipes, InMemoryRecipeStorage } from '../src/core/recipes';
import { InMemoryProductStore } from '../src/core/store';
import { emptyMacros, Product } from '../src/core/types';
import { RecetasScreen } from '../src/screens/RecetasScreen';

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()!.unmount();
  });
});

const flush = () => new Promise<void>((res) => setTimeout(res, 0));
const flat = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flat).join('');
  return flat(node.children);
};
const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => n.props.testID === id).length > 0;
const find = (r: ReactTestRenderer.ReactTestRenderer, id: string, prop: string) => {
  const el = r.root.findAll((n) => n.props.testID === id && typeof n.props[prop] === 'function')[0];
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
  id: '111', barcode: '111', name: 'Yogur griego natural', brand: 'Milbona', basis: 'g', packageSize: 500,
  macros100g: { ...emptyMacros(), kcal: 100, protein: 10, fat: 2, carbs: 5 },
  servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '2026-01-01',
};

async function setup() {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  const store = new InMemoryProductStore();
  await store.put(yogur);
  const recipes = createRecipes(new InMemoryRecipeStorage());
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<RecetasScreen recipes={recipes} pantry={pantry} store={store} usePantry active />);
    await flush();
  });
  mounted.push(r);
  return { r, recipes };
}

describe('Recetas', () => {
  test('sin recetas se explica cómo funcionan', async () => {
    const { r } = await setup();
    expect(has(r, 'recipes-empty')).toBe(true);
  });

  test('crear una receta: nombre, ingrediente con la regla, guardar', async () => {
    const { r, recipes } = await setup();
    await press(r, 'btn-new-recipe');
    await type(r, 'input-recipe-name', 'Bol de yogur');
    await press(r, 'btn-add-ingredient');
    await type(r, 'input-ing-picker', 'yogur griego');
    const pick = r.root.findAll((n) => String(n.props.testID).startsWith('ing-pick-') && typeof n.props.onPress === 'function')[0]!;
    await act(async () => {
      pick.props.onPress();
      await flush();
    });
    // al elegir el ingrediente se abre directamente la regla de su cantidad
    expect(has(r, 'recipe-weight-ruler')).toBe(true);
    await press(r, 'recipe-weight-preset200');
    await press(r, 'recipe-weight-done');
    expect(flat(r.root.findByProps({ testID: 'recipe-preview' }).children)).toContain('kcal'); // macros por 100 g del plato
    await press(r, 'btn-recipe-save');
    expect(recipes.getRecipes()).toHaveLength(1);
    expect(recipes.getRecipes()[0]).toMatchObject({ name: 'Bol de yogur', yieldGrams: null, ingredients: [{ productId: '111', grams: 200 }] });
    expect(has(r, 'recipes-empty')).toBe(false);
  });

  test('no se puede guardar sin nombre o sin ingredientes', async () => {
    const { r } = await setup();
    await press(r, 'btn-new-recipe');
    expect(find(r, 'btn-recipe-save', 'onPress').props.disabled).toBe(true);
  });

  test('una receta dentro de otra: se elige en el buscador, se pesa con la regla y no puede crear un bucle', async () => {
    const { r, recipes } = await setup();
    let pesto!: ReturnType<typeof recipes.add>;
    await act(async () => {
      pesto = recipes.add({ name: 'Pesto', yieldGrams: 200, ingredients: [{ name: 'Yogur griego natural', productId: '111', grams: 200 }] });
      await flush();
    });

    await press(r, 'btn-new-recipe');
    await type(r, 'input-recipe-name', 'Espaguetis al pesto');
    await press(r, 'btn-add-ingredient');
    await press(r, `ing-recipe-${pesto.id}`); // «Tus recetas» sale en el buscador de ingredientes
    expect(has(r, 'recipe-weight-ruler')).toBe(true);
    await press(r, 'recipe-weight-preset50');
    await press(r, 'recipe-weight-done');
    // 50 g de un pesto de 200 g = 50 g de yogur (100 kcal/100 g) en un plato de 50 g → 100 kcal por 100 g
    expect(flat(r.root.findByProps({ testID: 'recipe-preview' }).children)).toBe('100 kcal');
    await press(r, 'btn-recipe-save');
    const saved = recipes.getRecipes().find((x) => x.name === 'Espaguetis al pesto')!;
    expect(saved.ingredients).toEqual([{ name: 'Pesto', productId: null, grams: 50, recipeId: pesto.id }]);

    // Al editar el pesto, los espaguetis (que lo llevan) no se ofrecen como ingrediente, ni él mismo.
    await press(r, `recipe-${pesto.id}`);
    expect(flat(r.root.findAll((n) => n.props.testID === 'recipe-used-in')[0]!.props.children)).toContain('Espaguetis al pesto');
    await press(r, 'btn-add-ingredient');
    expect(has(r, `ing-recipe-${saved.id}`)).toBe(false);
    expect(has(r, `ing-recipe-${pesto.id}`)).toBe(false);
  });
});
