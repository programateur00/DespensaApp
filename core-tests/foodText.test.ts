import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMealText, replaceNumberWords } from '../src/core/foodText';

const one = (t: string) => {
  const r = parseMealText(t);
  assert.equal(r.length, 1, `esperaba 1 comida en "${t}" y salieron ${r.length}`);
  return r[0]!;
};

test('peso: "100g de yogur griego"', () => {
  const r = one('100g de yogur griego');
  assert.equal(r.query, 'yogur griego');
  assert.deepEqual(r.amount, { type: 'metric', value: 100, basis: 'g' });
});

test('peso con espacio y mayúsculas, y gramos escritos', () => {
  assert.deepEqual(one('250 Gramos de arroz').amount, { type: 'metric', value: 250, basis: 'g' });
  assert.equal(one('250 Gramos de arroz').query, 'arroz');
});

test('volumen: decimales con coma y litros', () => {
  const r = one('1,5 l de agua');
  assert.deepEqual(r.amount, { type: 'metric', value: 1500, basis: 'ml' });
  assert.equal(r.query, 'agua');
  assert.deepEqual(one('200 ml de leche').amount, { type: 'metric', value: 200, basis: 'ml' });
  assert.deepEqual(one('33 cl de cerveza').amount, { type: 'metric', value: 330, basis: 'ml' });
});

test('medio kilo / un litro', () => {
  assert.deepEqual(one('medio kilo de pollo').amount, { type: 'metric', value: 500, basis: 'g' });
  assert.deepEqual(one('un litro de leche').amount, { type: 'metric', value: 1000, basis: 'ml' });
  assert.equal(one('un litro de leche').query, 'leche');
});

test('varias comidas en una frase, con verbo delante', () => {
  const r = parseMealText('Me he comido 2 huevos y 200 ml de leche, una manzana');
  assert.deepEqual(r.map((x) => x.query), ['huevos', 'leche', 'manzana']);
  assert.deepEqual(r[0]!.amount, { type: 'count', count: 2, packaging: false, word: null });
  assert.deepEqual(r[2]!.amount, { type: 'count', count: 1, packaging: false, word: null });
});

test('"he desayunado" / "para cenar" se ignoran', () => {
  assert.equal(one('he desayunado 40 g de avena').query, 'avena');
  assert.equal(one('para cenar 2 huevos').query, 'huevos');
});

test('envases y porciones', () => {
  const lata = one('2 latas de atún');
  assert.equal(lata.query, 'atun');
  assert.deepEqual(lata.amount, { type: 'count', count: 2, packaging: true, word: 'lata' });
  const pan = one('3 rebanadas de pan');
  assert.equal(pan.query, 'pan');
  assert.deepEqual(pan.amount, { type: 'count', count: 3, packaging: false, word: 'rebanada' });
});

test('medidas de cocina', () => {
  const r = one('una cucharada de aceite de oliva');
  assert.equal(r.query, 'aceite de oliva');
  assert.deepEqual(r.amount, { type: 'metric', value: 15, basis: 'any' });
  assert.deepEqual(one('2 vasos de leche').amount, { type: 'metric', value: 400, basis: 'any' });
});

test('números dictados con letras', () => {
  assert.equal(replaceNumberWords('ciento cincuenta gramos'), '150 gramos');
  assert.equal(replaceNumberWords('treinta y cinco gramos'), '35 gramos');
  assert.equal(replaceNumberWords('doscientos cincuenta y cinco'), '255');
  assert.equal(replaceNumberWords('dos y tres'), '2 y 3');
  assert.deepEqual(one('cien gramos de yogur griego').amount, { type: 'metric', value: 100, basis: 'g' });
  assert.deepEqual(one('treinta y cinco gramos de avena').amount, { type: 'metric', value: 35, basis: 'g' });
  assert.deepEqual(one('dos huevos').amount, { type: 'count', count: 2, packaging: false, word: null });
});

test('"y" entre comidas separa; dentro de un número no', () => {
  const r = parseMealText('treinta y cinco gramos de avena y un plátano');
  assert.deepEqual(r.map((x) => x.query), ['avena', 'platano']);
});

test('vacío o sin comida → nada', () => {
  assert.deepEqual(parseMealText(''), []);
  assert.deepEqual(parseMealText('   '), []);
  assert.deepEqual(parseMealText('he comido'), []);
});

test('un par de / medio', () => {
  assert.deepEqual(one('un par de kiwis').amount, { type: 'count', count: 2, packaging: false, word: null });
  assert.deepEqual(one('medio aguacate').amount, { type: 'count', count: 0.5, packaging: false, word: null });
});

test('"con" entre dos cantidades separa dos alimentos', () => {
  const r = parseMealText('me he comido 200 gramos de macarrones con 100 gramos de tomate frito');
  assert.deepEqual(r.map((x) => x.query), ['macarrones', 'tomate frito']);
  assert.deepEqual(r.map((x) => x.amount), [
    { type: 'metric', value: 200, basis: 'g' },
    { type: 'metric', value: 100, basis: 'g' },
  ]);
  // "con" + número también: pan con 2 huevos
  assert.deepEqual(parseMealText('pan con 2 huevos').map((x) => x.query), ['pan', 'huevos']);
  // pero "café con leche" es un solo alimento
  assert.deepEqual(parseMealText('un café con leche').map((x) => x.query), ['cafe con leche']);
});

test('una taza de leche con dos cucharaditas de cacao son dos cosas', () => {
  const r = parseMealText('una taza de leche con dos cucharaditas de cacao');
  assert.deepEqual(r.map((x) => [x.query, (x.amount as { value: number }).value]), [['leche', 250], ['cacao', 10]]);
});

test('fracciones: cuartos, y medio, y media', () => {
  const v = (t: string) => (one(t).amount as { value: number }).value;
  assert.equal(v('tres cuartos de litro de leche'), 750);
  assert.equal(v('un cuarto de kilo de mozzarella'), 250);
  assert.equal(v('kilo y medio de manzanas'), 1500);
  assert.equal(v('un litro y medio de agua'), 1500);
  assert.equal(v('dos kilos y medio de patatas'), 2500);
  assert.equal(v('dos y media tazas de leche'), 625);
  assert.equal(v('una taza y media de leche'), 375);
  assert.equal(v('1,5 litros de agua'), 1500);
});

test('franjas del día y comidas delante no se cuelan en el nombre', () => {
  assert.equal(one('a media mañana me tomé 30 g de almendras').query, 'almendras');
  assert.equal(one('por la tarde 30 g de almendras').query, 'almendras');
  assert.equal(one('en el desayuno 2 tostadas').query, 'tostadas');
  assert.equal(one('de postre un yogur').query, 'yogur');
});

test('puñado, plato y bol son porciones', () => {
  assert.deepEqual(one('un puñado de nueces').amount, { type: 'count', count: 1, packaging: false, word: 'punado' });
  assert.equal(one('un puñado de nueces').query, 'nueces');
  assert.equal(one('un plato de macarrones').query, 'macarrones');
});

test('gramos: separador de millares español ("1.250 g") y decimales con kg/l', () => {
  const val = (t: string) => (one(t).amount as { value: number }).value;
  assert.equal(val('1.250 g de patata'), 1250);
  assert.equal(val('1250 g de patata'), 1250);
  assert.equal(val('1,250 kg de patata'), 1250);
  assert.equal(val('1.5 kg de pollo'), 1500);
  assert.equal(val('1.5 g de sal'), 1.5);
  assert.equal(val('2.000 ml de agua'), 2000);
  assert.equal(val('250g arroz'), 250);
});

test('docenas: "una docena de huevos", "media docena", "dos docenas"', () => {
  const c = (t: string) => (one(t).amount as { count: number }).count;
  assert.equal(c('una docena de huevos'), 12);
  assert.equal(c('media docena de huevos'), 6);
  assert.equal(c('2 docenas de huevos'), 24);
  assert.equal(one('una docena de huevos').query, 'huevos');
});
