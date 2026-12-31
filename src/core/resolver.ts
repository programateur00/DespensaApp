import { normalizeBarcode } from './barcode';
import { LabelReadResult } from './labelReader';
import { OffClient } from './openfoodfacts';
import { ProductStore } from './store';
import { Basis, isComplete, Macros100g, missingCoreFields, Product } from './types';

export type ResolveOutcome =
  | { status: 'invalid_barcode' }
  | { status: 'resolved'; product: Product; via: 'store' | 'openfoodfacts' }
  /**
   * No hay datos nutricionales fiables: la UI debe ofrecer fotografiar la tabla del envase.
   * `partial` trae lo que OFF sí tenía (nombre, marca, tamaño) para precargar la ficha.
   */
  | {
      status: 'needs_label';
      barcode: string;
      reason: 'not_found' | 'incomplete' | 'lookup_failed';
      partial?: Product;
    };

export interface ResolverDeps {
  store: ProductStore;
  off: OffClient;
}

/** Cascada: caché local → OpenFoodFacts → (la UI pide foto de la tabla). Lo encontrado en OFF se guarda. */
export async function resolveBarcode(rawBarcode: string, deps: ResolverDeps): Promise<ResolveOutcome> {
  const barcode = normalizeBarcode(rawBarcode);
  if (!barcode) return { status: 'invalid_barcode' };

  const cached = await deps.store.getByBarcode(barcode);
  if (cached) return { status: 'resolved', product: cached, via: 'store' };

  const lookup = await deps.off.lookupBarcode(barcode);
  switch (lookup.status) {
    case 'found':
      await deps.store.put(lookup.product);
      return { status: 'resolved', product: lookup.product, via: 'openfoodfacts' };
    case 'incomplete':
      return { status: 'needs_label', barcode, reason: 'incomplete', partial: lookup.product };
    case 'not_found':
      return { status: 'needs_label', barcode, reason: 'not_found' };
    case 'error':
      return { status: 'needs_label', barcode, reason: 'lookup_failed' };
    case 'invalid_barcode':
      return { status: 'invalid_barcode' };
  }
}

export interface RegisterFromLabelInput {
  /** Código de barras escaneado, si lo hay. Sin él, el producto queda como "manual:<id>". */
  barcode?: string;
  name: string;
  brand?: string | null;
  packageSize?: number | null;
  label: LabelReadResult;
  /** Valores tal como los dejó el usuario en la tarjeta de confirmación (tienen prioridad sobre la lectura). */
  confirmedMacros?: Partial<Macros100g>;
  basis?: Basis;
}

export class RegisterProductError extends Error {}

/** Da de alta un producto a partir de la tabla leída y confirmada. Alta única: queda guardado para siempre. */
export async function registerProductFromLabel(
  input: RegisterFromLabelInput,
  store: ProductStore,
  now = new Date(),
): Promise<Product> {
  const name = input.name.trim();
  if (!name) throw new RegisterProductError('El producto necesita un nombre.');

  let barcode: string | null = null;
  if (input.barcode !== undefined) {
    barcode = normalizeBarcode(input.barcode);
    if (!barcode) throw new RegisterProductError('Código de barras no válido.');
  }

  const macros: Macros100g = { ...input.label.macros, ...stripUndefined(input.confirmedMacros) };
  const missing = missingCoreFields(macros);
  if (missing.length > 0) {
    throw new RegisterProductError(`Faltan valores obligatorios: ${missing.join(', ')}.`);
  }

  const product: Product = {
    id: barcode ?? `manual:${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    barcode,
    name,
    brand: input.brand ?? null,
    basis: input.basis ?? input.label.basis,
    packageSize: input.packageSize ?? null,
    macros100g: macros,
    servingSize: input.label.servingSize,
    source: input.label.source,
    complete: isComplete(macros),
    learnedAt: now.toISOString(),
  };
  await store.put(product);
  return product;
}

function stripUndefined<T extends object>(o: T | undefined): Partial<T> {
  if (!o) return {};
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
