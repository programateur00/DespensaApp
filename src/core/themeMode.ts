import { createSetting } from './settings';

/** Modo de color elegido: seguir al sistema (por defecto), claro u oscuro. */
export type ThemeMode = 'system' | 'light' | 'dark';
export type Scheme = 'light' | 'dark';

export const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];
export const THEME_LABEL: Record<ThemeMode, string> = { system: 'Auto', light: 'Claro', dark: 'Oscuro' };

export interface ThemeStorage {
  load(): Promise<string | null>;
  save(mode: ThemeMode): Promise<void>;
}

export class InMemoryThemeStorage implements ThemeStorage {
  value: string | null = null;
  async load() {
    return this.value;
  }
  async save(mode: ThemeMode) {
    this.value = mode;
  }
}

const isMode = (v: unknown): v is ThemeMode => v === 'system' || v === 'light' || v === 'dark';

/** Esquema que se pinta: el elegido o, en "Auto", el del sistema (si no se sabe, claro). */
export function resolveScheme(mode: ThemeMode, system: string | null | undefined): Scheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return system === 'dark' ? 'dark' : 'light';
}

export const nextMode = (mode: ThemeMode): ThemeMode => THEME_MODES[(THEME_MODES.indexOf(mode) + 1) % THEME_MODES.length]!;

export function createThemeMode(storage: ThemeStorage) {
  const setting = createSetting<ThemeMode>(
    { load: () => storage.load(), save: (raw) => storage.save(raw as ThemeMode) },
    'system',
    (raw) => (isMode(raw) ? raw : null),
  );
  return {
    getMode: setting.get,
    subscribe: setting.subscribe,
    load: setting.load,
    set: setting.set,
    cycle: () => setting.set(nextMode(setting.get())),
  };
}

export type ThemeModeStore = ReturnType<typeof createThemeMode>;
