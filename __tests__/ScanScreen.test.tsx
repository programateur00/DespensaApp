import React from 'react';
import { Linking, Vibration } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createOffClient } from '../src/core/openfoodfacts';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { InMemoryProductStore } from '../src/core/store';
import { ScanScreen, Services } from '../src/screens/ScanScreen';

const A = '3017620422003'; // válido
const B = '5449000000996'; // válido
const TABLE_TEXT = `Por 100 g
Valor energético 1046 kJ / 250 kcal
Grasas 12 g
Hidratos de carbono 28 g
Proteínas 7,5 g
Sal 1,1 g`;

const g = globalThis as any;
const mounted: ReactTestRenderer.ReactTestRenderer[] = [];

const offProduct = (name: string) => ({
  status: 1,
  product: {
    product_name: name,
    quantity: '400 g',
    nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, fat_100g: 30.9, carbohydrates_100g: 57.5 },
  },
});

/** La lista de lo escaneado arranca plegada; casi todos los tests trabajan con ella abierta (`list: 'closed'` la deja como al entrar). */
function setup(opts: { fetch?: (url: string) => Response | Promise<Response>; ocr?: string | Error; usePantry?: boolean; list?: 'closed' } = {}) {
  const fetchImpl = jest.fn(async (url: any) => (opts.fetch ?? (() => new Response('{}', { status: 404 })))(String(url)));
  const store = new InMemoryProductStore();
  const recognizeText = jest.fn(async () => {
    if (opts.ocr instanceof Error) throw opts.ocr;
    return opts.ocr ?? TABLE_TEXT;
  });
  const pantryStorage = new InMemoryPantryStorage();
  const pantry = createPantry(pantryStorage);
  const services: Services = {
    off: createOffClient({ userAgent: 'test', fetchImpl: fetchImpl as any }),
    store,
    recognizeText,
    pantry,
  };
  g.__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
  g.__capture = jest.fn(async () => ({ filePath: '/data/cache/photo.jpg' }));

  let r!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    r = ReactTestRenderer.create(<ScanScreen services={services} usePantry={opts.usePantry} />);
  });
  mounted.push(r);
  if (opts.list !== 'closed') {
    act(() => {
      r.root.findAll(n => n.props.testID === 'btn-list-toggle' && typeof n.props.onPress === 'function')[0]?.props.onPress();
    });
  }
  return { r, store, fetchImpl, recognizeText, pantry, pantryStorage };
}

const flush = () => new Promise<void>(res => setTimeout(res, 0));

async function scan(code: string) {
  await act(async () => {
    g.__scanHandler([{ value: code, type: 'ean-13' }]);
    await flush();
  });
}

const flat = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flat).join('');
  return flat(node.children);
};
const screenText = (r: ReactTestRenderer.ReactTestRenderer) => flat(r.toJSON());

const find = (r: ReactTestRenderer.ReactTestRenderer, id: string) =>
  r.root.findAll(n => n.props.testID === id && (typeof n.props.onPress === 'function' || typeof n.props.onChangeText === 'function'))[0];
const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
const press = async (r: ReactTestRenderer.ReactTestRenderer, id: string) => {
  const el = find(r, id);
  if (!el) throw new Error(`No existe el botón ${id}`);
  await act(async () => {
    el.props.onPress();
    await flush();
  });
};
const type = (r: ReactTestRenderer.ReactTestRenderer, id: string, text: string) =>
  act(() => find(r, id)!.props.onChangeText(text));

beforeEach(() => {
  jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
  (Vibration.vibrate as jest.Mock).mockClear(); // RN ya lo trae simulado: el espía puede venir con llamadas viejas
});

// Desmontar al acabar cada test cancela los temporizadores (p. ej. el del aviso "Guardado").
afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()!.unmount();
  });
  jest.restoreAllMocks(); // los espías (vibración, Alert, Linking) no se arrastran entre tests
});

test('sin permiso: pide el permiso él solo al entrar y deja un botón por si se rechaza', async () => {
  const { r } = setup();
  g.__permission = { hasPermission: false, canRequestPermission: true, requestPermission: jest.fn(async () => true) };
  await act(async () => {
    r.update(<ScanScreen services={{} as any} />);
  });
  expect(has(r, 'permission-gate')).toBe(true);
  expect(g.__permission.requestPermission).toHaveBeenCalledTimes(1); // sin tocar nada

  await press(r, 'btn-permission');
  expect(g.__permission.requestPermission).toHaveBeenCalledTimes(2);
});

test('si el permiso se rechazó para siempre no vuelve a pedirlo y el botón lleva a ajustes', async () => {
  const { r } = setup();
  g.__permission = { hasPermission: false, canRequestPermission: false, requestPermission: jest.fn() };
  const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  await act(async () => {
    r.update(<ScanScreen services={{} as any} />);
  });
  expect(g.__permission.requestPermission).not.toHaveBeenCalled();
  expect(screenText(r)).toContain('Abrir ajustes del móvil');
  await press(r, 'btn-permission');
  expect(open).toHaveBeenCalled();
});

test('si pedir el permiso falla, no rompe la pantalla', async () => {
  const { r } = setup();
  g.__permission = {
    hasPermission: false,
    canRequestPermission: true,
    requestPermission: jest.fn(async () => {
      throw new Error('No Activity!');
    }),
  };
  await act(async () => {
    r.update(<ScanScreen services={{} as any} />);
  });
  expect(has(r, 'permission-gate')).toBe(true);
});

test('la cámara muestra "Iniciando…" hasta que llega la imagen, y un error nativo se ve con botón para reintentar', async () => {
  const { r } = setup();
  expect(has(r, 'camera-starting')).toBe(true);

  await act(async () => g.__cameraProps.onPreviewStarted());
  expect(has(r, 'camera-starting')).toBe(false);
  expect(has(r, 'camera-error')).toBe(false);

  await act(async () => g.__cameraProps.onError(new Error('Camera in use by another app')));
  expect(has(r, 'camera-error')).toBe(true);
  expect(screenText(r)).toContain('Camera in use by another app');

  await press(r, 'btn-camera-retry');
  expect(has(r, 'camera-error')).toBe(false);
  expect(has(r, 'camera-starting')).toBe(true);
  expect(r.root.findByProps({ testID: 'camera' })).toBeTruthy();
});

test('con la pestaña Despensa abierta (active=false) la cámara se apaga pero la lista se conserva', async () => {
  const { r, fetchImpl } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await scan(A);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  const services = (r.root.findByType(ScanScreen).props as any).services;
  await act(async () => {
    r.update(<ScanScreen services={services} active={false} />);
  });
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(false);
  expect(screenText(r)).toContain('Nutella');
});

test('teclear el código: consulta OpenFoodFacts y enseña los macros, sin necesidad de la cámara', async () => {
  const { r, fetchImpl } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  type(r, 'input-code', A);
  await press(r, 'btn-search-code');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(String(fetchImpl.mock.calls[0]![0])).toContain(`/product/${A}`);
  expect(screenText(r)).toContain('Nutella');
  expect(find(r, 'input-code')!.props.value).toBe(''); // se limpia para el siguiente

  await press(r, `scan-item-${A}`);
  expect(screenText(r)).toContain('539');
});

test('teclear un código inválido o repetido avisa en vez de callar', async () => {
  const { r } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  type(r, 'input-code', '1234567890123'); // dígito de control incorrecto
  await press(r, 'btn-search-code');
  expect(screenText(r)).toContain('Código no válido');
  expect(screenText(r)).toContain('Todavía no has escaneado nada.');

  type(r, 'input-code', A);
  await press(r, 'btn-search-code');
  type(r, 'input-code', A);
  await press(r, 'btn-search-code');
  expect(screenText(r)).toContain('ya está en la lista');
});

test('un error del lector de códigos se muestra, no se traga', async () => {
  const { r } = setup();
  await act(async () => g.__scannerError(new Error('ML Kit no disponible')));
  expect(screenText(r)).toContain('ML Kit no disponible');
});

test('"Añadir a la despensa" lleva los resueltos a la despensa, vacía la lista y deja los pendientes', async () => {
  const { r, pantry, pantryStorage } = setup({
    fetch: url => (url.includes(A) ? new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) : new Response('{}', { status: 404 })),
  });
  await scan(A);
  await scan(B); // desconocido → pendiente
  expect(screenText(r)).toContain('Añadir 1 a la despensa');

  await press(r, 'btn-add-pantry');
  await pantry.flush();
  expect(pantry.getItems().map(i => i.product?.name)).toEqual(['Nutella']);
  expect(pantryStorage.items).toHaveLength(1);
  expect(screenText(r)).not.toContain('Nutella');
  expect(screenText(r)).toContain(`Código ${B}`); // el pendiente sigue

  // la lista ya no arrastra el lote anterior: se puede volver a escanear lo mismo
  await scan(A);
  expect(screenText(r)).toContain('Nutella');
});

test('se puede quitar un producto de la lista y descartar la lista entera', async () => {
  const { r } = setup({ fetch: url => new Response(JSON.stringify(offProduct(url.includes(A) ? 'Nutella' : 'Cola')), { status: 200 }) });
  await scan(A);
  await scan(B);
  await press(r, 'btn-remove-1');
  expect(screenText(r)).not.toContain('Nutella');
  expect(screenText(r)).toContain('Cola');

  await press(r, 'btn-clear-list');
  expect(screenText(r)).toContain('Todavía no has escaneado nada.');
  expect(has(r, 'btn-add-pantry')).toBe(false);
});

test('escaneo continuo: varios productos seguidos, con vibración, sin salir de la cámara', async () => {
  const { r } = setup({ fetch: url => new Response(JSON.stringify(offProduct(url.includes(A) ? 'Nutella' : 'Cola')), { status: 200 }) });
  await scan(A);
  await scan(B);
  const text = screenText(r);
  expect(text).toContain('Nutella');
  expect(text).toContain('Cola');
  expect(text).toContain('2 escaneados');
  expect(Vibration.vibrate).toHaveBeenCalledTimes(2);
  expect(has(r, 'camera')).toBe(true);
});

test('el mismo código disparado muchas veces solo se añade y consulta una vez', async () => {
  const { r, fetchImpl } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await act(async () => {
    for (let i = 0; i < 5; i++) g.__scanHandler([{ value: A, type: 'ean-13' }]);
    await flush();
  });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(screenText(r)).toContain('1 escaneado');
});

test('tocar un producto resuelto enseña sus macros por 100 g y por envase', async () => {
  const { r } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await scan(A);
  await press(r, `scan-item-${A}`);
  const text = screenText(r);
  expect(has(r, 'product-card')).toBe(true);
  expect(text).toContain('Por 100 g');
  expect(text).toContain('539');
  expect(text).toContain('Envase completo (400 g)');
  expect(text).toContain('2156'); // 539 × 4
});

test('producto desconocido → foto de la tabla → confirmación → queda guardado', async () => {
  const { r, store, recognizeText } = setup();
  await scan(A);
  expect(screenText(r)).toContain('No está en OpenFoodFacts');

  await press(r, 'btn-photo-1');
  expect(has(r, 'shutter')).toBe(true);
  await press(r, 'shutter');

  expect(g.__capture).toHaveBeenCalled();
  expect(recognizeText).toHaveBeenCalledWith('file:///data/cache/photo.jpg');
  expect(has(r, 'confirm-label-card')).toBe(true);
  expect(find(r, 'input-kcal')!.props.value).toBe('250');
  expect(find(r, 'input-protein')!.props.value).toBe('7,5');

  type(r, 'input-name', 'Galletas María');
  await press(r, 'save');

  expect(has(r, 'confirm-label-card')).toBe(false);
  expect(screenText(r)).toContain('Galletas María');
  const saved = await store.getByBarcode(A);
  expect(saved?.name).toBe('Galletas María');
  expect(saved?.macros100g.kcal).toBe(250);
  expect(saved?.source).toBe('label_ocr');
});

test('si el OCR falla, abre la ficha vacía para teclear a mano', async () => {
  const { r, store } = setup({ ocr: new Error('ML Kit no disponible') });
  await scan(A);
  await press(r, 'btn-photo-1');
  await press(r, 'shutter');

  expect(has(r, 'confirm-label-card')).toBe(true);
  expect(find(r, 'input-kcal')!.props.value).toBe('');
  expect(screenText(r)).toContain('No se pudo leer la foto');

  type(r, 'input-name', 'Pan');
  type(r, 'input-kcal', '270');
  type(r, 'input-protein', '8');
  type(r, 'input-fat', '3');
  type(r, 'input-carbs', '50');
  await press(r, 'save');

  const saved = await store.getByBarcode(A);
  expect(saved?.source).toBe('manual');
  expect(saved?.macros100g.kcal).toBe(270);
});

test('sin foto: "Teclear" abre la ficha manual directamente', async () => {
  const { r } = setup();
  await scan(A);
  await press(r, 'btn-type-1');
  expect(has(r, 'confirm-label-card')).toBe(true);
  expect(find(r, 'input-kcal')!.props.value).toBe('');
});

test('si falla la foto, avisa y no se pierde el producto pendiente', async () => {
  const { r } = setup();
  await scan(A);
  await press(r, 'btn-photo-1');
  g.__capture = jest.fn(async () => {
    throw new Error('camera busy');
  });
  await press(r, 'shutter');
  expect(screenText(r)).toContain('No se pudo hacer la foto');
  expect(has(r, 'confirm-label-card')).toBe(false);
  expect(has(r, 'shutter')).toBe(true); // sigue en la cámara para volver a intentarlo
  await press(r, 'label-cancel'); // y al salir, el producto pendiente sigue en la lista
  expect(screenText(r)).toContain(`Código ${A}`);
});

test('sin conexión: queda pendiente y "Reintentar" lo resuelve al volver la red', async () => {
  let online = false;
  const { r } = setup({
    fetch: () => {
      if (!online) throw new TypeError('offline');
      return new Response(JSON.stringify(offProduct('Nutella')), { status: 200 });
    },
  });
  await scan(A);
  expect(screenText(r)).toContain('No se pudo consultar OpenFoodFacts');

  online = true;
  await press(r, 'btn-retry-1');
  expect(screenText(r)).toContain('Nutella');
});

test('producto sin código: se da de alta a mano y aparece en la lista', async () => {
  const { r, store } = setup();
  await press(r, 'btn-nocode');
  expect(has(r, 'shutter')).toBe(true);
  await press(r, 'label-type');

  type(r, 'input-name', 'Pan a granel');
  type(r, 'input-kcal', '270');
  type(r, 'input-protein', '8');
  type(r, 'input-fat', '3');
  type(r, 'input-carbs', '50');
  await press(r, 'save');

  expect(screenText(r)).toContain('Pan a granel');
  expect(store.all()[0]?.id).toMatch(/^manual:/);
});

test('mientras se fotografía la tabla no se registran códigos de fondo', async () => {
  const { r, fetchImpl } = setup();
  await scan(A);
  await press(r, 'btn-photo-1');
  fetchImpl.mockClear();
  await scan(B);
  expect(fetchImpl).not.toHaveBeenCalled();
});

test('Terminar pausa la cámara, Seguir escaneando la reactiva; Deshacer quita el último', async () => {
  const { r } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await scan(A);
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(true);

  await press(r, 'btn-finish');
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(false);
  expect(screenText(r)).toContain('Escaneo en pausa');
  await scan(B); // en pausa no se procesa nada
  expect(screenText(r)).not.toContain('Cola');

  await press(r, 'btn-resume');
  expect(r.root.findByProps({ testID: 'camera' }).props.isActive).toBe(true);

  await press(r, 'btn-undo');
  expect(screenText(r)).toContain('Todavía no has escaneado nada.');
});


test('sin despensa: lo escaneado queda guardado en Productos y no hay botón de añadir a la despensa', async () => {
  const { r, store, pantry } = setup({
    usePantry: false,
    fetch: url => new Response(JSON.stringify(offProduct(url.includes(A) ? 'Nutella' : 'Cola')), { status: 200 }),
  });
  await scan(A);
  expect(screenText(r)).toContain('Nutella');
  expect(has(r, 'btn-add-pantry')).toBe(false);
  expect(has(r, 'scan-saved-hint')).toBe(true);
  expect((await store.list!()).map(p => p.name)).toEqual(['Nutella']); // guardado para siempre, sin despensa
  expect(pantry.getItems()).toHaveLength(0);
});

test('con despensa, el producto escaneado también se guarda en Productos aunque no se añada', async () => {
  const { r, store } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await scan(A);
  expect(has(r, 'btn-add-pantry')).toBe(true);
  await press(r, 'btn-clear-list');
  expect((await store.list!()).map(p => p.name)).toEqual(['Nutella']);
});

const line = (id: string, name: string, quantity = 1) => ({ id, name, quantity, unit: 'unidad' as const });

test('escanear guarda siempre en el catálogo; la despensa solo cambia al pulsar "Añadir a la despensa"', async () => {
  const { r, store, pantry } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  expect(has(r, 'target-catalogo')).toBe(false); // ya no hay selector: el catálogo es automático
  await scan(A);
  expect((await store.list!()).map(p => p.name)).toEqual(['Nutella']);
  expect(pantry.getItems()).toHaveLength(0);
  expect(screenText(r)).toContain('guardado en el catálogo');
  await press(r, 'btn-add-pantry');
  expect(pantry.getItems()).toHaveLength(1);
  expect((await store.list!()).map(p => p.name)).toEqual(['Nutella']);
});

test('en Despensa, lo escaneado se enlaza con su línea del ticket (conserva la cantidad) y no duplica', async () => {
  const { r, pantry } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await act(async () => {
    await pantry.addDrafts([line('l1', 'NUTELLA', 3), line('l2', 'PIT SENCER')]);
  });
  expect(screenText(r)).toContain('2 líneas del ticket sin macros');
  await scan(A);
  expect(screenText(r)).toContain('Se enlaza con «NUTELLA» del ticket');

  await press(r, 'btn-add-pantry');
  const items = pantry.getItems();
  expect(items).toHaveLength(2);
  const nut = items.find(i => i.id === 'l1')!;
  expect(nut.product?.name).toBe('Nutella');
  expect(nut.quantity).toBe(3);
  expect(screenText(r)).toContain('1 línea del ticket sin macros');
  expect(screenText(r)).toContain('Todavía no has escaneado nada.'); // la lista se vacía
});

test('en Despensa, sin línea del ticket que cuadre se añade como producto nuevo', async () => {
  const { r, pantry } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await act(async () => {
    await pantry.addDrafts([line('l2', 'PIT SENCER')]);
  });
  await scan(A);
  expect(screenText(r)).toContain('Se añadirá como producto nuevo');
  await press(r, 'btn-add-pantry');
  expect(pantry.getItems()).toHaveLength(2);
  expect(pantry.getItems().find(i => i.id === 'l2')?.product).toBeUndefined();
});

test('si hay varias líneas posibles pregunta cuál, y se puede elegir o añadir como nuevo', async () => {
  const { r, pantry } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Queso fresco Burgos')), { status: 200 }) });
  await act(async () => {
    await pantry.addDrafts([line('q1', 'QUESO BURGOS', 1), line('q2', 'QUESO BURGOS', 2)]);
  });
  await scan(A);
  expect(has(r, `btn-choose-${1}`)).toBe(true);
  expect(screenText(r)).toContain('Elegir línea del ticket (2)');

  // sin elegir, "Añadir" no toca nada de esa fila
  await press(r, 'btn-add-pantry');
  expect(pantry.getItems().every(i => !i.product)).toBe(true);
  expect(screenText(r)).toContain('Queso fresco Burgos');

  await press(r, 'btn-choose-1');
  await press(r, 'choose-q2');
  expect(screenText(r)).toContain('Se enlaza con «QUESO BURGOS» del ticket');
  await press(r, 'btn-add-pantry');
  expect(pantry.getItems().find(i => i.id === 'q2')?.product?.name).toBe('Queso fresco Burgos');
  expect(pantry.getItems().find(i => i.id === 'q2')?.quantity).toBe(2);
  expect(pantry.getItems().find(i => i.id === 'q1')?.product).toBeUndefined();
});

test('elegir "añadir como producto nuevo" crea una línea nueva y deja las del ticket', async () => {
  const { r, pantry } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Queso fresco Burgos')), { status: 200 }) });
  await act(async () => {
    await pantry.addDrafts([line('q1', 'QUESO BURGOS', 1), line('q2', 'QUESO BURGOS', 2)]);
  });
  await scan(A);
  await press(r, 'btn-choose-1');
  await press(r, 'choose-new');
  expect(screenText(r)).toContain('Se añadirá como producto nuevo');
  await press(r, 'btn-add-pantry');
  expect(pantry.getItems()).toHaveLength(3);
  expect(pantry.getItems().filter(i => !i.product)).toHaveLength(2);
});

// findAllByProps cuenta también el componente simulado que envuelve a la vista: se mira solo la vista nativa.
const camProps = (r: ReactTestRenderer.ReactTestRenderer) => r.root.findAll(n => n.props.testID === 'camera' && typeof n.type === 'string');

test('dos desplegables: la cámara va abierta y la lista cerrada; abrir uno no cierra el otro y nunca quedan los dos cerrados', async () => {
  const { r } = setup({ list: 'closed', fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await scan(A);
  expect(camProps(r)).toHaveLength(1);
  expect(camProps(r)[0]!.props.isActive).toBe(true);
  expect(has(r, 'input-code')).toBe(false); // la lista está cerrada

  await press(r, 'btn-list-toggle'); // abre la lista: la cámara sigue encendida (reparto)
  expect(has(r, 'input-code')).toBe(true);
  expect(camProps(r)[0]!.props.isActive).toBe(true);

  await press(r, 'btn-camera-toggle'); // cierra la cámara: se apaga y se desmonta, la lista ocupa todo
  expect(camProps(r)).toHaveLength(0);
  expect(has(r, 'input-code')).toBe(true);

  await press(r, 'btn-list-toggle'); // cerrar la lista con la cámara cerrada abre la cámara
  expect(camProps(r)).toHaveLength(1);
  expect(camProps(r)[0]!.props.isActive).toBe(true);
  expect(has(r, 'input-code')).toBe(false);

  await press(r, 'btn-camera-toggle'); // cerrar la cámara con la lista cerrada abre la lista
  expect(camProps(r)).toHaveLength(0);
  expect(has(r, 'input-code')).toBe(true);
});

test('al reabrir la cámara vuelve a mostrar "Iniciando…" hasta que hay imagen', async () => {
  const { r } = setup();
  await act(async () => g.__cameraProps.onPreviewStarted());
  expect(has(r, 'camera-starting')).toBe(false);
  await press(r, 'btn-camera-toggle');
  await press(r, 'btn-camera-toggle');
  expect(has(r, 'camera-starting')).toBe(true);
});

test('lista cerrada: enseña el último producto, el contador y añade a la despensa sin abrirla', async () => {
  const { r, pantry } = setup({
    list: 'closed',
    fetch: url => new Response(JSON.stringify(offProduct(url.includes(A) ? 'Nutella' : 'Cola')), { status: 200 }),
  });
  expect(screenText(r)).toContain('Apunta al código de barras'); // vacío: invita a escanear
  expect(has(r, 'peek-add')).toBe(false);

  await scan(A);
  await scan(B);
  expect(flat(r.root.findByProps({ testID: 'count-badge' }).children)).toBe('2');
  const peekText = flat(r.root.findByProps({ testID: 'peek-summary' }).children);
  expect(peekText).toContain('Cola'); // el último escaneado
  expect(peekText).not.toContain('Nutella');

  await press(r, 'peek-add');
  expect(pantry.getItems()).toHaveLength(2);
  expect(screenText(r)).not.toContain('Cola');
});

test('"Producto sin código" pone la cámara a pantalla completa (aunque estuviera cerrada) y esconde los desplegables', async () => {
  const { r } = setup({ fetch: () => new Response(JSON.stringify(offProduct('Nutella')), { status: 200 }) });
  await scan(A);
  await press(r, 'btn-camera-toggle'); // cámara cerrada, lista abierta
  expect(camProps(r)).toHaveLength(0);
  await press(r, 'btn-nocode');
  expect(has(r, 'shutter')).toBe(true);
  expect(camProps(r)).toHaveLength(1);
  expect(has(r, 'scan-panel')).toBe(false);
  expect(has(r, 'btn-camera-toggle')).toBe(false);

  await press(r, 'label-cancel');
  expect(has(r, 'scan-panel')).toBe(true);
  expect(has(r, 'btn-list-toggle')).toBe(true);
});

