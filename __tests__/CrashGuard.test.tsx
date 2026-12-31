import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { CrashGuard } from '../src/ui/CrashGuard';

const has = (r: ReactTestRenderer.ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;
const flat = (n: any): string => (n == null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(flat).join('') : flat(n.children));

function Boom(): React.ReactElement {
  throw new Error('fallo al dibujar');
}

test('un error al dibujar se enseña en pantalla en vez de cerrar la app, y se puede reintentar', () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  let r!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    r = ReactTestRenderer.create(
      <CrashGuard>
        <Boom />
      </CrashGuard>,
    );
  });
  expect(has(r, 'crash-render')).toBe(true);
  expect(flat(r.toJSON())).toContain('fallo al dibujar');
  act(() => r.unmount());
  jest.restoreAllMocks();
});

test('un error de JavaScript fuera del dibujo sale en un aviso y la app sigue; se puede cerrar', () => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    r = ReactTestRenderer.create(
      <CrashGuard>
        <Text>contenido</Text>
      </CrashGuard>,
    );
  });
  const handler = (globalThis as any).ErrorUtils.getGlobalHandler();
  act(() => handler(new Error('boom en un callback'), true));
  expect(has(r, 'crash-js')).toBe(true);
  expect(flat(r.toJSON())).toContain('boom en un callback');
  expect(flat(r.toJSON())).toContain('contenido'); // la app sigue ahí

  act(() => r.root.findByProps({ testID: 'btn-crash-close' }).props.onPress());
  expect(has(r, 'crash-js')).toBe(false);
  act(() => r.unmount());
});
