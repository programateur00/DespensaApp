import { lineTokens, wordsMatch } from './foodMatch';
import type { PantryItem } from './pantry';
import type { Product } from './types';

/**
 * Tras confirmar un ticket de Lidl, la despensa tiene líneas sin macros ("PACK LLET SEMI"). Al escanear el producto
 * ("Leche semidesnatada Hacendado") hay que enlazarlo con SU línea en vez de crear una duplicada.
 */

/** Líneas de la despensa que no tienen producto (macros) todavía. */
export const unlinkedLines = (items: readonly PantryItem[]): PantryItem[] => items.filter((i) => !i.product);

/**
 * Líneas sin macros a las que podría corresponder este producto: todas las palabras de la línea están en el nombre o
 * la marca del producto ("PACK LLET SEMI" ⊂ "Leche semidesnatada"). Si hay varias, quedan solo las más concretas
 * ("FORMATGE BURGOS 0%" gana a "FORMATGE BURGOS" si el producto dice "Queso Burgos 0%").
 */
export function linkCandidates(product: Product, lines: readonly PantryItem[]): PantryItem[] {
  const words = lineTokens(`${product.name} ${product.brand ?? ''}`);
  let bestSize = 0;
  const fits: { item: PantryItem; size: number }[] = [];
  for (const item of lines) {
    if (item.product) continue;
    const tokens = lineTokens(item.name);
    if (tokens.length === 0) continue;
    if (!tokens.every((t) => words.some((w) => wordsMatch(t, w)))) continue;
    fits.push({ item, size: tokens.length });
    bestSize = Math.max(bestSize, tokens.length);
  }
  return fits.filter((f) => f.size === bestSize).map((f) => f.item);
}

export type LinkPlan =
  /** Se enlaza con esta línea del ticket (conserva su cantidad). */
  | { kind: 'link'; item: PantryItem }
  /** Hay varias líneas posibles: que elija el usuario. */
  | { kind: 'choose'; options: PantryItem[] }
  /** No hay línea del ticket para esto: se añade como producto nuevo. */
  | { kind: 'new' };

/**
 * Qué hacer con cada producto escaneado al llevarlo a la despensa. Cada línea se usa una sola vez: dos yogures
 * distintos no se enlazan con la misma línea.
 * `choices` = lo que el usuario ya eligió (id de la línea, o 'new' para añadir uno nuevo).
 */
export function planPantryLinks(
  products: readonly Product[],
  items: readonly PantryItem[],
  choices: Readonly<Record<string, string>> = {},
): LinkPlan[] {
  const taken = new Set<string>();
  // ya hay una línea con este producto: se suma a ella, no se enlaza otra
  const hasProduct = (p: Product) => items.some((i) => i.product?.id === p.id);
  // las elegidas a mano mandan, y no pueden quitárselas otras
  for (const p of products) {
    const c = choices[p.id];
    if (c && c !== 'new') taken.add(c);
  }
  return products.map((p): LinkPlan => {
    const c = choices[p.id];
    if (c === 'new') return { kind: 'new' };
    if (c) {
      const item = items.find((i) => i.id === c && !i.product);
      return item ? { kind: 'link', item } : { kind: 'new' };
    }
    if (hasProduct(p)) return { kind: 'new' }; // pantry.add() lo suma a la línea que ya tiene este producto
    const free = items.filter((i) => !i.product && !taken.has(i.id));
    const options = linkCandidates(p, free);
    if (options.length === 0) return { kind: 'new' };
    if (options.length === 1) {
      taken.add(options[0]!.id);
      return { kind: 'link', item: options[0]! };
    }
    return { kind: 'choose', options };
  });
}
