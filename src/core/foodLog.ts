import type { MealTotals } from './foodMatch';
import { sumTotals } from './foodMatch';
import type { ConsumeToken } from './pantry';

/** Una cosa que has comido, con los macros calculados en el momento (no cambian si luego se edita el producto). */
export interface FoodLogEntry {
  id: string;
  at: number; // ms desde 1970
  day: string; // yyyy-mm-dd en hora local
  raw: string; // lo que dijiste
  name: string;
  productId: string | null;
  amount: number; // g o ml
  basis: 'g' | 'ml';
  macros: MealTotals;
  /** Lo que se descontó de la despensa, para devolverlo si borras este registro. */
  consumed: ConsumeToken | null;
}

export type FoodLogDraft = Omit<FoodLogEntry, 'id' | 'at' | 'day'>;

export interface FoodLogStorage {
  load(): Promise<FoodLogEntry[]>;
  save(entries: FoodLogEntry[]): Promise<void>;
}

export class InMemoryFoodLogStorage implements FoodLogStorage {
  constructor(public entries: FoodLogEntry[] = []) {}
  async load() {
    return this.entries;
  }
  async save(entries: FoodLogEntry[]) {
    this.entries = entries;
  }
}

export function dayKey(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const KEEP_UNDO_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Lo que se escribe en disco. El «deshacer» de la despensa (una copia de la línea descontada) solo sirve para lo
 * reciente; en registros de hace días se quita para que el diario no crezca sin límite dentro de una sola clave.
 */
function slim(entries: readonly FoodLogEntry[], nowMs: number): FoodLogEntry[] {
  return entries.map((e) => (e.consumed && nowMs - e.at > KEEP_UNDO_MS ? { ...e, consumed: null } : e));
}

/** Un registro guardado roto (sin macros, sin día) no debe tumbar los totales. */
function isValidEntry(e: unknown): e is FoodLogEntry {
  const o = e as Partial<FoodLogEntry> | null;
  return !!o && typeof o.id === 'string' && typeof o.day === 'string' && typeof o.at === 'number' && !!o.macros && typeof o.macros.kcal === 'number';
}

/** Diario de comidas. Mismo patrón que la despensa: cambios al instante, guardado en cola y sin pisar la carga inicial. */
export function createFoodLog(storage: FoodLogStorage, now: () => number = Date.now) {
  let entries: readonly FoodLogEntry[] = [];
  let loadPromise: Promise<void> | null = null;
  let loadFailed = false;
  let queue: Promise<unknown> = Promise.resolve();
  let seq = 0;
  const listeners = new Set<() => void>();

  const emit = () => listeners.forEach((l) => l());

  function commit(next: readonly FoodLogEntry[]): Promise<void> {
    entries = next;
    emit();
    const write = queue.then(beforeSave).then(() => storage.save(slim(entries, now())));
    queue = write.catch(() => {});
    return write;
  }

  function load(): Promise<void> {
    loadPromise ??= (async () => {
      const stored = (await storage.load()).filter(isValidEntry);
      const merged = [...entries];
      for (const s of stored) if (!merged.some((m) => m.id === s.id)) merged.push(s);
      entries = merged.sort((a, b) => a.at - b.at);
      emit();
      loadFailed = false;
    })().catch((error) => {
      loadPromise = null; // se podrá reintentar
      loadFailed = true;
      throw error;
    });
    return loadPromise;
  }

  /** Antes de escribir: se espera a la lectura y, si falló, se reintenta. Sin haber leído el disco no se escribe encima. */
  async function beforeSave(): Promise<void> {
    await loadPromise?.catch(() => {});
    if (loadFailed) await load();
  }

  function add(drafts: FoodLogDraft[]): FoodLogEntry[] {
    const at = now();
    const created = drafts.map((d) => ({ ...d, id: `f${at.toString(36)}-${seq++}`, at, day: dayKey(at) }));
    commit([...entries, ...created]).catch(() => {});
    return created;
  }

  /** Borra un registro. Devuelve lo borrado (la pantalla devuelve el stock con `consumed`). */
  function remove(id: string): FoodLogEntry | null {
    const found = entries.find((e) => e.id === id);
    if (!found) return null;
    commit(entries.filter((e) => e.id !== id)).catch(() => {});
    return found;
  }

  const forDay = (day: string) => entries.filter((e) => e.day === day);

  return {
    load,
    add,
    remove,
    forDay,
    totalsForDay: (day: string): MealTotals => sumTotals(forDay(day).map((e) => e.macros)),
    flush: () => queue,
    getEntries: () => entries,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type FoodLog = ReturnType<typeof createFoodLog>;
