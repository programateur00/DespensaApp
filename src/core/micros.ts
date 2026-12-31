/**
 * Vitaminas y minerales. Cada producto puede traer sus valores por 100 g/ml (OpenFoodFacts los da a veces);
 * la app los suma igual que los macros. Todo en mg o µg según el nutriente (ver `unit`).
 */

export type MicroKey =
  | 'vitA'
  | 'vitD'
  | 'vitE'
  | 'vitK'
  | 'vitC'
  | 'b1'
  | 'b2'
  | 'b3'
  | 'b6'
  | 'b9'
  | 'b12'
  | 'calcium'
  | 'phosphorus'
  | 'magnesium'
  | 'iron'
  | 'zinc'
  | 'potassium';

/** Cantidad de cada nutriente en su unidad (mg o µg). Falta = dato desconocido. */
export type Micros = Partial<Record<MicroKey, number>>;

export interface MicroDef {
  key: MicroKey;
  label: string;
  unit: 'mg' | 'µg';
  group: 'vitamin' | 'mineral';
  /** Valor de referencia diario (VRN, Reglamento UE 1169/2011), en `unit`. */
  nrv: number;
  /** Clave en `nutriments` de OpenFoodFacts (siempre en gramos por 100 g, sin el sufijo `_100g`). */
  off: string;
}

export const MICROS: readonly MicroDef[] = [
  { key: 'vitA', label: 'Vitamina A', unit: 'µg', group: 'vitamin', nrv: 800, off: 'vitamin-a' },
  { key: 'vitD', label: 'Vitamina D', unit: 'µg', group: 'vitamin', nrv: 5, off: 'vitamin-d' },
  { key: 'vitE', label: 'Vitamina E', unit: 'mg', group: 'vitamin', nrv: 12, off: 'vitamin-e' },
  { key: 'vitK', label: 'Vitamina K', unit: 'µg', group: 'vitamin', nrv: 75, off: 'vitamin-k' },
  { key: 'vitC', label: 'Vitamina C', unit: 'mg', group: 'vitamin', nrv: 80, off: 'vitamin-c' },
  { key: 'b1', label: 'Vitamina B1 (tiamina)', unit: 'mg', group: 'vitamin', nrv: 1.1, off: 'vitamin-b1' },
  { key: 'b2', label: 'Vitamina B2 (riboflavina)', unit: 'mg', group: 'vitamin', nrv: 1.4, off: 'vitamin-b2' },
  { key: 'b3', label: 'Vitamina B3 (niacina)', unit: 'mg', group: 'vitamin', nrv: 16, off: 'vitamin-pp' },
  { key: 'b6', label: 'Vitamina B6', unit: 'mg', group: 'vitamin', nrv: 1.4, off: 'vitamin-b6' },
  { key: 'b9', label: 'Vitamina B9 (ácido fólico)', unit: 'µg', group: 'vitamin', nrv: 200, off: 'vitamin-b9' },
  { key: 'b12', label: 'Vitamina B12', unit: 'µg', group: 'vitamin', nrv: 2.5, off: 'vitamin-b12' },
  { key: 'calcium', label: 'Calcio', unit: 'mg', group: 'mineral', nrv: 800, off: 'calcium' },
  { key: 'phosphorus', label: 'Fósforo', unit: 'mg', group: 'mineral', nrv: 700, off: 'phosphorus' },
  { key: 'magnesium', label: 'Magnesio', unit: 'mg', group: 'mineral', nrv: 375, off: 'magnesium' },
  { key: 'iron', label: 'Hierro', unit: 'mg', group: 'mineral', nrv: 14, off: 'iron' },
  { key: 'zinc', label: 'Zinc', unit: 'mg', group: 'mineral', nrv: 10, off: 'zinc' },
  { key: 'potassium', label: 'Potasio', unit: 'mg', group: 'mineral', nrv: 2000, off: 'potassium' },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Lee las vitaminas y minerales de `nutriments` de OpenFoodFacts (gramos por 100 g → mg o µg). */
export function microsFromNutriments(n: Record<string, unknown> | undefined): Micros {
  const out: Micros = {};
  if (!n) return out;
  for (const def of MICROS) {
    const grams = num(n[`${def.off}_100g`]);
    if (grams === null || grams < 0) continue;
    out[def.key] = round2(grams * (def.unit === 'mg' ? 1e3 : 1e6));
  }
  return out;
}

export function hasMicros(m: Micros | undefined): boolean {
  return !!m && Object.keys(m).length > 0;
}

/** Valores por 100 → los de una cantidad concreta. */
export function scaleMicros(m: Micros | undefined, amount: number): Micros | undefined {
  if (!hasMicros(m)) return undefined;
  const out: Micros = {};
  for (const [k, v] of Object.entries(m!)) if (typeof v === 'number') out[k as MicroKey] = round2((v * amount) / 100);
  return out;
}

export function addMicros(a: Micros | undefined, b: Micros | undefined): Micros | undefined {
  if (!hasMicros(a)) return hasMicros(b) ? { ...b } : undefined;
  if (!hasMicros(b)) return { ...a };
  const out: Micros = { ...a };
  for (const [k, v] of Object.entries(b!)) {
    if (typeof v === 'number') out[k as MicroKey] = round2((out[k as MicroKey] ?? 0) + v);
  }
  return out;
}

/** "1,5 mg", "320 µg" (sin ceros de más y con coma decimal). */
export function formatMicro(def: MicroDef, value: number): string {
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const k = 10 ** digits;
  return `${String(Math.round(value * k) / k).replace('.', ',')} ${def.unit}`;
}

/** Porcentaje del valor de referencia diario, redondeado ("12 %"). */
export function nrvPercent(def: MicroDef, value: number): number {
  return Math.round((value / def.nrv) * 100);
}
