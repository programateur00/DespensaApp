import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LabelReadError, parseModelJson, readNutritionLabel } from '../src/core/labelReader';
import { createAnthropicModelCall } from '../backend/anthropicModelCall';

const GOOD_TEXT = `Valor energético 250 kcal
Grasas 12 g
Hidratos de carbono 28 g
Proteínas 7,5 g`;

const GOOD_JSON = JSON.stringify({
  basis: 'g',
  servingSize: 30,
  kcal: 360,
  protein: 8,
  fat: 10,
  saturatedFat: 2,
  carbs: 60,
  sugars: 5,
  fiber: 3,
  salt: 0.5,
});

test('OCR con lectura buena: no llama al modelo', async () => {
  let modelCalls = 0;
  const r = await readNutritionLabel(
    { imageUri: 'file://a.jpg', imageBase64: 'AAAA' },
    {
      recognizeText: async () => GOOD_TEXT,
      callModel: async () => (modelCalls++, GOOD_JSON),
    },
  );
  assert.equal(r.source, 'label_ocr');
  assert.equal(r.macros.kcal, 250);
  assert.equal(modelCalls, 0);
});

test('OCR incompleto: respaldo con el modelo', async () => {
  const r = await readNutritionLabel(
    { imageUri: 'file://a.jpg', imageBase64: 'AAAA' },
    { recognizeText: async () => 'Grasas 12 g', callModel: async () => GOOD_JSON },
  );
  assert.equal(r.source, 'label_llm');
  assert.equal(r.macros.kcal, 360);
  assert.equal(r.servingSize, 30);
});

test('si el modelo falla, devuelve la lectura parcial del OCR', async () => {
  const r = await readNutritionLabel(
    { imageUri: 'file://a.jpg', imageBase64: 'AAAA' },
    {
      recognizeText: async () => 'Grasas 12 g',
      callModel: async () => {
        throw new Error('sin red');
      },
    },
  );
  assert.equal(r.source, 'label_ocr');
  assert.equal(r.macros.fat, 12);
  assert.ok(r.missing.length > 0);
});

test('si el OCR lanza error, usa el modelo', async () => {
  const r = await readNutritionLabel(
    { imageUri: 'file://a.jpg', imageBase64: 'AAAA' },
    {
      recognizeText: async () => {
        throw new Error('ML Kit no disponible');
      },
      callModel: async () => GOOD_JSON,
    },
  );
  assert.equal(r.source, 'label_llm');
});

test('sin lectores o sin imagen → LabelReadError', async () => {
  await assert.rejects(() => readNutritionLabel({ imageUri: 'x' }, {}), LabelReadError);
  await assert.rejects(
    () =>
      readNutritionLabel(
        { imageUri: 'x' },
        {
          recognizeText: async () => {
            throw new Error('boom');
          },
        },
      ),
    LabelReadError,
  );
});

test('parseModelJson: tolera texto/markdown alrededor y valida números', () => {
  const r = parseModelJson('Aquí tienes:\n```json\n' + GOOD_JSON + '\n```');
  assert.equal(r.macros.protein, 8);
  assert.equal(r.confidence, 'high');

  const bad = parseModelJson('{"kcal": "250", "protein": -3, "fat": "abc", "carbs": null}');
  assert.equal(bad.macros.kcal, 250);
  assert.equal(bad.macros.protein, null); // negativo → descartado
  assert.equal(bad.macros.fat, null);
  assert.equal(bad.confidence, 'low');

  assert.throws(() => parseModelJson('no hay json'), LabelReadError);
  assert.throws(() => parseModelJson('{roto'), LabelReadError);
});

test('createAnthropicModelCall: forma de la petición y extracción del texto', async () => {
  let seen: { url: string; headers: Record<string, string>; body: any } | null = null;
  const call = createAnthropicModelCall({
    apiKey: 'sk-test',
    fetchImpl: async (url, init) => {
      seen = {
        url: String(url),
        headers: init?.headers as Record<string, string>,
        body: JSON.parse(String(init?.body)),
      };
      return new Response(JSON.stringify({ content: [{ type: 'text', text: GOOD_JSON }] }), { status: 200 });
    },
  });
  const out = await call({ imageBase64: 'QUJD', mediaType: 'image/png', prompt: 'P' });
  assert.equal(out, GOOD_JSON);
  assert.equal(seen!.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen!.headers['x-api-key'], 'sk-test');
  assert.equal(seen!.body.model, 'claude-sonnet-5-5');
  assert.equal(seen!.body.messages[0].content[0].source.media_type, 'image/png');
  assert.equal(seen!.body.messages[0].content[1].text, 'P');

  const failing = createAnthropicModelCall({
    apiKey: 'k',
    fetchImpl: async () => new Response('{}', { status: 429 }),
  });
  await assert.rejects(() => failing({ imageBase64: 'A', mediaType: 'image/jpeg', prompt: 'P' }), /429/);
});

import { linesToRows } from '../src/core/ocrRows';

test('OCR por columnas: reconstruye filas por posición y lee la tabla', async () => {
  const f = (top: number, left: number, text: string) => ({ text, frame: { top, left, width: 80, height: 20 } });
  // ML Kit en orden de columnas: primero etiquetas, luego valores.
  const lines = [
    f(10, 0, 'Valor energético'), f(40, 0, 'Grasas'), f(70, 0, 'Hidratos de carbono'), f(100, 0, 'Proteínas'),
    f(12, 200, '250 kcal'), f(42, 200, '12 g'), f(72, 200, '28 g'), f(102, 200, '7,5 g'),
  ];
  const rows = linesToRows(lines);
  assert.equal(rows.split('\n').length, 4);
  const r = await readNutritionLabel({ imageUri: 'file://a.jpg' }, { recognizeText: async () => [lines.map((l) => l.text).join('\n'), rows] });
  assert.equal(r.macros.kcal, 250);
  assert.equal(r.macros.fat, 12);
  assert.equal(r.macros.carbs, 28);
  assert.equal(r.macros.protein, 7.5);
});
