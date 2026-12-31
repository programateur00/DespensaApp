/**
 * Dictado dentro de la app. La parte nativa (reconocimiento de voz de Android) se esconde detrás de `VoiceNative`
 * para poder probar aquí todo el flujo: permisos, estados, errores y cómo se junta lo dicho con lo ya escrito.
 */

export type VoiceErrorCode =
  | 'no_match' // no se entendió nada
  | 'silence' // nadie habló
  | 'permission'
  | 'network'
  | 'busy'
  | 'unavailable' // el móvil no tiene servicio de reconocimiento de voz
  | 'language' // idioma no disponible
  | 'other';

export type VoiceEvent =
  | { type: 'partial'; text: string }
  | { type: 'result'; text: string }
  | { type: 'error'; code: VoiceErrorCode }
  /** El micrófono dejó de oír; el resultado final puede tardar un instante. */
  | { type: 'end' };

export type PermissionResult = 'granted' | 'denied' | 'blocked';

export interface VoiceNative {
  isAvailable(): Promise<boolean>;
  ensurePermission(): Promise<PermissionResult>;
  start(locale: string): Promise<void>;
  stop(): void;
  cancel(): void;
  subscribe(listener: (e: VoiceEvent) => void): () => void;
}

export type VoiceStatus = 'idle' | 'starting' | 'listening' | 'processing';

export interface VoiceState {
  status: VoiceStatus;
  /** Lo que lleva entendido mientras se habla. */
  partial: string;
  /** Mensaje para el usuario si algo falló; null si todo va bien. */
  error: string | null;
  /** true si este móvil no puede dictar dentro de la app (se usa el teclado). */
  unavailable: boolean;
}

export const VOICE_ERROR_TEXT: Record<VoiceErrorCode, string> = {
  no_match: 'No te he entendido. Prueba otra vez, un poco más cerca del micrófono.',
  silence: 'No he oído nada. Pulsa el micrófono y empieza a hablar.',
  permission: 'Falta el permiso de micrófono. Actívalo en los ajustes del móvil.',
  network: 'El dictado necesita conexión a internet en este móvil.',
  busy: 'El micrófono está ocupado. Espera un momento y vuelve a probar.',
  unavailable: 'Este móvil no tiene dictado por voz. Escribe lo que has comido o usa el micrófono del teclado.',
  language: 'El dictado en español no está disponible en este móvil.',
  other: 'No se pudo dictar. Inténtalo de nuevo o escribe lo que has comido.',
};

/** Junta lo que ya había escrito con lo recién dicho: "100 g de yogur" + "dos huevos" → "100 g de yogur, dos huevos". */
export function mergeSpoken(base: string, spoken: string): string {
  const said = spoken.trim().replace(/\s+/g, ' ');
  const prev = base.trim().replace(/[\s,;]+$/, '');
  if (!said) return base;
  return prev ? `${prev}, ${said}` : said;
}

export interface VoiceHandlers {
  /** Texto provisional mientras se habla. */
  onPartial?: (text: string) => void;
  /** Texto final: se llama una sola vez por dictado. */
  onFinal: (text: string) => void;
}

export function createVoiceInput(native: VoiceNative, options: { locale?: string } = {}) {
  const locale = options.locale ?? 'es-ES';
  let state: VoiceState = { status: 'idle', partial: '', error: null, unavailable: false };
  let handlers: VoiceHandlers | null = null;
  let session = 0; // se invalida al cancelar, para ignorar eventos tardíos de un dictado anterior
  const listeners = new Set<() => void>();

  const set = (patch: Partial<VoiceState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  // (TypeScript no sabe que `state` cambia durante un await)
  const currentStatus = (): VoiceStatus => state.status;

  native.subscribe((e) => {
    if (state.status === 'idle' || !handlers) return;
    switch (e.type) {
      case 'partial':
        set(state.status === 'starting' ? { partial: e.text, status: 'listening' } : { partial: e.text });
        handlers.onPartial?.(e.text);
        break;
      case 'end':
        if (state.status === 'listening') set({ status: 'processing' });
        break;
      case 'result': {
        const text = e.text.trim();
        const h = handlers;
        handlers = null;
        if (!text) {
          set({ status: 'idle', partial: '', error: VOICE_ERROR_TEXT.no_match });
          break;
        }
        set({ status: 'idle', partial: '', error: null });
        h.onFinal(text);
        break;
      }
      case 'error': {
        // Si ya habías dicho algo, un fallo al cerrar (sin coincidencia, silencio final) no debe tirarlo: se entrega lo oído.
        const heard = state.partial.trim();
        if (heard && handlers && (e.code === 'no_match' || e.code === 'silence')) {
          const h = handlers;
          handlers = null;
          set({ status: 'idle', partial: '', error: null });
          h.onFinal(heard);
          break;
        }
        handlers = null;
        set({ status: 'idle', partial: '', error: VOICE_ERROR_TEXT[e.code], unavailable: e.code === 'unavailable' });
        break;
      }
    }
  });

  /** Comprueba si el móvil puede dictar (para esconder el botón si no). */
  async function check(): Promise<boolean> {
    let ok = false;
    try {
      ok = await native.isAvailable();
    } catch {
      ok = false;
    }
    set({ unavailable: !ok });
    return ok;
  }

  async function start(h: VoiceHandlers): Promise<void> {
    if (state.status !== 'idle') return;
    const mine = ++session;
    handlers = h;
    set({ status: 'starting', partial: '', error: null });
    try {
      if (!(await check())) {
        handlers = null;
        set({ status: 'idle', error: VOICE_ERROR_TEXT.unavailable });
        return;
      }
      const perm = await native.ensurePermission();
      if (mine !== session) return;
      if (perm !== 'granted') {
        handlers = null;
        set({ status: 'idle', error: VOICE_ERROR_TEXT.permission });
        return;
      }
      await native.start(locale);
      if (mine !== session) return;
      if (currentStatus() === 'starting') set({ status: 'listening' });
    } catch {
      if (mine !== session) return;
      handlers = null;
      set({ status: 'idle', partial: '', error: VOICE_ERROR_TEXT.other });
    }
  }

  /** Para de escuchar y deja que llegue lo dicho hasta ahora. */
  function stop(): void {
    if (state.status !== 'listening') return;
    set({ status: 'processing' });
    native.stop();
  }

  /** Descarta el dictado en curso (p. ej. al salir de la pantalla). */
  function cancel(): void {
    if (state.status === 'idle') return;
    session++;
    handlers = null;
    native.cancel();
    set({ status: 'idle', partial: '', error: null });
  }

  return {
    check,
    start,
    stop,
    cancel,
    /** Pulsar el micrófono: empieza si está parado, para si está escuchando. */
    toggle(h: VoiceHandlers): void {
      if (state.status === 'listening') stop();
      else if (state.status === 'idle') start(h).catch(() => {});
    },
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type VoiceInput = ReturnType<typeof createVoiceInput>;
