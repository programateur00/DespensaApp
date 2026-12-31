import { Product } from './types';

export type PantryUnit = 'unidad' | 'kg' | 'g' | 'l' | 'ml';

/**
 * Una línea de la despensa. Puede venir de un ticket (`ticketId`, aún sin enlazar a ningún producto)
 * o de escanear un código (`product` con sus macros). Guarda una copia del producto para no depender
 * de nada externo.
 */
export interface PantryItem {
  id: string; // escaneo: product.id (repetirlo suma cantidad) · ticket: id estable de la línea
  name: string;
  quantity: number;
  unit: PantryUnit;
  addedAt: number;
  purchasedAt?: string; // fecha del ticket (ISO yyyy-mm-dd)
  ticketId?: string; // de qué ticket viene, para poder quitarlo entero
  product?: Product; // si está enlazado: nombre, macros y envase
}

/** Lo que hace falta para añadir una línea (la fecha de alta la pone la despensa). */
export type PantryDraft = Omit<PantryItem, 'addedAt'>;

/** Lo que se descontó al comer algo, para poder devolverlo si se borra ese registro. */
export interface ConsumeToken {
  itemId: string;
  delta: number; // cantidad realmente descontada (en la unidad de la línea)
  removed: PantryItem | null; // la línea entera, si se agotó y desapareció
  /**
   * Copia de la línea tal como estaba al descontar. Si otra comida la agota después y la línea desaparece, con esto
   * se puede volver a crear al borrar este registro (antes ese stock se perdía).
   */
  line?: PantryItem;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Lo guardado puede venir roto (versión antigua, escritura a medias): una línea sin id o sin cantidad válida se descarta. */
function isValidItem(i: unknown): i is PantryItem {
  const o = i as Partial<PantryItem> | null;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && typeof o.quantity === 'number' && Number.isFinite(o.quantity) && o.quantity > 0;
}

/** Dónde se guarda la despensa. En la app es AsyncStorage; en tests, memoria. */
export interface PantryStorage {
  load(): Promise<PantryItem[]>;
  save(items: PantryItem[]): Promise<void>;
}

export class InMemoryPantryStorage implements PantryStorage {
  constructor(public items: PantryItem[] = []) {}
  async load() {
    return this.items;
  }
  async save(items: PantryItem[]) {
    this.items = items;
  }
}

/**
 * Despensa persistente. Cada cambio se guarda; las operaciones se encadenan para que dos cambios
 * seguidos (p. ej. dos toques rápidos en "borrar") nunca se pisen al escribir.
 */
export function createPantry(storage: PantryStorage, now: () => number = Date.now) {
  let items: readonly PantryItem[] = [];
  let loadPromise: Promise<void> | null = null;
  let loadFailed = false;
  const listeners = new Set<() => void>();
  let queue: Promise<unknown> = Promise.resolve();

  const emit = () => listeners.forEach((l) => l());

  /** Aplica el cambio en memoria al instante (la pantalla responde ya) y lo guarda en segundo plano. */
  function commit(next: readonly PantryItem[]): Promise<void> {
    items = next;
    emit();
    // Si la carga inicial sigue en curso, se espera: así nunca se escribe encima de lo que aún no se ha leído.
    // Se guarda el estado actual en el momento de escribir (ya con lo cargado del disco), no el de cuando se pidió.
    const write = queue.then(beforeSave).then(() => storage.save([...items]));
    queue = write.catch(() => {});
    return write;
  }

  function load(): Promise<void> {
    loadPromise ??= (async () => {
      const stored = (await storage.load()).filter(isValidItem);
      // Si ya hubo cambios antes de terminar de cargar, no se pierden: se prioriza lo que hay en memoria.
      const merged = [...items];
      for (const s of stored) if (!merged.some((m) => m.id === s.id)) merged.push(s);
      items = merged;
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

  /** Suma productos escaneados (los repetidos aumentan la cantidad). */
  function add(products: Product[]): Promise<void> {
    const next = items.map((i) => ({ ...i }));
    for (const p of products) {
      // También cuenta la línea de un ticket ya enlazada con este producto (su id es el del ticket, no el del producto):
      // antes, volver a escanearlo creaba una segunda línea del mismo producto. Solo si va por unidades: a una línea
      // comprada al peso no se le puede sumar «1».
      const existing = next.find((i) => i.id === p.id) ?? next.find((i) => i.product?.id === p.id && i.unit === 'unidad');
      if (existing) {
        existing.quantity = round3(existing.quantity + 1);
        existing.product = p;
      }
      else next.push({ id: p.id, name: p.name, product: p, quantity: 1, unit: 'unidad', addedAt: now() });
    }
    return commit(next);
  }

  /**
   * Añade líneas ya preparadas (p. ej. las de un ticket). Es idempotente: una línea con un id que ya
   * existe se ignora, así que añadir dos veces el mismo ticket no duplica nada.
   */
  function addDrafts(drafts: PantryDraft[]): Promise<void> {
    const next = [...items];
    for (const d of drafts) {
      if (next.some((i) => i.id === d.id)) continue;
      next.push({ ...d, addedAt: now() });
    }
    return commit(next);
  }

  /** ¿Hay algo de este ticket en la despensa? */
  function hasTicket(ticketId: string): boolean {
    return items.some((i) => i.ticketId === ticketId);
  }

  /** Quita de la despensa todo lo que vino de un ticket. Devuelve lo quitado (para poder deshacer). */
  function removeByTicket(ticketId: string): PantryItem[] {
    const removed = items.filter((i) => i.ticketId === ticketId);
    if (removed.length === 0) return [];
    commit(items.filter((i) => i.ticketId !== ticketId)).catch(() => {});
    return removed;
  }

  /** Borra una línea entera. Devuelve lo borrado (para poder deshacer). */
  function remove(id: string): PantryItem | null {
    const found = items.find((i) => i.id === id);
    if (!found) return null;
    commit(items.filter((i) => i.id !== id)).catch(() => {});
    return found;
  }

  /** Cambia la cantidad; a 0 (o menos) la línea desaparece. */
  function setQuantity(id: string, quantity: number): void {
    if (!Number.isFinite(quantity)) return;
    if (quantity <= 0) {
      remove(id);
      return;
    }
    // También las unidades admiten decimales: al comer un cuarto de envase quedan 0,75 y se tiene que poder corregir
    // sin que la línea se quede a 0 (antes se truncaba y quedaba una línea fantasma con cantidad 0).
    const next = round3(quantity);
    if (next <= 0) {
      remove(id);
      return;
    }
    commit(items.map((i) => (i.id === id ? { ...i, quantity: next } : i))).catch(() => {});
  }

  /** Vuelve a poner una línea borrada. */
  function restore(item: PantryItem): void {
    restoreMany([item]);
  }

  function restoreMany(back: PantryItem[]): void {
    const fresh = back.filter((b, n) => !items.some((i) => i.id === b.id) && back.findIndex((x) => x.id === b.id) === n);
    if (fresh.length === 0) return;
    commit([...items, ...fresh].sort((a, b) => a.addedAt - b.addedAt)).catch(() => {});
  }

  /**
   * Descuenta una cantidad (admite fracciones: 0,25 envases). Si se agota, la línea desaparece.
   * Devuelve lo necesario para deshacerlo, o null si la línea ya no existe.
   */
  function consume(id: string, delta: number): ConsumeToken | null {
    const found = items.find((i) => i.id === id);
    if (!found || !Number.isFinite(delta) || delta <= 0) return null;
    const left = round3(found.quantity - delta);
    if (left <= 0.0005) {
      commit(items.filter((i) => i.id !== id)).catch(() => {});
      return { itemId: id, delta: found.quantity, removed: found, line: found };
    }
    commit(items.map((i) => (i.id === id ? { ...i, quantity: left } : i))).catch(() => {});
    return { itemId: id, delta, removed: null, line: found };
  }

  /** Devuelve a la despensa lo descontado por `consume`. */
  function unconsume(token: ConsumeToken): void {
    if (!Number.isFinite(token.delta) || token.delta <= 0) return;
    const current = items.find((i) => i.id === token.itemId);
    if (current) {
      commit(items.map((i) => (i.id === token.itemId ? { ...i, quantity: round3(i.quantity + token.delta) } : i))).catch(
        () => {},
      );
      return;
    }
    // La línea ya no existe (se agotó con esta comida o con otra posterior): se vuelve a crear solo con lo que
    // descontó ESTE registro. Así, borrar dos comidas del mismo producto en cualquier orden devuelve todo el stock.
    const base = token.removed ?? token.line;
    if (base) restoreMany([{ ...base, quantity: round3(token.delta) }]);
  }

  /** Cambia el nombre de una línea (y el de su producto enlazado). */
  function rename(id: string, name: string): void {
    const clean = name.trim();
    if (!clean || !items.some((i) => i.id === id)) return;
    commit(
      items.map((i) => (i.id === id ? { ...i, name: clean, product: i.product ? { ...i.product, name: clean } : i.product } : i)),
    ).catch(() => {});
  }

  /** Pone al día la copia del producto en todas las líneas que lo usan (p. ej. al aprender cuánto pesa una unidad). */
  function updateProduct(product: Product): void {
    if (!items.some((i) => i.product?.id === product.id)) return;
    commit(items.map((i) => (i.product?.id === product.id ? { ...i, product, name: product.name } : i))).catch(() => {});
  }

  /** Enlaza una línea (p. ej. de un ticket) con un producto que ya tiene macros. */
  function setProduct(id: string, product: Product): void {
    if (!items.some((i) => i.id === id)) return;
    commit(items.map((i) => (i.id === id ? { ...i, product, name: product.name } : i))).catch(() => {});
  }

  function clear(): PantryItem[] {
    const old = [...items];
    commit([]).catch(() => {});
    return old;
  }

  return {
    load,
    add,
    addDrafts,
    hasTicket,
    removeByTicket,
    remove,
    setQuantity,
    restore,
    restoreMany,
    consume,
    unconsume,
    rename,
    updateProduct,
    setProduct,
    clear,
    /** Espera a que todo lo pendiente esté guardado en disco. */
    flush: () => queue,
    getItems: () => items,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Pantry = ReturnType<typeof createPantry>;
