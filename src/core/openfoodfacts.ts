import { normalizeBarcode } from './barcode';
import { aisleOf } from './aisle';
import { looksLiquid } from './basis';
import { hasMicros, microsFromNutriments } from './micros';
import { Basis, emptyMacros, isComplete, Macros100g, Product } from './types';

export interface OffClientConfig {
  /**
   * OpenFoodFacts pide un User-Agent identificable: "NombreApp/versión (contacto)".
   * Ponle un contacto real antes de publicar la app.
   */
  userAgent: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export type OffLookup =
  | { status: 'found'; product: Product }
  /** Existe en OFF pero le faltan kcal/proteína/grasa/hidratos. `product` sirve para precargar la ficha. */
  | { status: 'incomplete'; product: Product }
  | { status: 'not_found' }
  | { status: 'invalid_barcode' }
  | { status: 'error'; reason: 'network' | 'timeout' | 'http'; message: string };

const FIELDS = [
  'code',
  'product_name',
  'product_name_es',
  'generic_name',
  'generic_name_es',
  'categories',
  'brands',
  'quantity',
  'product_quantity',
  'product_quantity_unit',
  'serving_quantity',
  'nutriments',
].join(',');

const KJ_PER_KCAL = 4.184;

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function macrosFromNutriments(n: Record<string, unknown> | undefined): Macros100g {
  const m = emptyMacros();
  if (!n) return m;

  const kcal = num(n['energy-kcal_100g']);
  const kj = num(n['energy-kj_100g']) ?? num(n.energy_100g); // en OFF "energy" va en kJ
  m.kcal = kcal !== null ? kcal : kj !== null ? Math.round(kj / KJ_PER_KCAL) : null;
  m.protein = num(n.proteins_100g);
  m.fat = num(n.fat_100g);
  m.saturatedFat = num(n['saturated-fat_100g']);
  m.carbs = num(n.carbohydrates_100g);
  m.sugars = num(n.sugars_100g);
  m.fiber = num(n.fiber_100g);
  m.salt = num(n.salt_100g);
  return m;
}

/** "500 g", "1,5 L", "33 cl", "4 x 125 g" → { size, basis } en g o ml. */
export function parseQuantity(text: string | undefined): { size: number; basis: Basis } | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(',', '.');
  const m = t.match(/(?:(\d+(?:\.\d+)?)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|mg|l|cl|dl|ml)\b/);
  if (!m) return null;
  const count = m[1] ? Number(m[1]) : 1;
  const value = Number(m[2]);
  const unit = m[3];
  const factors: Record<string, [number, Basis]> = {
    kg: [1000, 'g'],
    g: [1, 'g'],
    mg: [0.001, 'g'],
    l: [1000, 'ml'],
    dl: [100, 'ml'],
    cl: [10, 'ml'],
    ml: [1, 'ml'],
  };
  const f = factors[unit as string];
  if (!f) return null;
  return { size: round1(count * value * f[0]), basis: f[1] };
}

/** `basis: null` = el producto no dice si se mide en g o en ml (se deduce luego por el nombre y la categoría). */
function packageFrom(p: Record<string, unknown>): { size: number | null; basis: Basis | null } {
  const fromText = parseQuantity(typeof p.quantity === 'string' ? p.quantity : undefined);
  const pq = num(p.product_quantity);
  const unit = typeof p.product_quantity_unit === 'string' ? p.product_quantity_unit.toLowerCase() : null;

  if (pq !== null && pq > 0) {
    if (unit === 'l') return { size: pq * 1000, basis: 'ml' };
    if (unit === 'ml' || unit === 'cl' || unit === 'dl') {
      const k = unit === 'ml' ? 1 : unit === 'cl' ? 10 : 100;
      return { size: pq * k, basis: 'ml' };
    }
    if (unit === 'kg') return { size: pq * 1000, basis: 'g' };
    // Sin unidad: si el texto de cantidad dice que es líquido, la unidad es ml.
    return { size: pq, basis: fromText?.basis ?? null };
  }
  if (fromText) return { size: fromText.size, basis: fromText.basis };
  return { size: null, basis: null };
}

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Nombre para mostrar. Muchos productos en OFF no traen `product_name`: se usa el nombre genérico, la
 * última categoría ("Yogures griegos") o, como último recurso, "Producto <marca>". Siempre algo legible.
 */
export function nameFromOff(p: Record<string, unknown>, brand: string | null): string {
  const direct = [p.product_name_es, p.product_name, p.generic_name_es, p.generic_name].find(filled);
  if (direct) return direct.trim();
  if (filled(p.categories)) {
    const last = p.categories.split(',').map((c) => c.trim().replace(/^[a-z]{2}:/i, '')).filter(Boolean).pop();
    if (last) return brand ? `${last} (${brand})` : last;
  }
  return brand ? `Producto ${brand}` : 'Producto sin nombre';
}

export function productFromOff(code: string, p: Record<string, unknown>, now = new Date()): Product {
  const macros = macrosFromNutriments(p.nutriments as Record<string, unknown> | undefined);
  const micros = microsFromNutriments(p.nutriments as Record<string, unknown> | undefined);
  const pkg = packageFrom(p);
  const brand =
    typeof p.brands === 'string' && p.brands.trim() !== '' ? p.brands.split(',')[0]!.trim() : null;
  const name = nameFromOff(p, brand);

  return {
    id: code,
    barcode: code,
    name: name.trim(),
    brand,
    basis: pkg.basis ?? (looksLiquid(name, typeof p.categories === 'string' ? p.categories : null) ? 'ml' : 'g'),
    packageSize: pkg.size,
    macros100g: macros,
    ...(hasMicros(micros) ? { micros100g: micros } : {}),
    servingSize: num(p.serving_quantity),
    aisle: aisleOf(name, typeof p.categories === 'string' ? p.categories : null),
    source: 'openfoodfacts',
    complete: isComplete(macros),
    learnedAt: now.toISOString(),
  };
}

export function createOffClient(config: OffClientConfig) {
  const baseUrl = (config.baseUrl ?? 'https://world.openfoodfacts.org').replace(/\/$/, '');
  const doFetch = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? 8000;

  async function lookupBarcode(rawBarcode: string): Promise<OffLookup> {
    const code = normalizeBarcode(rawBarcode);
    if (!code) return { status: 'invalid_barcode' };

    const url = `${baseUrl}/api/v2/product/${code}.json?fields=${FIELDS}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await doFetch(url, {
        headers: { 'User-Agent': config.userAgent, Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (e) {
      const aborted = e instanceof Error && e.name === 'AbortError';
      return {
        status: 'error',
        reason: aborted ? 'timeout' : 'network',
        message: e instanceof Error ? e.message : String(e),
      };
    } finally {
      clearTimeout(timer);
    }

    // OFF responde 404 con status 0 cuando el producto no existe.
    if (res.status === 404) return { status: 'not_found' };
    if (!res.ok) return { status: 'error', reason: 'http', message: `HTTP ${res.status}` };

    let body: { status?: number; product?: Record<string, unknown> };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      return { status: 'error', reason: 'http', message: 'Respuesta no es JSON válido' };
    }

    if (body.status !== 1 || !body.product) return { status: 'not_found' };

    const product = productFromOff(code, body.product);
    return product.complete ? { status: 'found', product } : { status: 'incomplete', product };
  }

  return { lookupBarcode };
}

export type OffClient = ReturnType<typeof createOffClient>;
