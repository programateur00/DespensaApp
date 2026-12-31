/* eslint-disable no-bitwise -- conversión de colores hexadecimales */
import React from 'react';
import { StyleSheet } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import App from '../App';
import { AISLES } from '../src/core/aisle';
import { applyScheme, colors, getScheme, palettes, themed } from '../src/ui/theme';

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

afterEach(() => applyScheme('light'));

describe('paletas', () => {
  test('claro y oscuro definen exactamente los mismos colores', () => {
    expect(Object.keys(palettes.dark).sort()).toEqual(Object.keys(palettes.light).sort());
  });

  test.each(['light', 'dark'] as const)('%s: el texto se lee sobre cada superficie', (scheme) => {
    const p = palettes[scheme];
    for (const surface of [p.bg, p.card, p.cardHigh]) {
      expect(contrast(p.text, surface)).toBeGreaterThanOrEqual(10);
      expect(contrast(p.textSecondary, surface)).toBeGreaterThanOrEqual(6);
      expect(contrast(p.muted, surface)).toBeGreaterThanOrEqual(3.2);
    }
    expect(contrast(p.accentText, p.accent)).toBeGreaterThanOrEqual(10); // texto de los botones amarillos
    expect(contrast(p.onDark, p.toast)).toBeGreaterThanOrEqual(10); // barra de deshacer
    expect(contrast(p.accent, p.toast)).toBeGreaterThanOrEqual(4.5);
    for (const c of [p.ok, p.danger, p.info]) expect(contrast(c, p.card)).toBeGreaterThanOrEqual(3.5);
  });

  test.each(['light', 'dark'] as const)('%s: la letra de cada cartel de pasillo se lee sobre su color', (scheme) => {
    applyScheme(scheme);
    for (const meta of Object.values(AISLES)) expect(contrast(colors.onAisle, meta.color)).toBeGreaterThanOrEqual(3);
  });

  test('en oscuro la cifra clara se lee sobre el subrayado (que se suaviza)', () => {
    const over = (fg: string, rgba: string, bg: string) => {
      const m = rgba.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/)!;
      const a = Number(m[4]);
      const b = parseInt(bg.slice(1), 16);
      const mix = [Number(m[1]), Number(m[2]), Number(m[3])].map((v, i) => Math.round(v * a + [b >> 16, (b >> 8) & 255, b & 255][i]! * (1 - a)));
      return contrast(fg, `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    };
    expect(over(palettes.dark.text, palettes.dark.marker, palettes.dark.panel)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('cambio de modo', () => {
  test('applyScheme reescribe colors y themed recalcula los estilos', () => {
    const st = themed(() => StyleSheet.create({ box: { backgroundColor: colors.bg } }));
    expect(st.box.backgroundColor).toBe(palettes.light.bg);
    applyScheme('dark');
    expect(getScheme()).toBe('dark');
    expect(colors.bg).toBe(palettes.dark.bg);
    expect(st.box.backgroundColor).toBe(palettes.dark.bg);
    applyScheme('light');
    expect(st.box.backgroundColor).toBe(palettes.light.bg);
  });

  test('los pasillos cambian de color con el modo', () => {
    const light = AISLES.lacteos.color;
    applyScheme('dark');
    expect(AISLES.lacteos.color).not.toBe(light);
    applyScheme('light');
    expect(AISLES.lacteos.color).toBe(light);
  });

  test('en la app, Ajustes → Tema cambia entre Auto, Claro y Oscuro y repinta sin remontar nada', async () => {
    (globalThis as any).__permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
    let r!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      r = ReactTestRenderer.create(<App />);
    });
    const bg = () => StyleSheet.flatten(r.root.findByProps({ testID: 'pantry-screen' }).props.style).backgroundColor;
    const tap = (id: string) => act(async () => r.root.findByProps({ testID: id }).props.onPress());
    const selected = (id: string) => r.root.findAll((n) => n.props.testID === id && n.props.accessibilityState)[0]!.props.accessibilityState.selected;

    await tap('btn-settings');
    expect(selected('theme-system')).toBe(true);
    await tap('theme-light');
    expect(selected('theme-light')).toBe(true);
    expect(getScheme()).toBe('light');
    await tap('theme-dark');
    expect(getScheme()).toBe('dark');
    expect(selected('theme-dark')).toBe(true);
    await tap('settings-close');
    await tap('tab-despensa');
    expect(bg()).toBe(palettes.dark.bg); // los estilos ya usan la paleta oscura
    await tap('btn-settings');
    await tap('theme-light');
    await tap('settings-close');
    await tap('tab-despensa');
    expect(bg()).toBe(palettes.light.bg);
    await act(async () => r.unmount());
  });
});
