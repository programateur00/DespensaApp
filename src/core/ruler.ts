/** Matemática de la regla de peso (la barra que se desliza a izquierda y derecha). Sin nada de pantalla, para poder probarla. */

export type RulerUnit = 'g' | 'ml' | 'ud';

export interface RulerConfig {
  /** Salto entre marcas y al que se redondea mientras se desliza. */
  step: number;
  /** Píxeles que ocupa una unidad en la regla. */
  pxPerUnit: number;
  min: number;
  max: number;
  /** Cada cuántas marcas hay una grande con número. */
  labelEvery: number;
  /** Cantidades de un toque. */
  presets: number[];
  /** Botones de ajuste fino. */
  nudges: number[];
}

export function rulerConfig(unit: RulerUnit): RulerConfig {
  if (unit === 'ud') return { step: 1, pxPerUnit: 56, min: 0, max: 60, labelEvery: 1, presets: [1, 2, 3, 4], nudges: [-1, 1] };
  return { step: 5, pxPerUnit: 1.7, min: 0, max: 20000, labelEvery: 50, presets: [50, 100, 150, 200, 250, 300], nudges: [-10, -1, 1, 10] };
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * El valor tras arrastrar `dx` píxeles desde `start`. La regla sigue al dedo: si la arrastras a la izquierda, la marca
 * central pasa a números mayores.
 */
export function valueAfterDrag(start: number, dx: number, cfg: RulerConfig): number {
  const raw = start - dx / cfg.pxPerUnit;
  return clamp(round2(Math.round(raw / cfg.step) * cfg.step), cfg.min, cfg.max);
}

export interface Tick {
  value: number;
  /** Posición horizontal en píxeles dentro de una regla de ancho `width` (la marca central está en width / 2). */
  x: number;
  major: boolean;
  label: string | null;
}

/** Las marcas que caben a la vista cuando el valor es `value`. */
export function ticksAround(value: number, width: number, cfg: RulerConfig): Tick[] {
  const half = width / 2 / cfg.pxPerUnit;
  const first = Math.ceil((value - half) / cfg.step - 1);
  const last = Math.floor((value + half) / cfg.step + 1);
  const out: Tick[] = [];
  for (let i = first; i <= last; i++) {
    const v = round2(i * cfg.step);
    if (v < cfg.min || v > cfg.max) continue;
    const major = Math.abs(v % cfg.labelEvery) < 1e-9;
    out.push({ value: v, x: width / 2 + (v - value) * cfg.pxPerUnit, major, label: major ? String(v) : null });
  }
  return out;
}

/** Texto escrito a mano ("137", "137,5", "137 g") → número, o null si no vale. */
export function parseTyped(text: string, cfg: RulerConfig): number | null {
  const cleaned = text.trim().replace(',', '.').replace(/\s*(g|ml|ud|uds)$/i, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return clamp(round2(Number(cleaned)), cfg.min, cfg.max);
}

/** Cómo se enseña un valor: "300 g", "2,5 ud". */
export function formatValue(value: number, unit: RulerUnit): string {
  return `${String(round2(value)).replace('.', ',')} ${unit}`;
}
