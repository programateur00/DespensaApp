/** Dónde se guarda la lista de cosas descartadas. En la app es AsyncStorage; en tests, memoria. */
export interface DismissedStorage {
  load(): Promise<string[]>;
  save(ids: string[]): Promise<void>;
}

export class InMemoryDismissedStorage implements DismissedStorage {
  constructor(public ids: string[] = []) {}
  async load() {
    return this.ids;
  }
  async save(ids: string[]) {
    this.ids = ids;
  }
}

/**
 * Conjunto persistente de ids descartados (p. ej. tickets que el usuario no quiere ver más).
 * Mientras no se haya cargado, `getIds()` está vacío: la pantalla se pinta y se corrige al llegar el dato.
 */
export function createDismissedSet(storage: DismissedStorage) {
  let ids: readonly string[] = [];
  let loadPromise: Promise<void> | null = null;
  let loadFailed = false;
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function load(): Promise<void> {
    loadPromise ??= (async () => {
      const stored = await storage.load();
      ids = [...new Set([...ids, ...stored])];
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

  function commit(next: readonly string[]) {
    ids = next;
    emit();
    const write = queue.then(beforeSave).then(() => storage.save([...ids]));
    queue = write.catch(() => {});
    return write.catch(() => {});
  }

  return {
    load,
    add: (id: string) => (ids.includes(id) ? Promise.resolve() : commit([...ids, id])),
    remove: (id: string) => commit(ids.filter((i) => i !== id)),
    clear: () => commit([]),
    has: (id: string) => ids.includes(id),
    flush: () => queue,
    getIds: () => ids,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type DismissedSet = ReturnType<typeof createDismissedSet>;
