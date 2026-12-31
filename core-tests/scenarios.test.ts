import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOCK_TICKET } from '../src/data/mockTicket';
import { ticketToPantryItems } from '../src/services/ticketToPantry';
import { MealTotals, resolveFood, Resolution, sumTotals } from '../src/core/foodMatch';
import { parseMealText } from '../src/core/foodText';
import { createFoodLog, InMemoryFoodLogStorage } from '../src/core/foodLog';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { Product } from '../src/core/types';

/**
 * Un día de verdad: el ticket de Lidl de ejemplo (en catalán y abreviado) entra en la despensa, se escanean algunos
 * productos y se dicta lo que se come, en castellano. Los números esperados están calculados a mano.
 */

const prod = (id: string, name: string, basis: 'g' | 'ml', m: [number, number, number, number], pack: number | null, serving: number | null = null): Product => ({
  id, barcode: id, name, brand: null, basis, packageSize: pack,
  macros100g: { kcal: m[0], protein: m[1], fat: m[2], carbs: m[3], saturatedFat: null, sugars: null, fiber: null, salt: null },
  servingSize: serving, source: 'openfoodfacts', complete: true, learnedAt: '2026-10-01',
});

// kcal, proteína, grasa, hidratos por 100 g (o 100 ml)
const LECHE = prod('P-leche', 'Leche semidesnatada', 'ml', [46, 3.3, 1.6, 4.8], 1000);
const HUEVOS = prod('P-huevos', 'Huevos L', 'g', [143, 12.6, 9.5, 0.7], 756, 63); // docena = 12 × 63 g
const MACARRON = prod('P-macarron', 'Macarrones nº 6', 'g', [350, 12, 1.5, 71], 500);
const TOMATE = prod('P-tomate', 'Tomate frito', 'g', [85, 1.4, 4.3, 9.5], 400);
const ACEITE = prod('P-aceite', 'Aceite de girasol', 'ml', [828, 0, 92, 0], 1000);
const CROISSANT = prod('P-croissant', 'Croissant cacao', 'g', [420, 7, 22, 46], null, 55);
const ARANDANOS = prod('P-nabiu', 'Arándanos', 'g', [57, 0.7, 0.3, 14], 500);
const PECHUGA = prod('P-pit', 'Pechuga entera', 'g', [110, 23, 1.5, 0], null);

// línea del ticket → producto que se escanea para ella
const LINKS: [string, Product][] = [
  ['PACK LLET SEMI', LECHE], ['OUS 12L', HUEVOS], ['MACARRÓ Nº6', MACARRON], ['TOMÀQUET FREGIT', TOMATE], ['OLI DE GIRA-SOL', ACEITE],
  ['CROISSANTS AMB CACAU', CROISSANT], ['NABIU 500 g', ARANDANOS], ['PIT SENCER', PECHUGA],
];

async function day(link: boolean = true) {
  const pantry = createPantry(new InMemoryPantryStorage());
  await pantry.load();
  await pantry.addDrafts(ticketToPantryItems(MOCK_TICKET));
  const products: Product[] = [];
  if (link) {
    for (const [line, p] of LINKS) {
      const item = pantry.getItems().find((i) => i.name === line)!;
      assert.ok(item, `no está la línea ${line} en el ticket de ejemplo`);
      pantry.setProduct(item.id, p);
      products.push(p);
    }
  }
  const foodLog = createFoodLog(new InMemoryFoodLogStorage());
  await foodLog.load();
  const qty = (line: string) => pantry.getItems().find((i) => i.name === line || i.product?.name === line)?.quantity;
  /** Como "Registrar" de la pantalla: resuelve, descuenta del stock y apunta en el diario. */
  function eat(phrase: string) {
    const results = parseMealText(phrase).map((p) => ({ p, r: resolveFood(p, { pantry: pantry.getItems(), products }) }));
    for (const { r } of results) {
      if (r.status !== 'ready') continue;
      const token = r.deduction ? pantry.consume(r.deduction.itemId, r.deduction.delta) : null;
      foodLog.add([{ raw: phrase, name: r.product.name, productId: r.product.id, amount: r.grams, basis: r.product.basis, macros: r.macros, consumed: token }]);
    }
    return results.map((x) => x.r);
  }
  const total = (): MealTotals => sumTotals(foodLog.getEntries().map((e) => e.macros));
  return { pantry, products, foodLog, eat, total, qty };
}

const ready = (r: Resolution) => {
  assert.equal(r.status, 'ready', `esperaba ready y fue ${r.status}`);
  return r as Extract<Resolution, { status: 'ready' }>;
};

test('desayuno: "dos croissants y un vaso de leche" → macros exactos y stock descontado', async () => {
  const d = await day();
  const [croissants, leche] = d.eat('para desayunar dos croissants y un vaso de leche').map(ready);
  // 2 × 55 g = 110 g de un croissant de 420 kcal/100 g
  assert.deepEqual(croissants!.macros, { kcal: 462, protein: 7.7, fat: 24.2, carbs: 50.6 });
  assert.equal(croissants!.grams, 110);
  // un vaso = 200 ml de leche de 46 kcal/100 ml
  assert.deepEqual(leche!.macros, { kcal: 92, protein: 6.6, fat: 3.2, carbs: 9.6 });
  assert.deepEqual(d.total(), { kcal: 554, protein: 14.3, fat: 27.4, carbs: 60.2 });
  // los 2 croissants del ticket se acaban (la línea desaparece) y de la leche queda 1 − 200/1000
  assert.equal(d.qty('CROISSANTS AMB CACAU'), undefined);
  assert.equal(d.qty('Leche semidesnatada'), 0.8);
});

test('"croissants de chocolate" casa con "CROISSANTS AMB CACAU" del ticket', async () => {
  const d = await day();
  const [r] = d.eat('un croissant de chocolate');
  assert.equal(ready(r!).product.id, 'P-croissant');
});

test('comida: macarrones con tomate frito y una cucharada de aceite, todo en una frase', async () => {
  const d = await day();
  const rs = d.eat('me he comido 200 gramos de macarrones crudos con 100 gramos de tomate frito y una cucharada de aceite de girasol').map(ready);
  assert.equal(rs.length, 3);
  assert.deepEqual(rs[0]!.macros, { kcal: 700, protein: 24, fat: 3, carbs: 142 }); // 200 g
  assert.deepEqual(rs[1]!.macros, { kcal: 85, protein: 1.4, fat: 4.3, carbs: 9.5 }); // 100 g
  assert.deepEqual(rs[2]!.macros, { kcal: 124, protein: 0, fat: 13.8, carbs: 0 }); // 15 ml de 828 kcal/100 ml
  assert.deepEqual(d.total(), { kcal: 909, protein: 25.4, fat: 21.1, carbs: 151.5 });
  assert.equal(d.qty('Macarrones nº 6'), 0.6); // 1 − 200/500
  assert.equal(d.qty('Tomate frito'), 0.75); // 1 − 100/400
  assert.equal(d.qty('Aceite de girasol'), 1.985); // 2 − 15/1000
});

test('huevos: "dos huevos" son 2 × 63 g y gastan 126/756 de la docena', async () => {
  const d = await day();
  const [r] = d.eat('dos huevos').map(ready);
  assert.equal(r!.grams, 126);
  assert.deepEqual(r!.macros, { kcal: 180, protein: 15.9, fat: 12, carbs: 0.9 });
  assert.equal(d.qty('Huevos L'), 3.833); // 4 docenas − 0,167
});

test('fruta a peso: medio kilo de arándanos se acaba el envase de 500 g', async () => {
  const d = await day();
  const [r] = d.eat('medio kilo de arándanos').map(ready);
  assert.deepEqual(r!.macros, { kcal: 285, protein: 3.5, fat: 1.5, carbs: 70 });
  assert.equal(d.qty('Arándanos'), undefined);
});

test('carne a peso del ticket (kg): 150 g descuentan 0,15 kg de 0,893', async () => {
  const d = await day();
  const [r] = d.eat('150 g de pechuga cruda').map(ready);
  assert.deepEqual(r!.macros, { kcal: 165, protein: 34.5, fat: 2.3, carbs: 0 });
  assert.equal(d.qty('Pechuga entera'), 0.743);
});

test('si comes más de lo que queda: macros de lo comido, y el stock llega a 0 sin quedar negativo', async () => {
  const d = await day();
  const [r] = d.eat('un kilo y medio de macarrones crudos').map(ready);
  assert.equal(r!.grams, 1500);
  assert.equal(r!.macros.kcal, 5250);
  assert.equal(r!.deduction!.short, true);
  assert.equal(d.qty('Macarrones nº 6'), undefined); // 1 envase = 500 g, se acabó
});

test('deshacer un registro devuelve exactamente lo descontado', async () => {
  const d = await day();
  d.eat('200 g de macarrones crudos');
  assert.equal(d.qty('Macarrones nº 6'), 0.6);
  const entry = d.foodLog.getEntries()[0]!;
  const gone = d.foodLog.remove(entry.id)!;
  d.pantry.unconsume(gone.consumed!);
  assert.equal(d.qty('Macarrones nº 6'), 1);
  assert.deepEqual(d.total(), { kcal: 0, protein: 0, fat: 0, carbs: 0 });
});

test('un día entero suma bien y el stock queda coherente', async () => {
  const d = await day();
  d.eat('dos croissants y un vaso de leche');
  d.eat('200 g de macarrones crudos con 100 g de tomate frito');
  d.eat('dos huevos y 150 g de pechuga cruda');
  // 462+92 + 700+85 + 180+165 = 1684 kcal
  assert.equal(d.total().kcal, 1684);
  assert.equal(d.total().protein, 7.7 + 6.6 + 24 + 1.4 + 15.9 + 34.5);
  assert.equal(d.foodLog.getEntries().length, 6);
});

test('ticket sin escanear: lo dicho en castellano encuentra la línea en catalán y pide escanear SOLO esa', async () => {
  const d = await day(false);
  const cases: [string, string][] = [
    ['200 ml de leche', 'PACK LLET SEMI'],
    ['100 g de tomate frito', 'TOMÀQUET FREGIT'],
    ['una cucharada de aceite de girasol', 'OLI DE GIRA-SOL'],
    ['25 g de chocolate negro', 'XOCOLATA NEGRA'],
    ['un batido de chocolate', 'BATUT DE XOCOLATA'],
    ['30 g de mantequilla', 'MANTEGA AMB SAL'],
    ['dos rebanadas de pan', 'PA BLANC S/CROSTA'],
    ['una hamburguesa de cerdo', 'BURGER MEAT PORC'],
  ];
  for (const [phrase, line] of cases) {
    const [r] = d.eat(phrase);
    assert.equal(r!.status, 'needs_scan', `"${phrase}" → ${r!.status}`);
    if (r!.status === 'needs_scan') assert.equal(r!.pantryItem.name, line, `"${phrase}"`);
  }
  assert.equal(d.foodLog.getEntries().length, 0); // nada se registra sin datos
});

test('"queso" puede ser cuatro líneas: pregunta cuál; con "burgos 0%" ya sabe', async () => {
  const d = await day(false);
  const [a] = d.eat('30 g de queso');
  assert.equal(a!.status, 'ambiguous');
  const [b] = d.eat('30 g de queso burgos 0%');
  assert.equal(b!.status, 'needs_scan');
  if (b!.status === 'needs_scan') assert.equal(b!.pantryItem.name, 'FORMATGE BURGOS 0%');
});

test('algo que no se compró: desconocido, sin inventar nada', async () => {
  const d = await day(false);
  const [r] = d.eat('una pizza barbacoa');
  assert.equal(r!.status, 'unknown');
});

test('sin despensa (solo productos escaneados): macros contados y nada que descontar', async () => {
  const products = [LECHE, MACARRON];
  const [a, b] = parseMealText('200 ml de leche y 200 g de macarrones crudos').map((p) => resolveFood(p, { pantry: [], products }));
  assert.equal(ready(a!).deduction, null);
  assert.equal(ready(a!).noDeductionReason, 'not_in_pantry');
  assert.equal(ready(b!).macros.kcal, 700);
  assert.deepEqual(sumTotals([ready(a!).macros, ready(b!).macros]), { kcal: 792, protein: 30.6, fat: 6.2, carbs: 151.6 });
});

test('robustez: ninguna combinación de cantidades, alimentos y conectores da NaN, negativos ni se rompe', async () => {
  const d = await day();
  const quantities = ['', '100 g de', '1,5 kg de', 'medio kilo de', 'un cuarto de litro de', 'dos', 'tres cuartos de kilo de', 'una cucharada de', 'un vaso de', '2 y media tazas de', 'un puñado de', 'una lata de', 'ciento veinte gramos de', '0 g de', '250ml de'];
  const foods = ['leche', 'huevos', 'macarrones', 'queso', 'aceite de girasol', 'yogur griego', 'pan', 'plátano', 'nueces', 'café con leche', 'x'];
  const joins = [', ', ' y ', ' con ', ' y luego ', ' + '];
  let checked = 0;
  for (const q1 of quantities) {
    for (const f1 of foods) {
      for (const j of joins) {
        const phrase = `me he comido ${q1} ${f1}${j}${quantities[(checked + 3) % quantities.length]} ${foods[(checked + 5) % foods.length]}`;
        for (const p of parseMealText(phrase)) {
          if (p.amount.type === 'metric') assert.ok(Number.isFinite(p.amount.value) && p.amount.value >= 0, phrase);
          else assert.ok(Number.isFinite(p.amount.count) && p.amount.count > 0, phrase);
          assert.ok(p.query.length > 0, phrase);
          const r = resolveFood(p, { pantry: d.pantry.getItems(), products: d.products });
          if (r.status === 'ready') {
            for (const v of Object.values(r.macros)) assert.ok(Number.isFinite(v) && v >= 0, `${phrase}: macros ${JSON.stringify(r.macros)}`);
            assert.ok(Number.isFinite(r.grams) && r.grams >= 0, phrase);
            if (r.deduction) assert.ok(r.deduction.delta > 0, `${phrase}: descuento ${r.deduction.delta}`);
          }
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 500);
});
