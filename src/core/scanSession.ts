import { normalizeBarcode } from './barcode';
import { resolveBarcode, ResolveOutcome, ResolverDeps } from './resolver';
import { Product } from './types';

export type ScanOutcome = Extract<ResolveOutcome, { status: 'resolved' | 'needs_label' }>;

export interface ScanItem {
  id: number;
  barcode: string;
  outcome: ScanOutcome;
  scannedAt: number;
}

export type ScanEvent =
  | { type: 'added'; item: ScanItem }
  | { type: 'ignored'; reason: 'invalid' | 'duplicate' };

/**
 * Sesión de escaneo continuo: la cámara no se cierra entre códigos. La cámara dispara el mismo código
 * decenas de veces por segundo, así que los duplicados se descartan de forma síncrona (también mientras
 * el primero aún se está resolviendo). Los inválidos se ignoran sin bloquear ese código.
 */
export function createScanSession(deps: ResolverDeps, now: () => number = Date.now) {
  let items: readonly ScanItem[] = [];
  const seen = new Set<string>();
  const listeners = new Set<() => void>();
  let nextId = 1;

  const emit = () => listeners.forEach((l) => l());
  const setItems = (next: readonly ScanItem[]) => {
    items = next; // nueva referencia en cada cambio: compatible con useSyncExternalStore
    emit();
  };

  async function handleCode(raw: string): Promise<ScanEvent> {
    const barcode = normalizeBarcode(raw);
    if (!barcode) return { type: 'ignored', reason: 'invalid' };
    if (seen.has(barcode)) return { type: 'ignored', reason: 'duplicate' };
    seen.add(barcode); // antes de cualquier await

    let outcome: ResolveOutcome;
    try {
      outcome = await resolveBarcode(barcode, deps);
    } catch {
      // Fallo inesperado (p. ej. el almacenamiento): queda pendiente de reintento en vez de perderse.
      outcome = { status: 'needs_label', barcode, reason: 'lookup_failed' };
    }
    if (outcome.status === 'invalid_barcode') {
      seen.delete(barcode);
      return { type: 'ignored', reason: 'invalid' };
    }
    const item: ScanItem = { id: nextId++, barcode, outcome, scannedAt: now() };
    setItems([...items, item]);
    return { type: 'added', item };
  }

  /** Quita el último producto escaneado (y permite volver a escanearlo). */
  function undoLast(): ScanItem | null {
    const last = items[items.length - 1];
    if (!last) return null;
    seen.delete(last.barcode);
    setItems(items.slice(0, -1));
    return last;
  }

  /** Quita un producto concreto de la lista (y permite volver a escanearlo). */
  function remove(id: number): ScanItem | null {
    const found = items.find((i) => i.id === id);
    if (!found) return null;
    seen.delete(found.barcode);
    setItems(items.filter((i) => i.id !== id));
    return found;
  }

  /** Vacía la lista entera (descartar el lote). */
  function clear(): ScanItem[] {
    const old = [...items];
    for (const i of old) seen.delete(i.barcode);
    setItems([]);
    return old;
  }

  /** Saca de la lista los productos ya resueltos (para llevarlos a la despensa); los pendientes se quedan. */
  function takeResolved(): Product[] {
    const done = items.filter((i) => i.outcome.status === 'resolved');
    if (done.length === 0) return [];
    for (const i of done) seen.delete(i.barcode);
    setItems(items.filter((i) => i.outcome.status !== 'resolved'));
    return done.map((i) => (i.outcome as Extract<ScanOutcome, { status: 'resolved' }>).product);
  }

  /** Vuelve a consultar un producto que quedó pendiente (p. ej. por falta de red). */
  async function retry(id: number): Promise<ScanItem | null> {
    const current = items.find((i) => i.id === id);
    if (!current) return null;
    let outcome: ResolveOutcome;
    try {
      outcome = await resolveBarcode(current.barcode, deps);
    } catch {
      return current;
    }
    if (outcome.status === 'invalid_barcode') return current;
    const updated: ScanItem = { ...current, outcome };
    setItems(items.map((i) => (i.id === id ? updated : i)));
    return updated;
  }

  /** Marca un producto pendiente como resuelto tras darlo de alta desde la tabla nutricional. */
  function markResolved(id: number, product: Product): ScanItem | null {
    const current = items.find((i) => i.id === id);
    if (!current) return null;
    const updated: ScanItem = { ...current, outcome: { status: 'resolved', product, via: 'store' } };
    setItems(items.map((i) => (i.id === id ? updated : i)));
    return updated;
  }

  /** Añade un producto dado de alta sin código de barras (código dañado o no legible). */
  function addManual(product: Product): ScanItem {
    const item: ScanItem = {
      id: nextId++,
      barcode: product.id,
      outcome: { status: 'resolved', product, via: 'store' },
      scannedAt: now(),
    };
    setItems([...items, item]);
    return item;
  }

  return {
    handleCode,
    undoLast,
    remove,
    clear,
    takeResolved,
    retry,
    markResolved,
    addManual,
    getItems: () => items,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type ScanSession = ReturnType<typeof createScanSession>;
