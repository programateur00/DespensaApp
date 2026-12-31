import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNutritionText } from '../src/core/nutritionLabelParser';

test('tabla española típica, una línea por nutriente', () => {
  const r = parseNutritionText(`INFORMACIÓN NUTRICIONAL
Por 100 g
Valor energético 1046 kJ / 250 kcal
Grasas 12 g
de las cuales saturadas 3,5 g
Hidratos de carbono 28 g
de los cuales azúcares 5,2 g
Fibra alimentaria 2,1 g
Proteínas 7,5 g
Sal 1,1 g`);
  assert.equal(r.macros.kcal, 250);
  assert.equal(r.macros.fat, 12);
  assert.equal(r.macros.saturatedFat, 3.5);
  assert.equal(r.macros.carbs, 28);
  assert.equal(r.macros.sugars, 5.2);
  assert.equal(r.macros.fiber, 2.1);
  assert.equal(r.macros.protein, 7.5);
  assert.equal(r.macros.salt, 1.1);
  assert.deepEqual(r.missing, []);
  assert.equal(r.confidence, 'high');
  assert.equal(r.basis, 'g');
});

test('dos columnas (por 100 g y por ración): usa la de 100 g', () => {
  const r = parseNutritionText(`Valores medios   por 100 g   por ración (30 g)
Valor energético  1500 kJ/360 kcal  450 kJ/108 kcal
Grasas  10 g  3 g
Hidratos de carbono  60 g  18 g
Proteínas  8 g  2,4 g
Sal  0,5 g  0,15 g`);
  assert.equal(r.macros.kcal, 360);
  assert.equal(r.macros.fat, 10);
  assert.equal(r.macros.carbs, 60);
  assert.equal(r.macros.protein, 8);
  assert.equal(r.servingSize, 30);
});

test('columnas invertidas (ración primero, 100 g después)', () => {
  const r = parseNutritionText(`por ración (30 g)   por 100 g
Valor energético 450 kJ/108 kcal  1500 kJ/360 kcal
Grasas 3 g  10 g
Hidratos de carbono 18 g  60 g
Proteínas 2,4 g  8 g`);
  assert.equal(r.macros.kcal, 360);
  assert.equal(r.macros.fat, 10);
  assert.equal(r.macros.carbs, 60);
  assert.equal(r.macros.protein, 8);
});

test('ignora la columna de %VRN', () => {
  const r = parseNutritionText(`Por 100 g   %VRN*
Grasas 12 g  17%
Hidratos de carbono 28 g  11%
Proteínas 7,5 g  15%
Valor energético 250 kcal`);
  assert.equal(r.macros.fat, 12);
  assert.equal(r.macros.carbs, 28);
  assert.equal(r.macros.protein, 7.5);
});

test('solo kJ: calcula kcal', () => {
  const r = parseNutritionText(`Energía 1046 kJ
Grasas 12 g
Hidratos de carbono 28 g
Proteínas 7,5 g`);
  assert.equal(r.macros.kcal, 250);
});

test('"<0,5 g" cuenta como 0 y mg se pasa a gramos', () => {
  const r = parseNutritionText(`Valor energético 20 kcal
Grasas <0,5 g
Hidratos de carbono 3 g
Proteínas 1 g
Sal 400 mg`);
  assert.equal(r.macros.fat, 0);
  assert.equal(r.macros.salt, 0.4);
});

test('saturadas y azúcares en la misma línea que el padre', () => {
  const r = parseNutritionText(`Valor energético 250 kcal
Grasas 12 g de las cuales saturadas 3,5 g
Hidratos de carbono 28 g de los cuales azúcares 5,2 g
Proteínas 7,5 g`);
  assert.equal(r.macros.fat, 12);
  assert.equal(r.macros.saturatedFat, 3.5);
  assert.equal(r.macros.carbs, 28);
  assert.equal(r.macros.sugars, 5.2);
});

test('OCR por columnas: etiquetas primero, valores después', () => {
  const r = parseNutritionText(`Valor energético
Grasas
Hidratos de carbono
Proteínas
250 kcal
12 g
28 g
7,5 g`);
  assert.equal(r.macros.kcal, 250);
  assert.equal(r.macros.fat, 12);
  assert.equal(r.macros.carbs, 28);
  assert.equal(r.macros.protein, 7.5);
});

test('en inglés y por 100 ml', () => {
  const r = parseNutritionText(`Nutrition facts per 100 ml
Energy 180 kJ / 43 kcal
Fat 1.0 g
of which saturates 0.6 g
Carbohydrate 6.0 g
of which sugars 6.0 g
Protein 3.4 g
Salt 0.1 g`);
  assert.equal(r.basis, 'ml');
  assert.equal(r.macros.kcal, 43);
  assert.equal(r.macros.fat, 1);
  assert.equal(r.macros.saturatedFat, 0.6);
  assert.equal(r.macros.sugars, 6);
  assert.equal(r.macros.protein, 3.4);
});

test('texto sin tabla: todo faltante y confianza baja', () => {
  const r = parseNutritionText('Ingredientes: harina de trigo, agua, sal.');
  assert.deepEqual(r.missing.sort(), ['carbs', 'fat', 'kcal', 'protein']);
  assert.equal(r.confidence, 'low');
});

test('lectura incoherente baja la confianza pero no descarta datos', () => {
  const r = parseNutritionText(`Valor energético 900 kcal
Grasas 5 g
Hidratos de carbono 10 g
Proteínas 2 g`);
  assert.equal(r.macros.kcal, 900);
  assert.notEqual(r.confidence, 'high');
  assert.ok(r.warnings.length >= 1);
});

// ── Muestras de tablas como las devuelve un OCR de verdad (castellano, catalán, inglés, columnas, ruido) ──
import { parseNutritionText as parseSample } from '../src/core/nutritionLabelParser';

const SAMPLES: [string, string, Record<string, number | null>, 'g' | 'ml'][] = [
  [
    'castellano',
    'INFORMACIÓN NUTRICIONAL Por 100 g\nValor energético 1.046 kJ / 250 kcal\nGrasas 12 g\nde las cuales saturadas 5,1 g\nHidratos de carbono 28 g\nde los cuales azúcares 14 g\nFibra alimentaria 2,1 g\nProteínas 7,5 g\nSal 1,1 g',
    { kcal: 250, fat: 12, saturatedFat: 5.1, carbs: 28, sugars: 14, fiber: 2.1, protein: 7.5, salt: 1.1 },
    'g',
  ],
  [
    'catalán',
    'Informació nutricional\nPer 100 g\nValor energètic 1046 kJ / 250 kcal\nGreixos 12 g\ndels quals saturats 5,1 g\nHidrats de carboni 28 g\ndels quals sucres 14 g\nFibra alimentària 2,1 g\nProteïnes 7,5 g\nSal 1,1 g',
    { kcal: 250, fat: 12, saturatedFat: 5.1, carbs: 28, sugars: 14, fiber: 2.1, protein: 7.5, salt: 1.1 },
    'g',
  ],
  [
    'etiqueta y valor en líneas separadas',
    'Por 100 g\nValor energético\n1046 kJ / 250 kcal\nGrasas\n12 g\nde las cuales saturadas\n5,1 g\nHidratos de carbono\n28 g\nde los cuales azúcares\n14 g\nProteínas\n7,5 g\nSal\n1,1 g',
    { kcal: 250, fat: 12, saturatedFat: 5.1, carbs: 28, sugars: 14, protein: 7.5, salt: 1.1 },
    'g',
  ],
  [
    'dos columnas: se toma "por 100 g", no "por ración"',
    'Valores medios Por 100 g Por ración (30 g)\nValor energético 1046 kJ / 250 kcal 314 kJ / 75 kcal\nGrasas 12 g 3,6 g\nHidratos de carbono 28 g 8,4 g\nProteínas 7,5 g 2,3 g\nSal 1,1 g 0,3 g',
    { kcal: 250, fat: 12, carbs: 28, protein: 7.5, salt: 1.1 },
    'g',
  ],
  [
    'inglés',
    'Nutrition facts per 100g\nEnergy 1046kJ/250kcal\nFat 12g\nof which saturates 5.1g\nCarbohydrate 28g\nof which sugars 14g\nFibre 2.1g\nProtein 7.5g\nSalt 1.1g',
    { kcal: 250, fat: 12, saturatedFat: 5.1, carbs: 28, sugars: 14, fiber: 2.1, protein: 7.5, salt: 1.1 },
    'g',
  ],
  [
    'errores típicos del OCR (kcaI, "carbone", sin espacio)',
    'Valor energético 1046 kJ/ 250 kcaI\nGrasas 12,0 g\nHidratos de carbone 28,0 g\nProteinas 7,5g\nSal 1,1 g',
    { kcal: 250, fat: 12, carbs: 28, protein: 7.5, salt: 1.1 },
    'g',
  ],
  [
    'bebida por 100 ml',
    'Valores medios por 100 ml\nEnergía 189 kJ / 45 kcal\nGrasas 1,6 g\nHidratos de carbono 4,8 g\nProteínas 3,3 g\nSal 0,1 g',
    { kcal: 45, fat: 1.6, carbs: 4.8, protein: 3.3, salt: 0.1 },
    'ml',
  ],
  [
    'energía con paréntesis y "carbohidratos"',
    'Información nutricional media por 100 g\nEnergía 1046 kJ (250 kcal)\nGrasas 12 g\nCarbohidratos 28 g\nProteína 7,5 g',
    { kcal: 250, fat: 12, carbs: 28, protein: 7.5 },
    'g',
  ],
];

for (const [name, text, expected, basis] of SAMPLES) {
  test(`tabla real: ${name}`, () => {
    const r = parseSample(text);
    for (const [k, v] of Object.entries(expected)) assert.equal((r.macros as unknown as Record<string, number | null>)[k], v, `${name}: ${k}`);
    assert.equal(r.basis, basis);
    assert.deepEqual(r.missing, []);
  });
}
