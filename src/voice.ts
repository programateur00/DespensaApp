import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { createVoiceInput, PermissionResult, VoiceEvent, VoiceNative } from './core/voice';

/** Módulo nativo `DespensaSpeech` (android/app/src/main/java/com/despensaapp/SpeechModule.kt). */
const native = NativeModules.DespensaSpeech as
  | {
      isAvailable(): Promise<boolean>;
      start(locale: string): Promise<void>;
      stop(): void;
      cancel(): void;
    }
  | undefined;

const EVENT = 'despensaSpeech';

export const nativeVoice: VoiceNative = {
  async isAvailable() {
    if (Platform.OS !== 'android' || !native) return false;
    return Boolean(await native.isAvailable());
  },

  async ensurePermission(): Promise<PermissionResult> {
    const perm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    if (await PermissionsAndroid.check(perm)) return 'granted';
    const result = await PermissionsAndroid.request(perm, {
      title: 'Micrófono',
      message: 'Para dictar lo que has comido en vez de escribirlo.',
      buttonPositive: 'Permitir',
      buttonNegative: 'Ahora no',
    });
    if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
    if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked';
    return 'denied';
  },

  start: async (locale) => {
    if (!native) throw new Error('El dictado no está disponible en este móvil');
    await native.start(locale);
  },
  stop: () => native?.stop(),
  cancel: () => native?.cancel(),

  subscribe(listener) {
    if (!native) return () => {};
    const sub = new NativeEventEmitter(NativeModules.DespensaSpeech).addListener(EVENT, (e) => listener(e as VoiceEvent));
    return () => sub.remove();
  },
};

/** El dictado que usa la app: un solo objeto compartido. */
export const voice = createVoiceInput(nativeVoice);
