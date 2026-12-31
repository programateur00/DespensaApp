import React from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, TextInputProps, TextProps, TextStyle } from 'react-native';

/**
 * Tipografías de la app. En Android las fuentes personalizadas se eligen por nombre de archivo
 * (android/app/src/main/assets/fonts/<Familia>_<Peso>.ttf) y `fontWeight` no se puede mezclar con `fontFamily`,
 * así que estas piezas traducen "familia + peso" al archivo correcto.
 *
 * - `display` (Barlow Condensed): títulos, cifras y rótulos, como la señalética de un súper.
 * - cuerpo (Barlow): todo lo demás.
 */
export const DISPLAY = 'display';
export const BODY = 'body';

const FILES: Record<string, Record<string, string>> = {
  display: { '600': 'BarlowCondensed_600SemiBold', '700': 'BarlowCondensed_700Bold', '800': 'BarlowCondensed_800ExtraBold' },
  body: { '400': 'Barlow_400Regular', '500': 'Barlow_500Medium', '600': 'Barlow_600SemiBold', '700': 'Barlow_700Bold' },
};
const SCALE: Record<string, string[]> = {
  display: ['600', '700', '800'],
  body: ['400', '500', '600', '700'],
};

function nearest(family: 'display' | 'body', weight: number): string {
  const options = SCALE[family]!;
  let best = options[0]!;
  for (const o of options) if (Math.abs(Number(o) - weight) < Math.abs(Number(best) - weight)) best = o;
  return FILES[family]![best]!;
}

/** Sustituye familia lógica + peso por el nombre real del archivo de fuente. */
export function resolveFont(style: TextStyle | undefined): TextStyle {
  const flat = { ...(StyleSheet.flatten(style) ?? {}) } as { -readonly [K in keyof TextStyle]: TextStyle[K] };
  const family = flat.fontFamily === DISPLAY ? 'display' : 'body';
  if (flat.fontFamily && flat.fontFamily !== DISPLAY && flat.fontFamily !== BODY) return flat; // una fuente concreta (p. ej. monospace)
  const raw = flat.fontWeight;
  const w = raw === undefined ? (family === 'body' ? 500 : 700) : raw === 'bold' ? 700 : raw === 'normal' ? 400 : Number(raw);
  flat.fontFamily = nearest(family, w);
  delete flat.fontWeight;
  return flat;
}

export function Text({ style, ...rest }: TextProps) {
  return <RNText {...rest} style={resolveFont(style as TextStyle)} />;
}

export function TextInput({ style, ...rest }: TextInputProps) {
  return <RNTextInput {...rest} style={resolveFont(style as TextStyle)} />;
}
