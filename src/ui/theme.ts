import { setAisleScheme } from '../core/aisle';
import type { Scheme } from '../core/themeMode';

/**
 * Identidad visual: "Pasillos". Tinta azul marino sobre papel de ticket, un rotulador amarillo para lo importante,
 * un color por pasillo del súper y tipografía de señalética (Barlow Condensed) + Barlow para leer.
 */
const light = {
  bg: '#F4F4EF', // papel
  panel: '#FFFFFF', // barras y hojas
  card: '#FFFFFF',
  cardHigh: '#ECECE5', // campos y fichas pulsables
  border: '#D9D9CF',
  rule: '#101B3B', // reglas gruesas de la etiqueta
  text: '#101B3B', // tinta
  textSecondary: '#3F4A6B',
  muted: '#767D93',
  accent: '#FFD93D', // rotulador
  accentSoft: 'rgba(255,217,61,0.38)',
  accentText: '#101B3B', // texto sobre el amarillo: siempre oscuro
  marker: '#FFD93D', // subrayado detrás de la cifra grande
  ok: '#18965A',
  okSoft: 'rgba(24,150,90,0.12)',
  warn: '#B25E00',
  warnSoft: 'rgba(242,163,27,0.2)',
  danger: '#D93B41',
  dangerSoft: 'rgba(229,72,77,0.11)',
  info: '#3B6CF2',
  infoSoft: 'rgba(59,108,242,0.11)',
  // macros: siempre en tinta, de más a menos intensa (como en una etiqueta impresa)
  protein: '#101B3B',
  fat: '#56618A',
  carbs: '#B4BAD0',
  onAisle: '#FFFFFF', // letra sobre el cartel de color de un pasillo
  onDark: '#FFFFFF', // texto sobre la cámara y avisos oscuros
  toast: '#101B3B', // barra de "Deshacer"
  overlay: 'rgba(16,27,59,0.55)',
  paperEdge: '#E4E4DA',
};

export type Colors = Record<keyof typeof light, string>;

const dark: Colors = {
  bg: '#000000', // negro puro: muy oscuro, y en pantallas OLED no gasta
  panel: '#06080E',
  card: '#080A12',
  cardHigh: '#11162A',
  border: '#1A2038',
  rule: '#F2F2EA',
  text: '#F2F2EA',
  textSecondary: '#BCC3DC',
  muted: '#8D96B8',
  accent: '#FFD93D',
  accentSoft: 'rgba(255,217,61,0.22)',
  accentText: '#101B3B',
  marker: 'rgba(255,217,61,0.34)', // más suave: la cifra va en claro y tiene que leerse encima
  ok: '#3DD68C',
  okSoft: 'rgba(61,214,140,0.16)',
  warn: '#F5A524',
  warnSoft: 'rgba(245,165,36,0.18)',
  danger: '#FF6B70',
  dangerSoft: 'rgba(255,107,112,0.16)',
  info: '#7C9DFF',
  infoSoft: 'rgba(124,157,255,0.16)',
  protein: '#F2F2EA',
  fat: '#9CA5CB',
  carbs: '#566088',
  onAisle: '#04060D',
  onDark: '#FFFFFF',
  toast: '#1A2247',
  overlay: 'rgba(0,0,0,0.74)',
  paperEdge: '#12172B',
};

export const palettes: Record<Scheme, Colors> = { light, dark };

/**
 * Colores en uso. Es un único objeto que se reescribe al cambiar de modo (`applyScheme`); las hojas de estilo se
 * crean con `themed`, que las vuelve a calcular cuando cambia el modo. Así ningún componente tiene que enterarse.
 */
export const colors: Colors = { ...light };

let current: Scheme = 'light';
let version = 0;
export const getScheme = () => current;

export function applyScheme(scheme: Scheme) {
  if (scheme === current) return;
  current = scheme;
  Object.assign(colors, palettes[scheme]);
  setAisleScheme(scheme);
  version++;
}

/** Hoja de estilos que se recalcula sola al cambiar de modo. Se usa en lugar de `StyleSheet.create` a secas. */
export function themed<T extends Record<string, unknown>>(factory: () => T): T {
  let cached: T | null = null;
  let at = -1;
  const get = () => {
    if (cached === null || at !== version) {
      cached = factory();
      at = version;
    }
    return cached;
  };
  return new Proxy({} as T, {
    get: (_t, key) => get()[key as keyof T],
    has: (_t, key) => key in get(),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_t, key) => ({ enumerable: true, configurable: true, value: get()[key as keyof T] }),
  });
}

export const space = { xs: 4, sm: 8, md: 12, lg: 18, xl: 26, xxl: 36 };
export const radius = { sm: 6, md: 10, lg: 14, xl: 24, pill: 999 };

const D = 'display' as const;

export const type = {
  hero: { fontFamily: D, fontSize: 64, fontWeight: '800' as const, letterSpacing: -1, lineHeight: 66 },
  largeTitle: { fontFamily: D, fontSize: 40, fontWeight: '800' as const, letterSpacing: -0.4, lineHeight: 42 },
  title: { fontFamily: D, fontSize: 26, fontWeight: '700' as const, letterSpacing: -0.1, lineHeight: 28 },
  section: { fontFamily: D, fontSize: 20, fontWeight: '700' as const, lineHeight: 22 },
  number: { fontFamily: D, fontSize: 20, fontWeight: '700' as const },
  body: { fontSize: 16, fontWeight: '500' as const, lineHeight: 21 },
  bodyStrong: { fontSize: 16, fontWeight: '700' as const, lineHeight: 21 },
  small: { fontSize: 14, fontWeight: '500' as const, lineHeight: 18 },
  caption: { fontSize: 13, fontWeight: '600' as const },
  micro: { fontSize: 12, fontWeight: '600' as const },
};

export const shadow = {
  elevation: 2,
  shadowColor: '#101B3B',
  shadowOpacity: 0.12,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
};
