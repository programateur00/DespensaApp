import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createThemeMode, InMemoryThemeStorage, nextMode, resolveScheme } from '../src/core/themeMode';

test('"Auto" sigue al sistema y, si no se sabe, es claro', () => {
  assert.equal(resolveScheme('system', 'dark'), 'dark');
  assert.equal(resolveScheme('system', 'light'), 'light');
  assert.equal(resolveScheme('system', null), 'light');
  assert.equal(resolveScheme('system', undefined), 'light');
});

test('claro y oscuro mandan sobre el sistema', () => {
  assert.equal(resolveScheme('light', 'dark'), 'light');
  assert.equal(resolveScheme('dark', 'light'), 'dark');
});

test('el modo da la vuelta: Auto → Claro → Oscuro → Auto', () => {
  assert.equal(nextMode('system'), 'light');
  assert.equal(nextMode('light'), 'dark');
  assert.equal(nextMode('dark'), 'system');
});

test('el modo se guarda, avisa a quien escucha y se recupera al arrancar', async () => {
  const storage = new InMemoryThemeStorage();
  const a = createThemeMode(storage);
  let calls = 0;
  a.subscribe(() => calls++);
  a.cycle();
  assert.equal(a.getMode(), 'light');
  a.set('dark');
  assert.equal(calls, 2);
  assert.equal(storage.value, 'dark');
  a.set('dark'); // sin cambio: no avisa
  assert.equal(calls, 2);

  const b = createThemeMode(storage);
  assert.equal(b.getMode(), 'system');
  await b.load();
  assert.equal(b.getMode(), 'dark');
});

test('un valor guardado raro se ignora y falla el almacenamiento sin romper', async () => {
  const s = new InMemoryThemeStorage();
  s.value = 'fucsia';
  const a = createThemeMode(s);
  await a.load();
  assert.equal(a.getMode(), 'system');

  const broken = createThemeMode({ load: async () => { throw new Error('x'); }, save: async () => { throw new Error('y'); } });
  await broken.load();
  broken.set('dark'); // el fallo al guardar no se propaga
  assert.equal(broken.getMode(), 'dark');
});

test('si el usuario elige antes de que cargue lo guardado, manda su elección', async () => {
  const s = new InMemoryThemeStorage();
  s.value = 'dark';
  const a = createThemeMode(s);
  a.set('light');
  await a.load();
  assert.equal(a.getMode(), 'light');
});

import { createUsePantry, InMemorySettingStorage } from '../src/core/settings';

test('usar despensa: por defecto sí, se recuerda y avisa al cambiar', async () => {
  const st = new InMemorySettingStorage();
  const a = createUsePantry(st);
  assert.equal(a.get(), true);
  let calls = 0;
  a.subscribe(() => calls++);
  a.toggle();
  assert.equal(a.get(), false);
  assert.equal(st.value, '0');
  a.set(false); // sin cambio: no avisa
  assert.equal(calls, 1);

  const b = createUsePantry(st);
  await b.load();
  assert.equal(b.get(), false);
  b.toggle();
  assert.equal(st.value, '1');
});

test('usar despensa: un valor guardado raro se ignora y lo elegido antes de cargar manda', async () => {
  const st = new InMemorySettingStorage();
  st.value = 'quizá';
  const a = createUsePantry(st);
  await a.load();
  assert.equal(a.get(), true);

  st.value = '0';
  const b = createUsePantry(st);
  b.set(true);
  await b.load();
  assert.equal(b.get(), true);
});
