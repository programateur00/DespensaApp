/**
 * @format
 */

import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import App from '../App';

const g = globalThis as any;
const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
const tap = (r: ReactTestRenderer.ReactTestRenderer, id: string) =>
  act(async () => r.root.findByProps({ testID: id }).props.onPress());

async function mount() {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<App />);
  });
  return r;
}

test('arranca en la Despensa y NO pide la cámara hasta abrir Escanear', async () => {
  g.__permission = { hasPermission: false, canRequestPermission: true, requestPermission: jest.fn(async () => true) };
  const r = await mount();
  expect(has(r, 'pantry-screen')).toBe(true);
  expect(g.__permission.requestPermission).not.toHaveBeenCalled();

  await tap(r, 'tab-escanear');
  expect(has(r, 'permission-gate')).toBe(true);
  expect(g.__permission.requestPermission).toHaveBeenCalledTimes(1); // sin tocar ningún botón
  await act(async () => r.unmount());
});

test('Escanear: cámara encendida; al ir a otra pestaña se apaga y al volver se enciende', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const r = await mount();
  await tap(r, 'tab-escanear');
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(true);

  await tap(r, 'tab-recetas');
  expect(has(r, 'recetas-screen')).toBe(true);
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(false);

  await tap(r, 'tab-escanear');
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(true);
  await act(async () => r.unmount());
});

test('las cuatro pestañas se pueden abrir; Comer conserva lo escrito al ir a Escanear y volver', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const r = await mount();
  expect(has(r, 'tab-ticket')).toBe(false); // la primera versión no lleva Ticket
  await tap(r, 'tab-recetas');
  expect(has(r, 'recetas-screen')).toBe(true);
  await tap(r, 'tab-comer');
  expect(has(r, 'comer-screen')).toBe(true);
  await act(async () => r.root.findByProps({ testID: 'input-meal' }).props.onChangeText('100 g de yogur'));
  await tap(r, 'tab-escanear');
  await tap(r, 'tab-comer');
  expect(r.root.findByProps({ testID: 'input-meal' }).props.value).toBe('100 g de yogur');
  await tap(r, 'tab-despensa');
  expect(has(r, 'pantry-screen')).toBe(true);
  await act(async () => r.unmount());
});

test('"Solo escanear" quita Despensa, deja Productos y se acuerda al reabrir la app', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  let r = await mount();
  expect(has(r, 'tab-despensa')).toBe(true);
  await tap(r, 'btn-settings');
  await tap(r, 'pantry-off');
  await tap(r, 'settings-close');
  expect(has(r, 'tab-despensa')).toBe(false);
  expect(has(r, 'tab-productos')).toBe(true);
  expect(has(r, 'tab-comer')).toBe(true);
  expect(has(r, 'productos-screen')).toBe(true);
  await act(async () => r.unmount());

  // reabrir: sigue sin despensa y arranca en Productos en vez de en una pantalla que ya no existe
  r = await mount();
  expect(has(r, 'tab-despensa')).toBe(false);
  expect(has(r, 'pantry-screen')).toBe(false);
  expect(has(r, 'productos-screen')).toBe(true);

  // volver a activarla devuelve las pestañas
  await tap(r, 'btn-settings');
  await tap(r, 'pantry-on');
  await tap(r, 'settings-close');
  expect(has(r, 'tab-despensa')).toBe(true);
  await act(async () => r.unmount());
});

test('lo escaneado aparece en Productos al abrir la pestaña', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const { asyncStorageProductStore } = require('../src/storage');
  await asyncStorageProductStore.put({
    id: 'X1', barcode: 'X1', name: 'Cola Zero', brand: null, basis: 'ml', packageSize: 330,
    macros100g: { kcal: 0, protein: 0, fat: 0, saturatedFat: null, carbs: 0, sugars: null, fiber: null, salt: null },
    servingSize: null, source: 'openfoodfacts', complete: true, learnedAt: '2026-01-01',
  });
  const r = await mount();
  expect(has(r, 'tab-productos')).toBe(false); // con despensa, el catálogo vive dentro de Despensa
  await tap(r, 'view-catalogo');
  expect(has(r, 'product-X1')).toBe(true);
  await asyncStorageProductStore.remove('X1');
  await act(async () => r.unmount());
});

test('en la app real, una línea sin datos en Comer se escanea ahí mismo (código o foto de la tabla)', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const r = await mount();
  await tap(r, 'tab-comer');
  await act(async () => r.root.findByProps({ testID: 'input-meal' }).props.onChangeText('100 g de requesón'));
  await tap(r, 'btn-analyze');
  expect(has(r, 'btn-photo-0')).toBe(true);
  await tap(r, 'btn-scan-0');
  expect(has(r, 'line-scan')).toBe(true);
  expect(has(r, 'tab-comer')).toBe(true); // seguimos en Comer, no se cambió de pestaña
  await tap(r, 'line-scan-close');
  expect(has(r, 'line-scan')).toBe(false);
  await act(async () => r.unmount());
});

test('Despensa | Catálogo: el interruptor alterna las dos vistas y Ajustes sigue a mano', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const r = await mount();
  expect(has(r, 'pantry-screen')).toBe(true);
  expect(has(r, 'btn-settings')).toBe(true);

  await tap(r, 'view-catalogo');
  expect(has(r, 'productos-screen')).toBe(true);
  expect(has(r, 'pantry-screen')).toBe(false);
  expect(has(r, 'view-despensa')).toBe(true); // el interruptor sigue ahí para volver

  await tap(r, 'view-despensa');
  expect(has(r, 'pantry-screen')).toBe(true);
  await act(async () => r.unmount());
});

test('Ajustes muestra la privacidad y el enlace a la política', async () => {
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  const r = await mount();
  await tap(r, 'btn-settings');
  expect(has(r, 'btn-privacy')).toBe(true);
  await tap(r, 'settings-close');
  await act(async () => r.unmount());
});
