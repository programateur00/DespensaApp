import { EMPTY_PROFILE, parseProfile } from './profile';
import type { Profile } from './profile';

export interface SettingStorage {
  load(): Promise<string | null>;
  save(raw: string): Promise<void>;
}

export class InMemorySettingStorage implements SettingStorage {
  value: string | null = null;
  async load() {
    return this.value;
  }
  async save(raw: string) {
    this.value = raw;
  }
}

/**
 * Un ajuste del usuario que se recuerda: valor actual, aviso a quien escucha y guardado en el móvil.
 * Lo guardado se lee al arrancar; si el usuario cambia el ajuste antes de que termine de leerse, manda su elección.
 */
export function createSetting<T extends string | boolean>(
  storage: SettingStorage,
  initial: T,
  parse: (raw: string) => T | null,
  serialize: (v: T) => string = String,
) {
  let value = initial;
  let touched = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function set(next: T) {
    touched = true;
    if (next === value) return;
    value = next;
    emit();
    storage.save(serialize(next)).catch(() => {});
  }

  return {
    get: () => value,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    async load() {
      let raw: string | null = null;
      try {
        raw = await storage.load();
      } catch {
        // sin lo guardado se sigue con el valor por defecto
      }
      const parsed = raw === null ? null : parse(raw);
      if (!touched && parsed !== null && parsed !== value) {
        value = parsed;
        emit();
      }
    },
    set,
  };
}

/** ¿Usar despensa? Si no, la app solo escanea y guarda productos (para registrar lo que comes). Por defecto sí. */
export function createUsePantry(storage: SettingStorage) {
  const s = createSetting<boolean>(storage, true, (raw) => (raw === '1' ? true : raw === '0' ? false : null), (v) => (v ? '1' : '0'));
  return { ...s, toggle: () => s.set(!s.get()) };
}
export type UsePantryStore = ReturnType<typeof createUsePantry>;

/** Perfil (sexo, edad, altura, peso, actividad y objetivo). El valor interno es el JSON (texto), apto para `useSyncExternalStore`. */
export function createProfileStore(storage: SettingStorage) {
  const s = createSetting<string>(storage, JSON.stringify(EMPTY_PROFILE), (raw) => (parseProfile(raw) ? raw : null));
  return {
    ...s,
    getProfile: (): Profile => parseProfile(s.get()) ?? EMPTY_PROFILE,
    setProfile: (p: Profile) => s.set(JSON.stringify(p)),
  };
}
export type ProfileStore = ReturnType<typeof createProfileStore>;
