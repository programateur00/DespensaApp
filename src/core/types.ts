import type { AisleId } from './aisle';
import type { Micros } from './micros';

/** Valores nutricionales por 100 g (o por 100 ml si basis === 'ml'). null = dato no disponible. */
export interface Macros100g {
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  saturatedFat: number | null;
  carbs: number | null;
  sugars: number | null;
  fiber: number | null;
  salt: number | null;
}

export type Basis = 'g' | 'ml';

export type ProductSource = 'openfoodfacts' | 'label_ocr' | 'label_llm' | 'manual' | 'generic';

export interface Product {
  /** Código de barras normalizado (EAN-13) si se conoce; si no, "manual:<id>". */
  id: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  basis: Basis;
  /** Tamaño del envase en la unidad de `basis` (g o ml). */
  packageSize: number | null;
  macros100g: Macros100g;
  /** Vitaminas y minerales por 100 g/ml (mg o µg), si se conocen. */
  micros100g?: Micros;
  servingSize: number | null;
  /** Pasillo del súper. Si falta, se deduce del nombre. */
  aisle?: AisleId;
  source: ProductSource;
  /** true si están kcal, proteína, grasa e hidratos. */
  complete: boolean;
  learnedAt: string;
}

export const CORE_FIELDS = ['kcal', 'protein', 'fat', 'carbs'] as const;
export type CoreField = (typeof CORE_FIELDS)[number];

export function emptyMacros(): Macros100g {
  return {
    kcal: null,
    protein: null,
    fat: null,
    saturatedFat: null,
    carbs: null,
    sugars: null,
    fiber: null,
    salt: null,
  };
}

export function missingCoreFields(m: Macros100g): CoreField[] {
  return CORE_FIELDS.filter((f) => m[f] === null);
}

export function isComplete(m: Macros100g): boolean {
  return missingCoreFields(m).length === 0;
}
