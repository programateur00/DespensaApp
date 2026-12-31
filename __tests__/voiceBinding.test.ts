import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

const listenerStubs = () => ({ addListener: jest.fn(), removeListeners: jest.fn() });

function load(native?: object) {
  let mod!: typeof import('../src/voice');
  jest.isolateModules(() => {
    (NativeModules as any).DespensaSpeech = native;
    mod = require('../src/voice');
  });
  return mod;
}

afterEach(() => {
  delete (NativeModules as any).DespensaSpeech;
  jest.restoreAllMocks();
  Platform.OS = 'android';
});

test('sin el módulo nativo no hay dictado y nada revienta', async () => {
  const { nativeVoice } = load(undefined);
  expect(await nativeVoice.isAvailable()).toBe(false);
  await expect(nativeVoice.start('es-ES')).rejects.toThrow();
  expect(() => nativeVoice.stop()).not.toThrow();
  expect(() => nativeVoice.subscribe(() => {})()).not.toThrow();
});

test('con el módulo nativo, pregunta si hay reconocimiento y arranca con el idioma', async () => {
  const native = { ...listenerStubs(), isAvailable: jest.fn(async () => true), start: jest.fn(async () => {}), stop: jest.fn(), cancel: jest.fn() };
  const { nativeVoice } = load(native);
  expect(await nativeVoice.isAvailable()).toBe(true);
  await nativeVoice.start('es-ES');
  expect(native.start).toHaveBeenCalledWith('es-ES');
  nativeVoice.stop();
  nativeVoice.cancel();
  expect(native.stop).toHaveBeenCalled();
  expect(native.cancel).toHaveBeenCalled();
});

test('permiso de micrófono: ya concedido, concedido ahora, denegado y bloqueado', async () => {
  const { nativeVoice } = load(listenerStubs());
  const check = jest.spyOn(PermissionsAndroid, 'check');
  const request = jest.spyOn(PermissionsAndroid, 'request');

  check.mockResolvedValueOnce(true);
  expect(await nativeVoice.ensurePermission()).toBe('granted');
  expect(request).not.toHaveBeenCalled();

  check.mockResolvedValue(false);
  request.mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
  expect(await nativeVoice.ensurePermission()).toBe('granted');
  request.mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);
  expect(await nativeVoice.ensurePermission()).toBe('denied');
  request.mockResolvedValueOnce(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
  expect(await nativeVoice.ensurePermission()).toBe('blocked');
});

test('los eventos del módulo nativo llegan al dictado, y se deja de escuchar al darse de baja', () => {
  const { nativeVoice } = load(listenerStubs());
  const got: unknown[] = [];
  const off = nativeVoice.subscribe(e => got.push(e));
  DeviceEventEmitter.emit('despensaSpeech', { type: 'partial', text: 'cien' });
  DeviceEventEmitter.emit('despensaSpeech', { type: 'error', code: 'no_match' });
  off();
  DeviceEventEmitter.emit('despensaSpeech', { type: 'result', text: 'tarde' });
  expect(got).toEqual([
    { type: 'partial', text: 'cien' },
    { type: 'error', code: 'no_match' },
  ]);
});
