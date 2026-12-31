import { Product } from './types';

/** Almacén local de productos aprendidos. En la app se implementa sobre AsyncStorage (ver adapters/). */
export interface ProductStore {
  getByBarcode(barcode: string): Promise<Product | null>;
  put(product: Product): Promise<void>;
  /** Todos los productos aprendidos (para reconocer lo que dices aunque no esté en la despensa). */
  list?(): Promise<Product[]>;
  /** Borra un producto aprendido (desde la pantalla Productos). */
  remove?(id: string): Promise<void>;
}

export class InMemoryProductStore implements ProductStore {
  private byId = new Map<string, Product>();

  async getByBarcode(barcode: string): Promise<Product | null> {
    return this.byId.get(barcode) ?? null;
  }

  async put(product: Product): Promise<void> {
    this.byId.set(product.id, product);
  }

  async list(): Promise<Product[]> {
    return this.all();
  }

  async remove(id: string): Promise<void> {
    this.byId.delete(id);
  }

  all(): Product[] {
    return [...this.byId.values()];
  }
}
