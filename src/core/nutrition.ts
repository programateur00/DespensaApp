import { Macros100g } from './types';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Macros de una cantidad concreta (en g o ml, según la base del producto) a partir de los valores por 100. */
export function macrosForAmount(macros100g: Macros100g, amount: number): Macros100g {
  const factor = amount / 100;
  const scale = (v: number | null): number | null => (v === null ? null : round1(v * factor));
  return {
    kcal: macros100g.kcal === null ? null : Math.round(macros100g.kcal * factor),
    protein: scale(macros100g.protein),
    fat: scale(macros100g.fat),
    saturatedFat: scale(macros100g.saturatedFat),
    carbs: scale(macros100g.carbs),
    sugars: scale(macros100g.sugars),
    fiber: scale(macros100g.fiber),
    salt: scale(macros100g.salt),
  };
}

/** "12,5" / "12.5" / " 12 g " → 12.5 / 12.5 / 12. Vacío o inválido → null. Negativos → null. */
export function parseDecimal(text: string): number | null {
  const cleaned = text.trim().replace(',', '.').replace(/\s*(g|ml|kcal)$/i, '');
  if (cleaned === '' || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}
