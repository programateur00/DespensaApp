import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { ConfirmLabelCard } from '../src/ui/ConfirmLabelCard';
import { manualLabelResult, LabelReadResult } from '../src/core/labelReader';
import { emptyMacros } from '../src/core/types';

const READ: LabelReadResult = {
  source: 'label_ocr',
  basis: 'g',
  servingSize: null,
  macros: { ...emptyMacros(), kcal: 250, protein: 7.5, fat: 12, carbs: 28, salt: 1.1 },
  missing: [],
  confidence: 'high',
  warnings: [],
};

function render(label: LabelReadResult, onSave = jest.fn(), onCancel = jest.fn()) {
  let r!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    r = ReactTestRenderer.create(
      <ConfirmLabelCard
        label={label}
        initial={{ name: '', brand: '', packageSize: null }}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );
  });
  return { r, onSave, onCancel };
}

const byId = (r: ReactTestRenderer.ReactTestRenderer, id: string) =>
  r.root.findAll(n => n.props.testID === id && (typeof n.props.onChangeText === 'function' || typeof n.props.onPress === 'function'))[0]!;

const type = (r: ReactTestRenderer.ReactTestRenderer, id: string, text: string) =>
  act(() => byId(r, id).props.onChangeText(text));

const press = (r: ReactTestRenderer.ReactTestRenderer, id: string) => act(() => byId(r, id).props.onPress());

test('precarga los valores leídos con coma decimal', () => {
  const { r } = render(READ);
  expect(byId(r, 'input-kcal').props.value).toBe('250');
  expect(byId(r, 'input-protein').props.value).toBe('7,5');
  expect(byId(r, 'input-salt').props.value).toBe('1,1');
});

test('sin nombre no se puede guardar; con nombre guarda los valores como números', () => {
  const { r, onSave } = render(READ);
  press(r, 'save');
  expect(onSave).not.toHaveBeenCalled();

  type(r, 'input-name', '  Galletas María ');
  type(r, 'input-size', '200');
  type(r, 'input-fat', '11,5'); // el usuario corrige un valor
  press(r, 'save');

  expect(onSave).toHaveBeenCalledTimes(1);
  const v = onSave.mock.calls[0][0];
  expect(v.name).toBe('Galletas María');
  expect(v.brand).toBeNull();
  expect(v.packageSize).toBe(200);
  expect(v.basis).toBe('g');
  expect(v.confirmedMacros.fat).toBe(11.5);
  expect(v.confirmedMacros.kcal).toBe(250);
  expect(v.confirmedMacros.fiber).toBeNull(); // opcional vacío → null
});

test('un valor obligatorio inválido bloquea el guardado', () => {
  const { r, onSave } = render(READ);
  type(r, 'input-name', 'X');
  type(r, 'input-kcal', 'abc');
  press(r, 'save');
  expect(onSave).not.toHaveBeenCalled();

  type(r, 'input-kcal', '260');
  press(r, 'save');
  expect(onSave).toHaveBeenCalledTimes(1);
});

test('un opcional con texto inválido también bloquea; vacío no', () => {
  const { r, onSave } = render(READ);
  type(r, 'input-name', 'X');
  type(r, 'input-sugars', 'mucho');
  press(r, 'save');
  expect(onSave).not.toHaveBeenCalled();
  type(r, 'input-sugars', '');
  press(r, 'save');
  expect(onSave).toHaveBeenCalledTimes(1);
});

test('ficha manual: empieza vacía y se puede rellenar a mano', () => {
  const { r, onSave } = render(manualLabelResult());
  expect(byId(r, 'input-kcal').props.value).toBe('');
  type(r, 'input-name', 'Pan a granel');
  press(r, 'save');
  expect(onSave).not.toHaveBeenCalled();

  type(r, 'input-kcal', '270');
  type(r, 'input-protein', '8');
  type(r, 'input-fat', '3');
  type(r, 'input-carbs', '50');
  press(r, 'save');
  expect(onSave).toHaveBeenCalledTimes(1);
});

test('cambiar a ml se refleja en lo guardado, y cancelar llama a onCancel', () => {
  const { r, onSave, onCancel } = render(READ);
  type(r, 'input-name', 'Leche');
  press(r, 'toggle-basis');
  press(r, 'save');
  expect(onSave.mock.calls[0][0].basis).toBe('ml');
  press(r, 'cancel');
  expect(onCancel).toHaveBeenCalled();
});

test('muestra los avisos de coherencia', () => {
  const warned = { ...READ, confidence: 'medium' as const, warnings: ['Las kcal (900) no cuadran con los macros (≈160).'] };
  const { r } = render(warned);
  const texts = r.root.findAll(n => typeof n.children[0] === 'string').map(n => n.children[0]);
  expect(texts.some(t => String(t).includes('no cuadran'))).toBe(true);
});
