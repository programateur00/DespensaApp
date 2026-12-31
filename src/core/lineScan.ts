import { normalizeBarcode } from './barcode';
import { resolveBarcode, ResolverDeps } from './resolver';
import type { Product } from './types';

export type LineScanEvent =
  | { type: 'resolved'; product: Product }
  /** OpenFoodFacts no tiene datos fiables: hay que leer la tabla nutricional (con el código ya conocido). */
  | { type: 'needs_label'; barcode: string; reason: 'not_found' | 'incomplete' | 'lookup_failed'; partial?: Product }
  | { type: 'ignored'; reason: 'invalid' | 'duplicate' };

/**
 * Escaneo de UN producto para una línea concreta de Comer. La cámara dispara el mismo código decenas de veces
 * por segundo: mientras uno se resuelve, o una vez resuelto, los repetidos se descartan de forma síncrona.
 */
export function createLineScan(deps: ResolverDeps) {
  const seen = new Set<string>();

  async function handleCode(raw: string): Promise<LineScanEvent> {
    const barcode = normalizeBarcode(raw);
    if (!barcode) return { type: 'ignored', reason: 'invalid' };
    if (seen.has(barcode)) return { type: 'ignored', reason: 'duplicate' };
    seen.add(barcode); // antes de cualquier await

    let outcome;
    try {
      outcome = await resolveBarcode(barcode, deps);
    } catch {
      outcome = { status: 'needs_label' as const, barcode, reason: 'lookup_failed' as const };
    }
    if (outcome.status === 'invalid_barcode') {
      seen.delete(barcode);
      return { type: 'ignored', reason: 'invalid' };
    }
    if (outcome.status === 'resolved') return { type: 'resolved', product: outcome.product };
    if (outcome.reason === 'lookup_failed') seen.delete(barcode); // sin red: se puede reintentar apuntando de nuevo
    return { type: 'needs_label', barcode, reason: outcome.reason, partial: outcome.partial };
  }

  return {
    handleCode,
    /** Olvida los códigos vistos (p. ej. tras guardar la tabla a mano, o al volver a apuntar). */
    reset: () => seen.clear(),
  };
}

export type LineScan = ReturnType<typeof createLineScan>;
