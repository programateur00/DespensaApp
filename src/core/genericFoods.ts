import type { Product } from './types';

/**
 * Alimentos frescos sin código de barras (fruta, verdura, frutos secos, huevos, carne y pescado crudos) con valores
 * medios de las tablas de composición (BEDCA / USDA), siempre en crudo, parte comestible y por 100 g (o 100 ml).
 * Sirven para decir "150 g de pimiento rojo" y que cuente macros y descuente de la línea del ticket.
 * Si escaneas un producto envasado, ese manda sobre esta tabla.
 *
 * `unit` = gramos de una unidad comestible media ("una manzana"), o null si no tiene sentido contarla por unidades.
 */
interface Row {
  slug: string;
  /** Primer nombre = el que se muestra. Los demás son otras formas de decirlo. En castellano y sin tildes da igual. */
  names: string[];
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  unit: number | null;
  basis?: 'g' | 'ml';
  /** Familia para descontar del mismo stock ("huevo cocido" gasta de la línea de huevos). Por defecto, el propio slug. */
  family?: string;
}

const ROWS: Row[] = [
  // ── fruta
  { slug: 'manzana', names: ['manzana'], kcal: 52, protein: 0.3, fat: 0.2, carbs: 13.8, unit: 170 },
  { slug: 'pera', names: ['pera'], kcal: 57, protein: 0.4, fat: 0.1, carbs: 15.2, unit: 170 },
  { slug: 'platano', names: ['plátano', 'banana'], kcal: 89, protein: 1.1, fat: 0.3, carbs: 22.8, unit: 120 },
  { slug: 'naranja', names: ['naranja'], kcal: 47, protein: 0.9, fat: 0.1, carbs: 11.8, unit: 140 },
  { slug: 'mandarina', names: ['mandarina', 'clementina'], kcal: 53, protein: 0.8, fat: 0.3, carbs: 13.3, unit: 80 },
  { slug: 'limon', names: ['limón'], kcal: 29, protein: 1.1, fat: 0.3, carbs: 9.3, unit: 60 },
  { slug: 'pomelo', names: ['pomelo'], kcal: 42, protein: 0.8, fat: 0.1, carbs: 10.7, unit: 200 },
  { slug: 'fresa', names: ['fresa', 'fresón'], kcal: 32, protein: 0.7, fat: 0.3, carbs: 7.7, unit: 15 },
  { slug: 'uva', names: ['uva'], kcal: 69, protein: 0.7, fat: 0.2, carbs: 18.1, unit: null },
  { slug: 'melocoton', names: ['melocotón', 'durazno'], kcal: 39, protein: 0.9, fat: 0.3, carbs: 9.5, unit: 150 },
  { slug: 'nectarina', names: ['nectarina'], kcal: 44, protein: 1.1, fat: 0.3, carbs: 10.6, unit: 150 },
  { slug: 'albaricoque', names: ['albaricoque'], kcal: 48, protein: 1.4, fat: 0.4, carbs: 11.1, unit: 40 },
  { slug: 'ciruela', names: ['ciruela'], kcal: 46, protein: 0.7, fat: 0.3, carbs: 11.4, unit: 60 },
  { slug: 'cereza', names: ['cereza'], kcal: 63, protein: 1.1, fat: 0.2, carbs: 16, unit: 8 },
  { slug: 'kiwi', names: ['kiwi'], kcal: 61, protein: 1.1, fat: 0.5, carbs: 14.7, unit: 75 },
  { slug: 'pina', names: ['piña'], kcal: 50, protein: 0.5, fat: 0.1, carbs: 13.1, unit: null },
  { slug: 'melon', names: ['melón'], kcal: 34, protein: 0.8, fat: 0.2, carbs: 8.2, unit: null },
  { slug: 'sandia', names: ['sandía'], kcal: 30, protein: 0.6, fat: 0.2, carbs: 7.6, unit: null },
  { slug: 'arandano', names: ['arándanos'], kcal: 57, protein: 0.7, fat: 0.3, carbs: 14.5, unit: null },
  { slug: 'frambuesa', names: ['frambuesas'], kcal: 52, protein: 1.2, fat: 0.7, carbs: 11.9, unit: null },
  { slug: 'mango', names: ['mango'], kcal: 60, protein: 0.8, fat: 0.4, carbs: 15, unit: 200 },
  { slug: 'aguacate', names: ['aguacate'], kcal: 160, protein: 2, fat: 14.7, carbs: 8.5, unit: 140 },
  { slug: 'granada', names: ['granada'], kcal: 83, protein: 1.7, fat: 1.2, carbs: 18.7, unit: null },
  { slug: 'higo', names: ['higo'], kcal: 74, protein: 0.8, fat: 0.3, carbs: 19.2, unit: 50 },
  // ── verdura y hortalizas
  { slug: 'tomate', names: ['tomate', 'tomate pera', 'tomate rama'], kcal: 18, protein: 0.9, fat: 0.2, carbs: 3.9, unit: 120 },
  { slug: 'tomate-cherry', names: ['tomate cherry', 'tomate cereza'], kcal: 18, protein: 0.9, fat: 0.2, carbs: 3.9, unit: 15 },
  { slug: 'pimiento', names: ['pimiento'], kcal: 27, protein: 1, fat: 0.3, carbs: 5.5, unit: 150 },
  { slug: 'pimiento-rojo', names: ['pimiento rojo'], kcal: 31, protein: 1, fat: 0.3, carbs: 6, unit: 150 },
  { slug: 'pimiento-verde', names: ['pimiento verde'], kcal: 20, protein: 0.9, fat: 0.2, carbs: 4.6, unit: 150 },
  { slug: 'pimiento-amarillo', names: ['pimiento amarillo'], kcal: 27, protein: 1, fat: 0.2, carbs: 6.3, unit: 150 },
  { slug: 'cebolla', names: ['cebolla'], kcal: 40, protein: 1.1, fat: 0.1, carbs: 9.3, unit: 110 },
  { slug: 'cebolleta', names: ['cebolleta', 'cebolla tierna'], kcal: 32, protein: 1.8, fat: 0.2, carbs: 7.3, unit: 30 },
  { slug: 'ajo', names: ['ajo'], kcal: 149, protein: 6.4, fat: 0.5, carbs: 33, unit: 4 },
  { slug: 'zanahoria', names: ['zanahoria'], kcal: 41, protein: 0.9, fat: 0.2, carbs: 9.6, unit: 80 },
  { slug: 'patata', names: ['patata'], kcal: 77, protein: 2, fat: 0.1, carbs: 17.5, unit: 150 },
  { slug: 'boniato', names: ['boniato', 'batata'], kcal: 86, protein: 1.6, fat: 0.1, carbs: 20.1, unit: 200 },
  { slug: 'lechuga', names: ['lechuga'], kcal: 15, protein: 1.4, fat: 0.2, carbs: 2.9, unit: null },
  { slug: 'espinaca', names: ['espinacas'], kcal: 23, protein: 2.9, fat: 0.4, carbs: 3.6, unit: null },
  { slug: 'rucula', names: ['rúcula'], kcal: 25, protein: 2.6, fat: 0.7, carbs: 3.7, unit: null },
  { slug: 'canonigos', names: ['canónigos'], kcal: 21, protein: 2, fat: 0.4, carbs: 3.6, unit: null },
  { slug: 'acelga', names: ['acelgas'], kcal: 19, protein: 1.8, fat: 0.2, carbs: 3.7, unit: null },
  { slug: 'brocoli', names: ['brócoli', 'brécol'], kcal: 34, protein: 2.8, fat: 0.4, carbs: 6.6, unit: null },
  { slug: 'coliflor', names: ['coliflor'], kcal: 25, protein: 1.9, fat: 0.3, carbs: 5, unit: null },
  { slug: 'col', names: ['col', 'repollo'], kcal: 25, protein: 1.3, fat: 0.1, carbs: 5.8, unit: null },
  { slug: 'calabacin', names: ['calabacín'], kcal: 17, protein: 1.2, fat: 0.3, carbs: 3.1, unit: 200 },
  { slug: 'calabaza', names: ['calabaza'], kcal: 26, protein: 1, fat: 0.1, carbs: 6.5, unit: null },
  { slug: 'berenjena', names: ['berenjena'], kcal: 25, protein: 1, fat: 0.2, carbs: 5.9, unit: 250 },
  { slug: 'pepino', names: ['pepino'], kcal: 15, protein: 0.7, fat: 0.1, carbs: 3.6, unit: 200 },
  { slug: 'judia-verde', names: ['judías verdes'], kcal: 31, protein: 1.8, fat: 0.2, carbs: 7, unit: null },
  { slug: 'champinon', names: ['champiñones', 'champiñón'], kcal: 22, protein: 3.1, fat: 0.3, carbs: 3.3, unit: 20 },
  { slug: 'puerro', names: ['puerro'], kcal: 61, protein: 1.5, fat: 0.3, carbs: 14.2, unit: 150 },
  { slug: 'apio', names: ['apio'], kcal: 16, protein: 0.7, fat: 0.2, carbs: 3, unit: null },
  { slug: 'esparrago', names: ['espárragos'], kcal: 20, protein: 2.2, fat: 0.1, carbs: 3.9, unit: null },
  { slug: 'remolacha', names: ['remolacha'], kcal: 43, protein: 1.6, fat: 0.2, carbs: 9.6, unit: 100 },
  { slug: 'guisante', names: ['guisantes'], kcal: 81, protein: 5.4, fat: 0.4, carbs: 14.5, unit: null },
  { slug: 'alcachofa', names: ['alcachofa'], kcal: 47, protein: 3.3, fat: 0.2, carbs: 10.5, unit: 100 },
  // ── frutos secos (crudos, sin sal)
  { slug: 'almendra', names: ['almendras'], kcal: 579, protein: 21.2, fat: 49.9, carbs: 21.6, unit: 30 },
  { slug: 'nuez', names: ['nueces'], kcal: 654, protein: 15.2, fat: 65.2, carbs: 13.7, unit: 30 },
  { slug: 'avellana', names: ['avellanas'], kcal: 628, protein: 15, fat: 60.8, carbs: 16.7, unit: 30 },
  { slug: 'anacardo', names: ['anacardos'], kcal: 553, protein: 18.2, fat: 43.9, carbs: 30.2, unit: 30 },
  { slug: 'pistacho', names: ['pistachos'], kcal: 560, protein: 20.2, fat: 45.3, carbs: 27.2, unit: 30 },
  { slug: 'cacahuete', names: ['cacahuetes'], kcal: 567, protein: 25.8, fat: 49.2, carbs: 16.1, unit: 30 },
  // ── huevos, carne y pescado frescos (crudos)
  { slug: 'huevo', names: ['huevo', 'huevo L', 'huevo M'], kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7, unit: 60 },
  { slug: 'huevo-cocido', names: ['huevo cocido', 'huevo duro'], kcal: 155, protein: 12.6, fat: 10.6, carbs: 1.1, unit: 50, family: 'huevo' },
  { slug: 'huevo-frito', names: ['huevo frito'], kcal: 196, protein: 13.6, fat: 14.8, carbs: 0.8, unit: 46, family: 'huevo' },
  // ── aceite (por 100 ml)
  { slug: 'aceite-oliva', names: ['aceite de oliva', 'aceite oliva virgen extra', 'aceite de oliva virgen extra'], kcal: 822, protein: 0, fat: 91.4, carbs: 0, unit: null, basis: 'ml' },
];

/**
 * Alimentos que pesan distinto crudos que cocinados. Por defecto se cuentan COCINADOS (se pesa el tupper ya hecho);
 * si dices «crudo» o «seco» se usa el valor en crudo. `yield` = gramos cocinados por cada gramo crudo (el arroz se hincha,
 * el pollo encoge) y sirve para descontar del stock, que se compró en crudo.
 */
interface M4 {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}
interface Dual {
  family: string;
  names: string[];
  raw: M4;
  cooked: M4;
  yield: number;
  /** Cada nombre (salvo el primero, que es general) es una clase distinta: «macarrones» no es «espaguetis». */
  distinct?: boolean;
}

const DUALS: Dual[] = [
  { family: 'pollo-pechuga', names: ['pechuga de pollo', 'pechuga', 'pollo pechuga', 'pollo'], raw: { kcal: 120, protein: 22.5, fat: 2.6, carbs: 0 }, cooked: { kcal: 165, protein: 31, fat: 3.6, carbs: 0 }, yield: 0.75 },
  { family: 'pavo-pechuga', names: ['pechuga de pavo', 'pavo'], raw: { kcal: 109, protein: 23.7, fat: 1.2, carbs: 0 }, cooked: { kcal: 147, protein: 30, fat: 2.1, carbs: 0 }, yield: 0.75 },
  { family: 'salmon', names: ['salmón'], raw: { kcal: 208, protein: 20, fat: 13.4, carbs: 0 }, cooked: { kcal: 206, protein: 22, fat: 12.4, carbs: 0 }, yield: 0.8 },
  { family: 'merluza', names: ['merluza'], raw: { kcal: 82, protein: 17.8, fat: 0.9, carbs: 0 }, cooked: { kcal: 105, protein: 22, fat: 1.3, carbs: 0 }, yield: 0.85 },
  { family: 'arroz', names: ['arroz', 'arroz blanco', 'arroz largo', 'arroz basmati', 'arroz redondo'], raw: { kcal: 360, protein: 7, fat: 0.6, carbs: 79 }, cooked: { kcal: 130, protein: 2.7, fat: 0.3, carbs: 28.2 }, yield: 2.5 },
  { family: 'pasta', distinct: true, names: ['pasta', 'macarrones', 'espaguetis', 'tallarines', 'fideos', 'fusilli', 'penne', 'espirales', 'tirabuzones'], raw: { kcal: 360, protein: 12.5, fat: 1.5, carbs: 72 }, cooked: { kcal: 158, protein: 5.8, fat: 0.9, carbs: 30.9 }, yield: 2.2 },
  { family: 'lenteja', names: ['lentejas'], raw: { kcal: 352, protein: 24.6, fat: 1.1, carbs: 63 }, cooked: { kcal: 116, protein: 9, fat: 0.4, carbs: 20.1 }, yield: 2.4 },
  { family: 'garbanzo', names: ['garbanzos'], raw: { kcal: 378, protein: 20.5, fat: 6, carbs: 63 }, cooked: { kcal: 164, protein: 8.9, fat: 2.6, carbs: 27.4 }, yield: 2.3 },
  { family: 'alubia', names: ['alubias', 'alubias blancas', 'judías blancas'], raw: { kcal: 333, protein: 23, fat: 0.9, carbs: 60 }, cooked: { kcal: 139, protein: 9.7, fat: 0.5, carbs: 25.1 }, yield: 2.3 },
  { family: 'quinoa', names: ['quinoa'], raw: { kcal: 368, protein: 14.1, fat: 6.1, carbs: 64.2 }, cooked: { kcal: 120, protein: 4.4, fat: 1.9, carbs: 21.3 }, yield: 3 },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Palabras que dicen cómo está el alimento: no cambian de qué alimento se habla. Ya sin tildes. */
export const RAW_WORDS: ReadonlySet<string> = new Set(['crudo', 'cruda', 'crudos', 'crudas', 'seco', 'seca', 'secos', 'secas']);
export const COOKED_WORDS: ReadonlySet<string> = new Set([
  'cocido', 'cocida', 'cocidos', 'cocidas', 'cocinado', 'cocinada', 'cocinados', 'cocinadas', 'hervido', 'hervida', 'hervidos', 'hervidas',
  'plancha', 'asado', 'asada', 'asados', 'asadas', 'horno', 'hecho', 'hecha', 'hechos', 'hechas',
]);
export const FRESH_WORDS: ReadonlySet<string> = new Set(['fresco', 'fresca', 'frescos', 'frescas']);

export type FoodState = 'single' | 'cocinado' | 'crudo';

export interface GenericFood {
  slug: string;
  /** Familia: lo que se descuenta del mismo stock ("huevo cocido" y "huevo" gastan de la línea de huevos). */
  family: string;
  state: FoodState;
  /** Todas las formas de decirlo (la primera es el nombre que se muestra). */
  names: string[];
  /** Cada nombre (salvo el primero) es una clase distinta de alimento. */
  distinct: boolean;
  /** Gramos de stock (crudo, como se compró) que gasta cada gramo que se come. */
  toStock: number;
  product: Product;
}

function productOf(id: string, name: string, m: M4, unit: number | null, basis: 'g' | 'ml'): Product {
  return {
    id,
    barcode: null,
    name,
    brand: null,
    basis,
    packageSize: null,
    macros100g: { ...m, saturatedFat: null, sugars: null, fiber: null, salt: null },
    servingSize: unit,
    source: 'generic',
    complete: true,
    learnedAt: '',
  };
}

const singles: GenericFood[] = ROWS.map((r) => ({
  slug: r.slug,
  family: r.family ?? r.slug,
  state: 'single' as const,
  names: r.names,
  distinct: false,
  toStock: 1,
  product: productOf(`generic:${r.slug}`, cap(r.names[0]!), { kcal: r.kcal, protein: r.protein, fat: r.fat, carbs: r.carbs }, r.unit, r.basis ?? 'g'),
}));

const duals: GenericFood[] = DUALS.flatMap((d) => [
  {
    slug: d.family,
    family: d.family,
    state: 'cocinado' as const,
    names: d.names,
    distinct: d.distinct ?? false,
    toStock: Math.round((1 / d.yield) * 1000) / 1000,
    product: productOf(`generic:${d.family}`, `${cap(d.names[0]!)} (peso cocinado)`, d.cooked, null, 'g'),
  },
  {
    slug: `${d.family}-crudo`,
    family: d.family,
    state: 'crudo' as const,
    names: d.names,
    distinct: d.distinct ?? false,
    toStock: 1,
    product: productOf(`generic:${d.family}-crudo`, `${cap(d.names[0]!)} (peso en crudo)`, d.raw, null, 'g'),
  },
]);

export const GENERIC_FOODS: readonly GenericFood[] = [...singles, ...duals];

/** Por familia: gramos cocinados por gramo crudo, y las kcal/100 g del crudo (para reconocer un envase de producto crudo). */
export const COOKABLE: ReadonlyMap<string, { yield: number; rawKcal: number }> = new Map(
  DUALS.map((d) => [d.family, { yield: d.yield, rawKcal: d.raw.kcal }]),
);

const byId = new Map(GENERIC_FOODS.map((g) => [g.product.id, g]));
export const genericById = (id: string): GenericFood | undefined => byId.get(id);

export const isGenericProduct = (p: Pick<Product, 'source'> | null | undefined): boolean => p?.source === 'generic';
