import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GENERIC_FOODS } from '../src/core/genericFoods';
import { genericForLine, resolveFood, Resolution } from '../src/core/foodMatch';
import { parseMealText } from '../src/core/foodText';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { Product } from '../src/core/types';

/** Fruta, verdura y demás frescos: sin código de barras; valores medios de la tabla + descuento de la línea del ticket. */

type Draft = { name: string; quantity: number; unit: 'kg' | 'unidad' | 'l' };
async function shop(lines: Draft[], products: Product[] = []) {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts(lines.map((l, i) => ({ id: `t${i}`, ticketId: 'T', ...l })));
  const say = (phrase: string): Resolution => {
    const [p] = parseMealText(phrase);
    return resolveFood(p!, { pantry: pantry.getItems(), products });
  };
  const eat = (phrase: string) => {
    const r = say(phrase);
    if (r.status === 'ready' && r.deduction) pantry.consume(r.deduction.itemId, r.deduction.delta);
    return r;
  };
  const qty = (name: string) => pantry.getItems().find((i) => i.name === name)?.quantity;
  return { pantry, say, eat, qty };
}

const ready = (r: Resolution) => {
  assert.equal(r.status, 'ready', `esperaba ready y fue ${r.status}`);
  return r as Extract<Resolution, { status: 'ready' }>;
};

test('"150 g de pimiento rojo" cuenta macros medios y descuenta de la línea del ticket (en catalán)', async () => {
  const s = await shop([{ name: 'PIMENTÓ VERMELL', quantity: 0.612, unit: 'kg' }]);
  const r = ready(s.eat('150 g de pimiento rojo'));
  assert.equal(r.product.name, 'Pimiento rojo');
  assert.deepEqual(r.macros, { kcal: 47, protein: 1.5, fat: 0.5, carbs: 9 });
  assert.equal(r.deduction!.itemId, 't0');
  assert.equal(r.deduction!.delta, 0.15);
  assert.equal(s.qty('PIMENTÓ VERMELL'), 0.462);
});

test('por unidades: "un pimiento rojo" son 150 g; "dos plátanos", 240 g', async () => {
  const s = await shop([
    { name: 'PIMENTÓ VERMELL', quantity: 0.6, unit: 'kg' },
    { name: 'PLÀTAN', quantity: 0.654, unit: 'kg' },
  ]);
  const p = ready(s.eat('un pimiento rojo'));
  assert.equal(p.grams, 150);
  assert.equal(p.deduction!.delta, 0.15);
  const b = ready(s.eat('dos plátanos'));
  assert.equal(b.grams, 240);
  assert.equal(b.macros.kcal, 214);
  assert.equal(s.qty('PLÀTAN'), 0.414);
});

test('si el ticket cuenta por unidades, se descuentan unidades', async () => {
  const s = await shop([{ name: 'POMA GOLDEN', quantity: 6, unit: 'unidad' }]);
  const r = ready(s.eat('dos manzanas'));
  assert.equal(r.grams, 340);
  assert.equal(r.deduction!.delta, 2);
  assert.equal(s.qty('POMA GOLDEN'), 4);
  const g = ready(s.eat('85 g de manzana')); // medio manzana = 0,5 unidades
  assert.equal(g.deduction!.delta, 0.5);
});

test('sin comprarlo también cuenta (solo macros) y no inventa descuentos', async () => {
  const s = await shop([]);
  const r = ready(s.say('200 g de brócoli'));
  assert.equal(r.deduction, null);
  assert.equal(r.noDeductionReason, 'not_in_pantry');
  assert.deepEqual(r.macros, { kcal: 68, protein: 5.6, fat: 0.8, carbs: 13.2 });
});

test('catalán del ticket: ceba, pastanaga, cogombre, tomàquet, alvocat, xampinyons', async () => {
  const s = await shop([
    { name: 'CEBA', quantity: 1, unit: 'kg' },
    { name: 'PASTANAGA', quantity: 1, unit: 'kg' },
    { name: 'COGOMBRE', quantity: 2, unit: 'unidad' },
    { name: 'TOMÀQUET RAMA', quantity: 0.8, unit: 'kg' },
    { name: 'ALVOCAT HASS', quantity: 3, unit: 'unidad' },
    { name: 'XAMPINYONS 500 g', quantity: 1, unit: 'unidad' },
  ]);
  for (const [phrase, line] of [
    ['100 g de cebolla', 'CEBA'], ['100 g de zanahoria', 'PASTANAGA'], ['un pepino', 'COGOMBRE'], ['100 g de tomate', 'TOMÀQUET RAMA'],
    ['un aguacate', 'ALVOCAT HASS'], ['100 g de champiñones', 'XAMPINYONS 500 g'],
  ] as const) {
    const r = ready(s.say(phrase));
    assert.equal(r.deduction?.name, line, phrase);
  }
});

test('"tomate" con un tomate frito sin escanear en la despensa: pregunta, no adivina', async () => {
  const s = await shop([{ name: 'TOMÀQUET FREGIT', quantity: 2, unit: 'unidad' }]);
  const r = s.say('100 g de tomate');
  assert.equal(r.status, 'ambiguous');
  // con el tomate fresco comprado también, ya sabe cuál: el fresco, y el frito no se toca
  const s2 = await shop([
    { name: 'TOMÀQUET FREGIT', quantity: 2, unit: 'unidad' },
    { name: 'TOMÀQUET RAMA', quantity: 0.8, unit: 'kg' },
  ]);
  const r2 = ready(s2.eat('100 g de tomate'));
  assert.equal(r2.deduction!.name, 'TOMÀQUET RAMA');
  assert.equal(s2.qty('TOMÀQUET FREGIT'), 2);
  assert.equal(s2.say('100 g de tomate frito').status, 'needs_scan'); // lo frito sigue necesitando su tabla
});

test('lo escaneado manda sobre la tabla, salvo que digas justo el nombre del alimento', async () => {
  const zumo: Product = {
    id: 'Z', barcode: 'Z', name: 'Zumo de manzana', brand: null, basis: 'ml', packageSize: 1000,
    macros100g: { kcal: 46, protein: 0.1, fat: 0.1, carbs: 11, saturatedFat: null, sugars: null, fiber: null, salt: null },
    servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '',
  };
  const s = await shop([], [zumo]);
  assert.equal(ready(s.say('una manzana')).product.name, 'Manzana'); // la fruta, no el zumo
  assert.equal(ready(s.say('200 ml de zumo de manzana')).product.id, 'Z');
});

test('"pimiento" a secas usa el medio; verde y amarillo, los suyos; "pimiento rojo" no se confunde', async () => {
  const s = await shop([]);
  assert.equal(ready(s.say('100 g de pimiento')).product.id, 'generic:pimiento');
  assert.equal(ready(s.say('100 g de pimiento verde')).macros.kcal, 20);
  assert.equal(ready(s.say('100 g de pimiento rojo')).macros.kcal, 31);
  assert.equal(ready(s.say('100 g de tomate cherry')).product.id, 'generic:tomate-cherry');
  assert.equal(ready(s.say('100 g de tomates')).product.id, 'generic:tomate');
  assert.equal(ready(s.say('100 g de banana')).product.id, 'generic:platano');
});

test('frutos secos: un puñado son 30 g; huevos; pechuga cruda', async () => {
  const s = await shop([{ name: 'PIT SENCER', quantity: 0.893, unit: 'kg' }]);
  const n = ready(s.say('un puñado de almendras'));
  assert.equal(n.grams, 30);
  assert.equal(n.macros.kcal, 174);
  assert.equal(ready(s.say('dos huevos')).macros.kcal, 172); // 2 × 60 g
  const c = ready(s.eat('150 g de pechuga de pollo')); // cocinada por defecto: 150 × 1,65
  assert.equal(c.macros.kcal, 248);
  assert.equal(c.deduction!.name, 'PIT SENCER');
  assert.equal(c.deduction!.delta, 0.2); // 150 g hechos ≈ 200 g de crudo
  assert.equal(s.qty('PIT SENCER'), 0.693);
  const r = ready(s.eat('100 g de pechuga de pollo cruda'));
  assert.equal(r.macros.kcal, 120);
  assert.equal(r.deduction!.delta, 0.1);
  assert.equal(s.qty('PIT SENCER'), 0.593);
});

test('lo que pesa distinto en cada caso pregunta cuánto: "una lechuga" no se inventa', async () => {
  const s = await shop([]);
  assert.equal(s.say('una lechuga').status, 'needs_unit_weight');
  assert.equal(s.say('una sandía').status, 'needs_unit_weight');
});

test('platos y cosas elaboradas no se confunden con un fresco', async () => {
  const s = await shop([]);
  for (const t of ['pizza de tomate', 'zumo de naranja', 'tarta de manzana', 'tomate frito', 'leche de almendras', 'patatas fritas', 'aceite de girasol']) {
    assert.notEqual(s.say(`100 g de ${t}`).status, 'ready', t);
  }
});

test('líneas de ticket que NO son el fresco no se enlazan', () => {
  for (const name of ['ZUMO DE NARANJA', 'TOMÀQUET FREGIT', 'PIZZA TOMATE', 'LLET D\'AMETLLA', 'MERMELADA DE FRESA', 'PATATES FREGIDES']) {
    assert.equal(genericForLine(name), null, name);
  }
  for (const [name, id] of [
    ['PIMENTÓ VERMELL', 'generic:pimiento-rojo'], ['PLÀTAN', 'generic:platano'], ['POMA GOLDEN 1 kg', 'generic:manzana'], ['NOU NATURAL', 'generic:nuez'],
    ['TOMATE RAMA', 'generic:tomate'], ['OUS 12L', 'generic:huevo'], ['MONGETES TENDRES', 'generic:judia-verde'], ['CEBA TENDRA', 'generic:cebolleta'],
  ] as const) {
    assert.equal(genericForLine(name)?.id, id, name);
  }
});

test('la tabla: cada alimento se encuentra por su nombre y sus macros son coherentes', () => {
  for (const g of GENERIC_FOODS) {
    const p = g.product;
    const m = p.macros100g;
    assert.ok(m.kcal! > 0 && m.protein! >= 0 && m.fat! >= 0 && m.carbs! >= 0, g.slug);
    // kcal ≈ 4·proteína + 9·grasa + 4·hidratos (la fibra hace que los hidratos pesen menos de 4 kcal)
    const atwater = 4 * m.protein! + 9 * m.fat! + 4 * m.carbs!;
    assert.ok(m.kcal! >= atwater * 0.6 && m.kcal! <= atwater * 1.25, `${g.slug}: ${m.kcal} kcal vs ${atwater.toFixed(0)} por macros`);
    for (const name of g.names) {
      const r = resolveFood(parseMealText(`100 g de ${name}`)[0]!, { pantry: [], products: [] });
      assert.equal(r.status, 'ready', `${name} → ${r.status}`);
      if (r.status === 'ready') assert.ok(r.macros.kcal > 0 && Number.isFinite(r.macros.kcal), name);
    }
    // el nombre a secas es el alimento (cocinado, si lo hay en las dos versiones); «crudo» es la otra versión
    const first = resolveFood(parseMealText(`100 g de ${g.names[0]}`)[0]!, { pantry: [], products: [] });
    const expected = g.state === 'crudo' ? `generic:${g.family}` : p.id;
    if (first.status === 'ready') assert.equal(first.product.id, expected, `${g.names[0]} resuelve a otro alimento: ${first.product.id}`);
    if (g.state === 'crudo') {
      const raw = resolveFood(parseMealText(`100 g de ${g.names[0]} crudo`)[0]!, { pantry: [], products: [] });
      assert.equal(raw.status === 'ready' && raw.product.id, p.id, `${g.names[0]} crudo`);
    }
  }
});

test('tamaños, dientes de ajo y "ensalada" (que no es un tomate)', async () => {
  const s = await shop([]);
  assert.equal(ready(s.say('una manzana pequeña')).grams, 170);
  assert.equal(ready(s.say('un plátano grande')).product.id, 'generic:platano');
  assert.equal(ready(s.say('dos dientes de ajo')).grams, 8);
  assert.equal(s.say('100 g de ensalada').status, 'unknown');
});

// ---------- cocinado o crudo ----------

const dryProduct = (id: string, name: string, kcal: number, pack: number | null = 1000): Product => ({
  id, barcode: id, name, brand: null, basis: 'g', packageSize: pack,
  macros100g: { kcal, protein: 10, fat: 2, carbs: 70, saturatedFat: null, sugars: null, fiber: null, salt: null },
  servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '',
});

test('arroz del ticket: lo que pesas en el tupper es cocinado; «crudo» usa el seco; el stock baja en seco', async () => {
  const s = await shop([{ name: 'ARRÒS LLARG', quantity: 1, unit: 'kg' }]);
  const c = ready(s.eat('200 g de arroz'));
  assert.deepEqual(c.macros, { kcal: 260, protein: 5.4, fat: 0.6, carbs: 56.4 });
  assert.equal(c.deduction!.delta, 0.08); // 200 g hechos ≈ 80 g de arroz seco
  assert.equal(s.qty('ARRÒS LLARG'), 0.92);
  const r = ready(s.eat('100 g de arroz crudo'));
  assert.equal(r.macros.kcal, 360);
  assert.equal(r.deduction!.delta, 0.1);
  assert.equal(ready(s.say('100 g de arroz cocido')).macros.kcal, 130); // decirlo también vale
});

test('el envase que escaneaste es de arroz seco: cocinado se convierte con su propia tabla', async () => {
  const arroz = dryProduct('A', 'Arroz largo', 350);
  const s = await shop([{ name: 'ARRÒS LLARG', quantity: 1, unit: 'unidad' }], [arroz]);
  s.pantry.setProduct(s.pantry.getItems()[0]!.id, arroz);
  const c = ready(s.eat('250 g de arroz'));
  assert.equal(c.product.id, 'A'); // su producto, no el genérico
  assert.equal(c.macros.kcal, 350); // 250 g hechos = 100 g de seco
  assert.equal(c.deduction!.delta, 0.1);
  const r = ready(s.eat('80 g de arroz seco'));
  assert.equal(r.macros.kcal, 280);
  assert.equal(r.deduction!.delta, 0.08);
});

test('pasta: 200 g cocinados son unos 91 g de seco', async () => {
  const macarron = dryProduct('M', 'Macarrones nº 6', 350, 500);
  const s = await shop([], [macarron]);
  const c = ready(s.say('200 g de macarrones'));
  assert.equal(c.macros.kcal, 318);
  assert.equal(ready(s.say('100 g de macarrones crudos')).macros.kcal, 350);
});

test('no se convierte lo que ya viene hecho o elaborado', async () => {
  const bolsa = dryProduct('B', 'Arroz cocido microondas', 130, 250);
  const lonchas = dryProduct('L', 'Pechuga de pavo en lonchas', 100, 150);
  const harina = dryProduct('H', 'Harina de arroz', 360, 500);
  const s = await shop([], [bolsa, lonchas, harina]);
  assert.equal(ready(s.say('100 g de arroz cocido microondas')).macros.kcal, 130);
  assert.equal(ready(s.say('100 g de pechuga de pavo en lonchas')).macros.kcal, 100);
  assert.equal(ready(s.say('100 g de harina de arroz')).macros.kcal, 360);
});

test('pechuga envasada (cruda en la etiqueta): cocinada se convierte; «cruda» no', async () => {
  const pollo = dryProduct('P', 'Pechuga de pollo', 110, null);
  const s = await shop([{ name: 'PIT POLLASTRE', quantity: 0.9, unit: 'kg' }], [pollo]);
  s.pantry.setProduct(s.pantry.getItems()[0]!.id, pollo);
  const c = ready(s.eat('150 g de pechuga'));
  assert.equal(c.macros.kcal, 220); // 150 g hechos ≈ 200 g crudos × 1,10
  assert.equal(c.deduction!.delta, 0.2);
  assert.equal(ready(s.say('150 g de pechuga cruda')).macros.kcal, 165);
});

test('dos líneas de pasta: «macarrones» es la suya; «pasta» pregunta', async () => {
  const s = await shop([
    { name: 'MACARRONS', quantity: 1, unit: 'kg' },
    { name: 'SPAGHETTI', quantity: 1, unit: 'kg' },
  ]);
  assert.equal(ready(s.say('100 g de macarrones')).deduction!.name, 'MACARRONS');
  assert.equal(ready(s.say('100 g de espaguetis')).deduction!.name, 'SPAGHETTI');
  assert.equal(s.say('100 g de pasta').status, 'ambiguous');
});

test('huevos cocidos: 2 × 50 g y gastan de la línea de huevos', async () => {
  const s = await shop([{ name: 'OUS 12L', quantity: 12, unit: 'unidad' }]);
  const r = ready(s.eat('dos huevos cocidos'));
  assert.equal(r.macros.kcal, 155);
  assert.equal(r.deduction!.name, 'OUS 12L');
  assert.equal(r.deduction!.delta, 2);
  assert.equal(ready(s.say('un huevo frito')).macros.kcal, 90);
});
