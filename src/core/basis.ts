import { normalizeText, STOPWORDS } from './foodText';
import type { Basis } from './types';

/** Palabras que, como nombre principal o como categoría, indican un líquido (se mide en ml). */
const LIQUID_WORDS = new Set([
  'leche', 'zumo', 'jugo', 'agua', 'bebida', 'refresco', 'cerveza', 'vino', 'aceite', 'vinagre', 'caldo', 'batido',
  'kefir', 'gazpacho', 'horchata', 'sidra', 'cava', 'licor', 'whisky', 'ginebra', 'vodka', 'tonica',
  'infusion', 'sirope', 'nata', 'smoothie',
  'milk', 'juice', 'water', 'beverage', 'drink', 'beer', 'wine', 'oil', 'vinegar', 'broth', 'soda', 'milks',
  'beverages', 'drinks', 'juices', 'waters', 'beers', 'wines', 'oils', 'vinegars', 'broths', 'sodas',
]);
// "nata" y "leche de..." pueden ser líquidas; "queso de nata" no: solo cuenta la primera palabra del nombre.

const plural = (w: string) => (w.endsWith('s') && w.length > 4 ? w.slice(0, -1) : w);
const isLiquidWord = (w: string) => LIQUID_WORDS.has(w) || LIQUID_WORDS.has(plural(w));

/**
 * ¿Es un líquido? Mira la primera palabra del nombre ("Leche entera" sí, "Chocolate con leche" no) y las categorías
 * de OpenFoodFacts (última palabra de cada categoría: "Leches", "Plant-based milk", "Bebidas"; o que empiece por "bebidas").
 */
export function looksLiquid(name: string, categories?: string | null): boolean {
  const first = normalizeText(name)
    .split(' ')
    .find((t) => t && !STOPWORDS.has(t));
  if (first && isLiquidWord(first)) return true;

  if (!categories) return false;
  for (const raw of categories.split(',')) {
    const words = normalizeText(raw.replace(/^[a-z]{2}:/i, '')).split(' ').filter(Boolean);
    if (words.length === 0) continue;
    if (['bebidas', 'beverages', 'aceites', 'aceite'].includes(words[0]!)) return true;
    if (isLiquidWord(words[words.length - 1]!)) return true;
  }
  return false;
}

export const basisLabel = (b: Basis) => (b === 'ml' ? 'Líquido (ml)' : 'Sólido (g)');
