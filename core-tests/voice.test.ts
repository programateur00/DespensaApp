import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVoiceInput, mergeSpoken, PermissionResult, VOICE_ERROR_TEXT, VoiceEvent, VoiceNative } from '../src/core/voice';

function fake(opts: { available?: boolean; permission?: PermissionResult; startFails?: boolean } = {}) {
  const listeners = new Set<(e: VoiceEvent) => void>();
  const calls: string[] = [];
  const native: VoiceNative = {
    isAvailable: async () => opts.available ?? true,
    ensurePermission: async () => opts.permission ?? 'granted',
    start: async (locale) => {
      calls.push(`start:${locale}`);
      if (opts.startFails) throw new Error('boom');
    },
    stop: () => {
      calls.push('stop');
    },
    cancel: () => {
      calls.push('cancel');
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { native, calls, emit: (e: VoiceEvent) => listeners.forEach((l) => l(e)) };
}

test('mergeSpoken junta con coma y no pierde lo ya escrito', () => {
  assert.equal(mergeSpoken('', 'dos huevos'), 'dos huevos');
  assert.equal(mergeSpoken('100 g de yogur', 'dos huevos'), '100 g de yogur, dos huevos');
  assert.equal(mergeSpoken('100 g de yogur, ', '  dos   huevos '), '100 g de yogur, dos huevos');
  assert.equal(mergeSpoken('100 g de yogur', '   '), '100 g de yogur');
});

test('dictado normal: escucha, enseña lo provisional y entrega el texto final una vez', async () => {
  const f = fake();
  const v = createVoiceInput(f.native);
  const partials: string[] = [];
  const finals: string[] = [];
  await v.start({ onPartial: (t) => partials.push(t), onFinal: (t) => finals.push(t) });
  assert.equal(v.getState().status, 'listening');
  assert.deepEqual(f.calls, ['start:es-ES']);

  f.emit({ type: 'partial', text: 'cien gramos' });
  assert.equal(v.getState().partial, 'cien gramos');
  f.emit({ type: 'end' });
  assert.equal(v.getState().status, 'processing');
  f.emit({ type: 'result', text: '100 gramos de yogur' });
  f.emit({ type: 'result', text: 'repetido' }); // un resultado tardío no se entrega dos veces
  assert.deepEqual(finals, ['100 gramos de yogur']);
  assert.deepEqual(partials, ['cien gramos']);
  assert.equal(v.getState().status, 'idle');
  assert.equal(v.getState().error, null);
});

test('si el móvil no tiene reconocimiento de voz, lo dice y marca el botón como no disponible', async () => {
  const f = fake({ available: false });
  const v = createVoiceInput(f.native);
  await v.start({ onFinal: () => assert.fail('no debe dictar') });
  assert.equal(v.getState().status, 'idle');
  assert.equal(v.getState().unavailable, true);
  assert.equal(v.getState().error, VOICE_ERROR_TEXT.unavailable);
  assert.deepEqual(f.calls, []);
});

test('sin permiso de micrófono no arranca y avisa', async () => {
  for (const perm of ['denied', 'blocked'] as const) {
    const f = fake({ permission: perm });
    const v = createVoiceInput(f.native);
    await v.start({ onFinal: () => assert.fail('no debe dictar') });
    assert.equal(v.getState().error, VOICE_ERROR_TEXT.permission);
    assert.equal(v.getState().unavailable, false);
    assert.deepEqual(f.calls, []);
  }
});

test('errores del reconocedor: mensaje claro y vuelve a estar listo', async () => {
  const f = fake();
  const v = createVoiceInput(f.native);
  await v.start({ onFinal: () => assert.fail('sin resultado') });
  f.emit({ type: 'error', code: 'no_match' });
  assert.equal(v.getState().status, 'idle');
  assert.equal(v.getState().error, VOICE_ERROR_TEXT.no_match);

  await v.start({ onFinal: () => {} }); // se puede volver a intentar, y se borra el error anterior
  assert.equal(v.getState().error, null);
  assert.equal(v.getState().status, 'listening');
});

test('un resultado vacío cuenta como "no te he entendido"', async () => {
  const f = fake();
  const v = createVoiceInput(f.native);
  await v.start({ onFinal: () => assert.fail('vacío') });
  f.emit({ type: 'result', text: '   ' });
  assert.equal(v.getState().error, VOICE_ERROR_TEXT.no_match);
});

test('toggle: empieza, y al pulsar de nuevo para (pero deja llegar lo dicho)', async () => {
  const f = fake();
  const v = createVoiceInput(f.native);
  const finals: string[] = [];
  v.toggle({ onFinal: (t) => finals.push(t) });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(v.getState().status, 'listening');
  v.toggle({ onFinal: () => {} });
  assert.deepEqual(f.calls, ['start:es-ES', 'stop']);
  assert.equal(v.getState().status, 'processing');
  f.emit({ type: 'result', text: 'una manzana' });
  assert.deepEqual(finals, ['una manzana']);
});

test('cancelar descarta el dictado y los eventos tardíos', async () => {
  const f = fake();
  const v = createVoiceInput(f.native);
  await v.start({ onFinal: () => assert.fail('cancelado') });
  v.cancel();
  assert.equal(v.getState().status, 'idle');
  assert.ok(f.calls.includes('cancel'));
  f.emit({ type: 'result', text: 'tarde' });
  assert.equal(v.getState().status, 'idle');
});

test('si el arranque nativo falla, no se queda colgado', async () => {
  const f = fake({ startFails: true });
  const v = createVoiceInput(f.native);
  await v.start({ onFinal: () => {} });
  assert.equal(v.getState().status, 'idle');
  assert.equal(v.getState().error, VOICE_ERROR_TEXT.other);
});

test('los cambios de estado avisan a quien escucha con una referencia nueva', async () => {
  const f = fake();
  const v = createVoiceInput(f.native);
  const seen: unknown[] = [];
  v.subscribe(() => seen.push(v.getState()));
  const before = v.getState();
  await v.start({ onFinal: () => {} });
  assert.notEqual(v.getState(), before);
  assert.ok(seen.length >= 2);
});

test('si Android da "sin coincidencia" o silencio tras haber oído algo, se entrega lo oído', async () => {
  for (const code of ['no_match', 'silence'] as const) {
    const f = fake();
    const v = createVoiceInput(f.native);
    const finals: string[] = [];
    await v.start({ onFinal: (t) => finals.push(t) });
    f.emit({ type: 'partial', text: 'dos huevos y un vaso de leche' });
    f.emit({ type: 'error', code });
    assert.deepEqual(finals, ['dos huevos y un vaso de leche'], code);
    assert.equal(v.getState().status, 'idle');
    assert.equal(v.getState().error, null);
  }
  // un error de red sí es un error: no se entrega nada a medias
  const f = fake();
  const v = createVoiceInput(f.native);
  await v.start({ onFinal: () => assert.fail('no debe entregar') });
  f.emit({ type: 'partial', text: 'dos huevos' });
  f.emit({ type: 'error', code: 'network' });
  assert.equal(v.getState().error, VOICE_ERROR_TEXT.network);
});
