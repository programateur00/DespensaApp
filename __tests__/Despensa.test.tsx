import React from 'react';
import { Alert } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { createDismissedSet, InMemoryDismissedStorage } from '../src/core/dismissed';
import { createPantry, InMemoryPantryStorage } from '../src/core/pantry';
import { MOCK_TICKET } from '../src/data/mockTicket';
import { DespensaScreen } from '../src/screens/DespensaScreen';
import { TicketReceivedScreen } from '../src/screens/TicketReceivedScreen';

const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => {
    while (mounted.length) mounted.pop()!.unmount();
  });
  jest.restoreAllMocks();
});

const flush = () => new Promise<void>(res => setTimeout(res, 0));
const flat = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(flat).join('');
  return flat(node.children);
};
const text = (r: ReactTestRenderer.ReactTestRenderer) => flat(r.toJSON());
const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
const press = async (r: ReactTestRenderer.ReactTestRenderer, id: string) => {
  const el = r.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  if (!el) throw new Error(`No existe el botón ${id}`);
  await act(async () => {
    el.props.onPress();
    await flush();
  });
};

const product = (name: string, id: string) => ({
  id,
  barcode: id,
  name,
  brand: null,
  basis: 'g' as const,
  packageSize: 400,
  macros100g: { kcal: 500, protein: 6, fat: 30, saturatedFat: null, carbs: 55, sugars: null, fiber: null, salt: null },
  servingSize: null,
  source: 'openfoodfacts' as const,
  complete: true,
  learnedAt: '2026-01-01',
});

async function setup() {
  const pantryStorage = new InMemoryPantryStorage();
  const pantry = createPantry(pantryStorage);
  await pantry.load();
  const dismissedStorage = new InMemoryDismissedStorage();
  const dismissed = createDismissedSet(dismissedStorage);
  await dismissed.load();
  return { pantry, pantryStorage, dismissed, dismissedStorage };
}

function render(el: React.ReactElement) {
  let r!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    r = ReactTestRenderer.create(el);
  });
  mounted.push(r);
  return r;
}

describe('despensa', () => {
  test('vacía: muestra el mensaje', async () => {
    const { pantry } = await setup();
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(has(r, 'pantry-empty')).toBe(true);
  });

  test('un producto escaneado enseña sus kcal por envase', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(text(r)).toContain('Nutella');
    expect(text(r).replace(/\u00A0/g, ' ')).toContain('500 kcal/100 g'); // un espacio duro evita que la unidad quede sola en otra línea
  });

  test('una línea de ticket sin escanear se marca como "sin enlazar"; el peso se muestra en kg', async () => {
    const { pantry } = await setup();
    await pantry.addDrafts([
      { id: 'a', name: 'PIT SENCER', quantity: 0.893, unit: 'kg', ticketId: 't' },
      { id: 'b', name: 'OUS 12L', quantity: 4, unit: 'unidad', ticketId: 't' },
    ]);
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(text(r)).toContain('Sin enlazar');
    expect(text(r)).toContain('0,893 kg');
    expect(has(r, 'btn-edit-qty-a')).toBe(true); // también el peso se puede corregir, pero solo con "Editar"
    expect(has(r, 'btn-edit-qty-b')).toBe(true);
  });

  test('borrar un producto lo quita también del almacenamiento, y "Deshacer" lo devuelve', async () => {
    const { pantry, pantryStorage } = await setup();
    await pantry.add([product('Nutella', 'P0'), product('Cola', 'P1')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'btn-delete-P0');
    await pantry.flush();
    expect(has(r, 'pantry-item-P0')).toBe(false);
    expect(has(r, 'pantry-item-P1')).toBe(true);
    expect(pantryStorage.items.map(i => i.id)).toEqual(['P1']);
    expect(text(r)).toContain('Eliminado: Nutella');

    await press(r, 'btn-undo-delete');
    await pantry.flush();
    expect(has(r, 'pantry-item-P0')).toBe(true);
    expect(pantryStorage.items).toHaveLength(2);
  });

  test('la cantidad viene fija del ticket: no hay botones − / +, solo "Editar"', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(has(r, 'qty-plus-P0')).toBe(false);
    expect(has(r, 'qty-minus-P0')).toBe(false);
    expect(flat(r.root.findByProps({ testID: 'qty-P0' }).props.children)).toBe('1');
    expect(text(r)).toContain('Editar');
    expect(has(r, 'qty-sheet-ruler')).toBe(false); // no se puede cambiar sin pulsar Editar
  });

  // La hoja se cierra con animación: lo que cuenta es que ya no esté pedida como visible.
  const qtyOpen = (r: ReactTestRenderer.ReactTestRenderer) => r.root.findByProps({ doneLabel: 'Guardar' }).props.visible as boolean;
  const typeQty = async (r: ReactTestRenderer.ReactTestRenderer, value: string) => {
    await press(r, 'qty-sheet-value'); // tocar el número permite escribirlo
    await act(async () => r.root.findByProps({ testID: 'qty-sheet-input' }).props.onChangeText(value));
    await act(async () => r.root.findByProps({ testID: 'qty-sheet-input' }).props.onSubmitEditing());
  };

  test('Editar abre la regla con la cantidad actual; se cambia sin teclear y guardar la aplica', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'btn-edit-qty-P0');
    expect(has(r, 'qty-sheet-ruler')).toBe(true);
    expect(text(r)).toContain('1 ud');
    await press(r, 'qty-sheet-preset3');
    expect(pantry.getItems()[0]!.quantity).toBe(1); // hasta «Guardar» no cambia nada
    await press(r, 'qty-sheet-done');
    expect(pantry.getItems()[0]!.quantity).toBe(3);
    expect(qtyOpen(r)).toBe(false);
    expect(flat(r.root.findByProps({ testID: 'qty-P0' }).props.children)).toBe('3');
  });

  test('lo comprado al peso se corrige en gramos y se guarda en kg; también admite escribir con coma', async () => {
    const { pantry } = await setup();
    await pantry.addDrafts([{ id: 'a', name: 'PIT SENCER', quantity: 0.893, unit: 'kg', ticketId: 't' }]);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'btn-edit-qty-a');
    expect(text(r)).toContain('893 g');
    await typeQty(r, 'abc'); // lo que no es un número se ignora
    await press(r, 'qty-sheet-preset250');
    await press(r, 'qty-sheet-nudge10');
    await press(r, 'qty-sheet-done');
    expect(pantry.getItems()[0]!.quantity).toBe(0.26);

    await press(r, 'btn-edit-qty-a');
    await typeQty(r, '512,5');
    await press(r, 'qty-sheet-done');
    expect(pantry.getItems()[0]!.quantity).toBe(0.513);
  });

  test('tras comer parte de un envase queda una fracción y se puede corregir sin perderla', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0')]);
    pantry.consume('P0', 0.25);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'btn-edit-qty-P0');
    expect(text(r)).toContain('0,75 ud');
    await typeQty(r, '0,5');
    await press(r, 'qty-sheet-done');
    expect(pantry.getItems()[0]!.quantity).toBe(0.5); // antes se truncaba a 0 y quedaba una línea vacía
  });

  test('Cancelar deja la cantidad como estaba', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'btn-edit-qty-P0');
    await press(r, 'qty-sheet-preset4');
    await press(r, 'qty-sheet-alt');
    expect(pantry.getItems()[0]!.quantity).toBe(1);
    expect(qtyOpen(r)).toBe(false);
  });

  test('Editar con 0 quita el producto y se puede deshacer', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'btn-edit-qty-P0');
    await press(r, 'qty-sheet-nudge-1');
    await press(r, 'qty-sheet-done');
    expect(pantry.getItems()).toHaveLength(0);
    await press(r, 'btn-undo-delete');
    expect(pantry.getItems()).toHaveLength(1);
  });

  test('vaciar pide confirmación y solo borra si se confirma; se puede deshacer', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Nutella', 'P0'), product('Cola', 'P1')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await press(r, 'btn-clear-pantry');
    expect(alert).toHaveBeenCalled();
    expect(pantry.getItems()).toHaveLength(2); // aún no

    const buttons = alert.mock.calls[0]![2]!;
    await act(async () => {
      buttons.find(b => b.text === 'Vaciar')!.onPress!();
    });
    expect(pantry.getItems()).toHaveLength(0);
    expect(text(r)).toContain('Despensa vaciada (2)');

    await press(r, 'btn-undo-delete');
    expect(pantry.getItems()).toHaveLength(2);
  });
});

describe('ticket', () => {
  test('añadir el ticket lleva todas sus líneas a la despensa y el botón cambia', async () => {
    const { pantry, pantryStorage, dismissed } = await setup();
    const r = render(<TicketReceivedScreen ticket={MOCK_TICKET} pantry={pantry} dismissed={dismissed} />);
    expect(text(r)).toContain('Supermercado de ejemplo');
    expect(has(r, 'btn-ticket-add')).toBe(true);

    await press(r, 'btn-ticket-add');
    await pantry.flush();
    expect(pantry.getItems()).toHaveLength(MOCK_TICKET.items.length);
    expect(pantryStorage.items).toHaveLength(MOCK_TICKET.items.length);
    expect(has(r, 'btn-ticket-add')).toBe(false);
    expect(has(r, 'ticket-added')).toBe(true);
  });

  test('quitar el ticket de la despensa lo deja todo como estaba, y se puede volver a añadir', async () => {
    const { pantry, dismissed } = await setup();
    await pantry.add([product('Nutella', 'P0')]); // algo escaneado que NO debe tocarse
    const r = render(<TicketReceivedScreen ticket={MOCK_TICKET} pantry={pantry} dismissed={dismissed} />);
    await press(r, 'btn-ticket-add');
    await press(r, 'btn-ticket-remove');
    await pantry.flush();

    expect(pantry.getItems().map(i => i.id)).toEqual(['P0']);
    expect(has(r, 'btn-ticket-add')).toBe(true);
    expect(text(r)).toContain('Quitadas');

    await press(r, 'btn-ticket-add');
    expect(pantry.getItems()).toHaveLength(MOCK_TICKET.items.length + 1);

    await press(r, 'btn-ticket-remove');
    await press(r, 'btn-ticket-undo');
    expect(pantry.getItems()).toHaveLength(MOCK_TICKET.items.length + 1);
  });

  test('descartar el ticket lo oculta (y se recuerda); se puede volver a mostrar', async () => {
    const { pantry, dismissed, dismissedStorage } = await setup();
    const r = render(<TicketReceivedScreen ticket={MOCK_TICKET} pantry={pantry} dismissed={dismissed} />);
    await press(r, 'btn-ticket-dismiss');
    await dismissed.flush();

    expect(has(r, 'ticket-dismissed')).toBe(true);
    expect(has(r, 'ticket-screen')).toBe(false);
    expect(pantry.getItems()).toHaveLength(0);
    expect(dismissedStorage.ids).toHaveLength(1);

    await press(r, 'btn-ticket-restore');
    await dismissed.flush();
    expect(has(r, 'ticket-screen')).toBe(true);
    expect(dismissedStorage.ids).toHaveLength(0);
  });

  test('con el ticket ya añadido no se ofrece descartarlo (primero hay que quitarlo)', async () => {
    const { pantry, dismissed } = await setup();
    const r = render(<TicketReceivedScreen ticket={MOCK_TICKET} pantry={pantry} dismissed={dismissed} />);
    await press(r, 'btn-ticket-add');
    expect(has(r, 'btn-ticket-dismiss')).toBe(false);
  });
});

describe('pasillos', () => {
  test('la despensa se agrupa por pasillo, en el orden en que se recorre el súper', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Detergente líquido', 'P0'), product('Yogur griego', 'P1'), product('Plátanos', 'P2')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(has(r, 'aisle-fruta')).toBe(true);
    expect(has(r, 'aisle-lacteos')).toBe(true);
    expect(has(r, 'aisle-hogar')).toBe(true);
    const t = text(r);
    expect(t.indexOf('Fruta y verdura')).toBeLessThan(t.indexOf('Lácteos y huevos'));
    expect(t.indexOf('Lácteos y huevos')).toBeLessThan(t.indexOf('Hogar'));
  });

  test('las líneas de un ticket en catalán también caen en su pasillo', async () => {
    const { pantry } = await setup();
    await pantry.addDrafts([
      { id: 'a', name: 'PACK LLET SEMI', quantity: 6, unit: 'unidad', ticketId: 't' },
      { id: 'b', name: 'PAPER CUINA 3 CAPES', quantity: 1, unit: 'unidad', ticketId: 't' },
    ]);
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(has(r, 'aisle-lacteos')).toBe(true);
    expect(has(r, 'aisle-hogar')).toBe(true);
    expect(has(r, 'aisle-otros')).toBe(false);
  });

  test('en la ficha se cambia el pasillo y el producto se mueve a él', async () => {
    const { pantry } = await setup();
    await pantry.add([product('Producto genérico', 'P0')]);
    const r = render(<DespensaScreen pantry={pantry} />);
    expect(has(r, 'aisle-dulces')).toBe(false); // sin categoría clara cae en "Otros"
    expect(has(r, 'aisle-otros')).toBe(true);
    await press(r, 'pantry-item-P0');
    await press(r, 'sheet-aisle-dulces');
    await press(r, 'sheet-save');
    expect(has(r, 'aisle-dulces')).toBe(true);
    expect(has(r, 'aisle-otros')).toBe(false);
    expect(pantry.getItems().find(i => i.id === 'P0')?.product?.aisle).toBe('dulces');
  });

  test('al escribir el nombre en la ficha de una línea de ticket, el pasillo se adivina solo hasta que se elige uno', async () => {
    const { pantry } = await setup();
    await pantry.addDrafts([{ id: 'a', name: 'COSA', quantity: 1, unit: 'unidad', ticketId: 't' }]);
    const r = render(<DespensaScreen pantry={pantry} />);
    await press(r, 'pantry-item-a');
    const chip = (id: string) => r.root.findAll(n => n.props.testID === `sheet-aisle-${id}` && n.props.accessibilityState !== undefined)[0]!;
    expect(chip('otros').props.accessibilityState.selected).toBe(true);
    const name = r.root.findAll(n => n.props.testID === 'sheet-name' && typeof n.props.onChangeText === 'function')[0]!;
    await act(async () => name.props.onChangeText('Pechuga de pollo'));
    expect(chip('carne').props.accessibilityState.selected).toBe(true);
    await press(r, 'sheet-aisle-bebidas');
    await act(async () => name.props.onChangeText('Pechuga de pavo'));
    expect(chip('bebidas').props.accessibilityState.selected).toBe(true); // lo elegido a mano se respeta
  });
});
