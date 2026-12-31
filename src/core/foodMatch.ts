import { Amount, normalizeText, ParsedFood, STOPWORDS } from './foodText';
import { COOKED_WORDS, COOKABLE, FRESH_WORDS, GENERIC_FOODS, GenericFood, genericById, isGenericProduct, RAW_WORDS } from './genericFoods';
import { canonicalToken, joinPhrases } from './lexicon';
import { addMicros, scaleMicros } from './micros';
import type { Micros } from './micros';
import { macrosForAmount } from './nutrition';
import type { PantryItem } from './pantry';
import type { Product } from './types';

/**
 * Casa lo que el usuario dijo ("yogur griego") con lo que tiene: primero la despensa, luego lo ya escaneado.
 * Todo es puro (sin pantallas ni almacenamiento) para poder probarlo a fondo.
 */

export interface MatchContext {
  pantry: readonly PantryItem[];
  products: readonly Product[];
}

/** Algo que se puede comer: una línea de la despensa y/o un producto con macros. */
export interface Cand {
  key: string;
  name: string;
  brand: string | null;
  product: Product | null; // con macros
  pantryItem: PantryItem | null; // con stock
  /** Otras formas de llamarlo (alimentos frescos de la tabla: "banana" = plátano). */
  altNames?: string[];
  /** Palabras que no cambian de qué alimento se habla ("cocido", "crudo", "fresca"). */
  accepts?: ReadonlySet<string>;
  /** El valor en crudo solo se usa si se dice «crudo»: sin decirlo, pierde frente al cocinado. */
  penalizeRaw?: boolean;
}

export interface Overrides {
  /** El usuario eligió este candidato a mano. */
  choiceKey?: string;
  /** Gramos de una unidad (o de un envase), dados por el usuario. */
  unitWeight?: number;
  /** El usuario pesó el alimento en crudo/seco: no se aplica el factor de cocción (arroz, pasta, legumbres, pollo…). */
  raw?: boolean;
}

export interface MealTotals {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  /** Extras: solo están si el producto los trae. */
  saturatedFat?: number;
  sugars?: number;
  fiber?: number;
  salt?: number;
  micros?: Micros;
}

export interface Deduction {
  itemId: string;
  name: string;
  delta: number; // en la unidad de la línea
  short: boolean; // había menos stock del que se ha comido
}

export type Resolution =
  | {
      status: 'ready';
      cand: Cand;
      product: Product;
      grams: number;
      macros: MealTotals;
      deduction: Deduction | null;
      /** Por qué no se descuenta nada, si es el caso. */
      noDeductionReason?: 'not_in_pantry' | 'no_package_size';
      /**
       * Solo si el producto cambia al cocinarse (arroz, pasta, legumbres, pollo…) y no dijiste «crudo»/«seco».
       * `applied`: los gramos se han tomado como peso COCINADO y convertido a `dryGrams` de producto seco/crudo.
       */
      cook?: { yield: number; dryGrams: number; applied: boolean };
    }
  | { status: 'ambiguous'; options: Cand[] }
  /** Cantidad en unidades pero no sabemos cuánto pesa una. */
  | { status: 'needs_unit_weight'; product: Product; packaging: boolean }
  /** Lo tienes en la despensa (p. ej. de un ticket) pero aún no sabemos sus macros. */
  | { status: 'needs_scan'; pantryItem: PantryItem }
  | { status: 'unknown'; suggestions: Cand[] };

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function tokensOf(text: string): string[] {
  return normalizeText(joinPhrases(normalizeText(text)))
    .split(' ')
    .filter((t) => t && !STOPWORDS.has(t))
    .map(canonicalToken);
}

/** "yogur" ≈ "yogures", "huevo" ≈ "huevos"; pero "sal" ≠ "salmón" y "pan" ≠ "panceta". */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  // género: "rallado" ≈ "rallada", "blanco" ≈ "blanca"
  if (a.length >= 5 && a.length === b.length && /[ao]$/.test(a) && /[ao]$/.test(b) && a.slice(0, -1) === b.slice(0, -1)) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  // en palabras cortas solo vale el plural: una o dos letras de más ya son otro alimento ("col"/"cola", "pan"/"panga")
  if (s.length <= 4) return s.length >= 3 && (l === `${s}s` || l === `${s}es`);
  return isNearPrefix(s, l);
}

const isNearPrefix = (s: string, l: string) => s.length >= 3 && l.length - s.length <= 2 && l.startsWith(s);

/** Para el buscador manual: además vale la palabra a medio escribir ("yog" encuentra "yogur"); ahí eliges tú. */
const typingMatch = (typed: string, word: string) => wordsMatch(typed, word) || isNearPrefix(typed, word);

/** Palabras de una línea de ticket que no cambian de qué alimento se trata ("PIMIENTO ROJO BANDEJA", "MANZANA 1 kg"). */
const LINE_FILLER = new Set([
  'bandeja', 'granel', 'kg', 'g', 'gr', 'ud', 'uds', 'eco', 'bio', 'ecologico', 'ecologica', 'nacional', 'espana', 'extra', 'calibre', 'pieza',
  'piezas', 'unidad', 'unidades', 'malla', 'bolsa', 'fresco', 'fresca', 'fresc', 'entero', 'entera', 'natural',
  // variedades y calidades que no cambian el alimento
  'golden', 'gala', 'fuji', 'granny', 'smith', 'royal', 'canarias', 'rama', 'conference', 'blanquilla', 'navel', 'valencia', 'hass', 'iceberg',
  'romana', 'baby', 'tricolor', 'mini', 'premium', 'calidad', 'categoria', 'lidl',
]);

export const isFiller = (t: string) => LINE_FILLER.has(t) || /^n\d+$/.test(t) || /^\d+([.,]\d+)?(g|gr|kg|ml|l|cl|ud|uds|x)?$/.test(t);

/** Las palabras que dicen qué es una línea de ticket o un producto, sin pesos, números ni calidades. */
export const lineTokens = (name: string): string[] => tokensOf(name).filter((t) => !isFiller(t));

interface GenericIndex extends GenericFood {
  variants: string[][];
}
let genericIndex: GenericIndex[] | null = null;
function genericsIndexed(): GenericIndex[] {
  genericIndex ??= GENERIC_FOODS.map((g) => ({ ...g, variants: g.names.map(tokensOf).filter((v) => v.length > 0) }));
  return genericIndex;
}

/** El alimento fresco de la tabla al que corresponde una línea del ticket sin macros ("PIMENTÓ VERMELL" → pimiento rojo). */
function genericMatchForLine(name: string): { g: GenericFood; names: string[] } | null {
  const line = tokensOf(name).filter((t) => !isFiller(t));
  if (line.length === 0) return null;
  let best: { g: GenericIndex; extra: number; vi: number } | null = null;
  let tie = false;
  for (const g of genericsIndexed()) {
    if (g.state === 'crudo') continue; // una línea del ticket se enlaza con el cocinado; «crudo» solo si lo dices
    for (const [vi, v] of g.variants.entries()) {
      // todas las palabras de la línea están en el nombre del alimento…
      if (!line.every((t) => v.some((w) => wordsMatch(t, w)))) continue;
      // …y el nombre del alimento no pide palabras que la línea no tiene ("tomate cherry" no es "tomate")
      const extra = v.filter((w) => !line.some((t) => wordsMatch(t, w))).length;
      if (!best || extra < best.extra) {
        best = { g, extra, vi };
        tie = false;
      } else if (extra === best.extra && best.g !== g) tie = true;
    }
  }
  if (!best || tie || best.extra !== 0) return null;
  const g = best.g;
  // «macarrones» y «espaguetis» son líneas distintas: la línea solo responde a su clase y al nombre general
  const names = g.distinct ? [g.names[0]!, g.names[best.vi] ?? g.names[0]!] : g.names;
  return { g, names };
}

const genericFoodForLine = (name: string): GenericFood | null => genericMatchForLine(name)?.g ?? null;
export const genericForLine = (name: string): Product | null => genericFoodForLine(name)?.product ?? null;

/** Palabras de un producto derivado de la fruta/verdura/carne ("zumo de manzana" no es una manzana). */
const DERIVED = new Set([
  'zumo', 'mermelada', 'compota', 'yogur', 'tarta', 'helado', 'batido', 'aceite', 'vinagre', 'salsa', 'pure', 'jarabe', 'nectar', 'refresco', 'sirope',
  'triturado', 'concentrado', 'polvo', 'deshidratado', 'frito', 'fritos', 'chips', 'crema', 'bebida', 'mermelada', 'pizza', 'pastel', 'bizcocho',
  'galleta', 'barrita', 'cereales', 'smoothie', 'gazpacho', 'sopa', 'caldo', 'ensalada', 'conserva', 'lata', 'envasado',
]);

/** Palabras que delatan un producto ya elaborado: su tabla no es la del alimento crudo. */
const PROCESSED = new Set([
  'cocido', 'cocida', 'cocinado', 'cocinada', 'precocinado', 'precocinada', 'microondas', 'sopa', 'ensalada', 'salsa', 'pizza', 'relleno', 'caldo',
  'harina', 'galleta', 'tortita', 'crema', 'bebida', 'leche', 'pan', 'snack', 'cereales', 'barrita', 'listo', 'vaso', 'tarrina', 'bowl', 'frito',
  'loncha', 'lonchas', 'fiambre', 'embutido', 'empanado', 'empanada', 'nugget', 'nuggets', 'burger', 'hamburguesa', 'salchicha', 'ahumado',
  'curado', 'asado', 'plancha', 'albondiga', 'albondigas', 'croqueta', 'croquetas', 'conserva', 'lata',
]);

/**
 * Producto envasado CRUDO de una familia que cambia al cocinarse (arroz, pasta y legumbres secos; pollo, pavo, salmón o
 * merluza frescos): su tabla es la del crudo. Si lo pesas ya cocinado hay que convertir. Devuelve el factor de cocción
 * (gramos cocinados por gramo crudo) o null si no es uno de esos productos.
 */
export function cookFactorOf(product: Product): number | null {
  if (isGenericProduct(product) || product.basis !== 'g' || product.macros100g.kcal === null) return null;
  const name = tokensOf(product.name);
  if (name.some((t) => PROCESSED.has(t))) return null;
  for (const g of genericsIndexed()) {
    if (g.state !== 'cocinado') continue;
    if (!g.variants.some((v) => v.every((w) => name.some((t) => wordsMatch(t, w))))) continue;
    const c = COOKABLE.get(g.family);
    // las kcal tienen que ser las de un crudo (un arroz ya hecho en bolsa, 130 kcal, no se convierte)
    if (c && product.macros100g.kcal >= c.rawKcal * 0.75 && product.macros100g.kcal <= c.rawKcal * 1.25) return c.yield;
  }
  return null;
}

export function buildCandidates(ctx: MatchContext): Cand[] {
  const out: Cand[] = [];
  const linked = new Set<string>();
  for (const item of ctx.pantry) {
    // Una línea de ticket sin macros que es fruta, verdura, etc. usa los valores medios de la tabla.
    const match = item.product ? null : genericMatchForLine(item.name);
    const generic = match?.g ?? null;
    const product = item.product ?? generic?.product ?? null;
    if (product && !isGenericProduct(product)) linked.add(product.id);
    out.push({
      key: `p:${item.id}`,
      name: item.name,
      brand: item.product?.brand ?? null,
      product,
      pantryItem: item,
      altNames: match?.names, // "pechuga de pollo" encuentra la línea "PIT SENCER"
      accepts: generic ? acceptsFor(generic) : item.product && cookFactorOf(item.product) ? ALL_STATE_WORDS : undefined,
    });
  }
  for (const p of ctx.products) {
    if (linked.has(p.id)) continue; // ya aparece como línea de la despensa
    out.push({ key: `s:${p.id}`, name: p.name, brand: p.brand, product: p, pantryItem: null, accepts: cookFactorOf(p) ? ALL_STATE_WORDS : undefined });
  }
  for (const g of GENERIC_FOODS) {
    out.push({
      key: `g:${g.slug}`,
      name: g.names[0]!,
      brand: null,
      product: g.product,
      pantryItem: null,
      altNames: g.names.slice(1),
      accepts: acceptsFor(g),
      penalizeRaw: g.state === 'crudo',
    });
  }
  return out;
}

/**
 * Clave del candidato que corresponde a este producto (la línea de la despensa si la hay, si no el producto aprendido).
 * Sirve para dar por elegido lo que acaba de escanearse para una línea concreta.
 */
export function candKeyForProduct(product: Product, ctx: MatchContext): string | null {
  const cands = buildCandidates(ctx);
  const inPantry = cands.find((c) => c.pantryItem && c.product?.id === product.id);
  if (inPantry) return inPantry.key;
  return cands.find((c) => !c.pantryItem && c.product?.id === product.id)?.key ?? null;
}

interface Scored {
  cand: Cand;
  matched: number;
  total: number;
  extra: number;
}

const ALL_STATE_WORDS: ReadonlySet<string> = new Set([...RAW_WORDS, ...COOKED_WORDS, ...FRESH_WORDS]);
const RAW_OR_FRESH: ReadonlySet<string> = new Set([...RAW_WORDS, ...FRESH_WORDS]);
const COOKED_OR_FRESH: ReadonlySet<string> = new Set([...COOKED_WORDS, ...FRESH_WORDS]);

const acceptsFor = (g: GenericFood): ReadonlySet<string> =>
  g.state === 'crudo' ? RAW_OR_FRESH : g.state === 'cocinado' ? COOKED_OR_FRESH : FRESH_WORDS;

function score(queryTokens: string[], cand: Cand, match: (query: string, word: string) => boolean = wordsMatch): Scored {
  let best: Scored | null = null;
  const saidRaw = queryTokens.some((t) => RAW_OR_FRESH.has(t));
  for (const name of [cand.name, ...(cand.altNames ?? [])]) {
    const candTokens = tokensOf(`${name} ${cand.brand ?? ''}`);
    let matched = 0;
    for (const q of queryTokens) if (cand.accepts?.has(q) || candTokens.some((c) => match(q, c))) matched++;
    const stateWords = cand.accepts ? queryTokens.filter((t) => cand.accepts!.has(t) && !candTokens.some((c) => wordsMatch(t, c))).length : 0;
    const extra = candTokens.filter((t) => !isFiller(t)).length - (queryTokens.length - stateWords) + (cand.penalizeRaw && !saidRaw ? 0.5 : 0);
    const s: Scored = { cand, matched, total: queryTokens.length, extra };
    if (!best || s.matched > best.matched || (s.matched === best.matched && s.extra < best.extra)) best = s;
  }
  return best!;
}

const byFit = (a: Scored, b: Scored) =>
  Number(!!b.cand.pantryItem && !!b.cand.product) - Number(!!a.cand.pantryItem && !!a.cand.product) ||
  a.extra - b.extra;

/** Candidatos que coinciden con lo escrito (para el buscador manual): todos si no se escribe nada. */
export function searchCandidates(text: string, ctx: MatchContext): Cand[] {
  const all = buildCandidates(ctx);
  const q = tokensOf(text);
  // sin texto: lo tuyo (despensa y escaneado); los valores medios de la tabla solo salen al escribir
  if (q.length === 0) return all.filter((c) => c.pantryItem || !isGenericProduct(c.product));
  return all
    .map((c) => score(q, c, typingMatch))
    .filter((s) => s.matched === s.total)
    .sort(byFit)
    .map((s) => s.cand);
}

function perUnitGrams(amount: Extract<Amount, { type: 'count' }>, product: Product, unitWeight?: number): number | null {
  if (unitWeight && unitWeight > 0) return unitWeight;
  if (amount.packaging) return product.packageSize;
  return product.servingSize;
}

function deductionFor(
  item: PantryItem,
  product: Product,
  grams: number,
  amount: Amount,
): { delta: number } | { reason: 'no_package_size' } {
  // un alimento fresco contado por unidades pesa lo que dice la tabla ("una manzana" = 170 g)
  const pack = product.packageSize ?? item.product?.packageSize ?? (isGenericProduct(product) ? product.servingSize : null);
  switch (item.unit) {
    case 'kg':
      return { delta: round3(grams / 1000) };
    case 'l':
      return { delta: round3(grams / 1000) };
    case 'g':
    case 'ml':
      return { delta: round3(grams) };
    case 'unidad':
      if (pack && pack > 0) return { delta: round3(grams / pack) };
      if (amount.type === 'count') return { delta: round3(amount.count) };
      return { reason: 'no_package_size' };
  }
}

export function resolveFood(parsed: ParsedFood, ctx: MatchContext, overrides: Overrides = {}): Resolution {
  const cands = buildCandidates(ctx);
  const q = tokensOf(parsed.query);
  const scored = q.length ? cands.map((c) => score(q, c)) : [];
  const strong = scored.filter((s) => s.matched === s.total).sort(byFit);

  let chosen: Cand | null = null;
  // Ingrediente de una receta: viene con su producto ya elegido (el de la despensa, si está en ella).
  const pinned = parsed.productId
    ? (cands.find((c) => c.pantryItem && c.product?.id === parsed.productId) ?? cands.find((c) => c.product?.id === parsed.productId) ?? null)
    : null;
  if (overrides.choiceKey) {
    chosen = cands.find((c) => c.key === overrides.choiceKey) ?? null;
  } else if (pinned) {
    chosen = pinned;
  } else {
    let withMacros = strong.filter((s) => s.cand.product);
    // Lo que tienes o has escaneado manda sobre los valores medios; pero si dices justo "manzana", es la fruta
    // y no un "zumo de manzana" que escaneaste un día.
    const standalone = (c: Cand) => !c.pantryItem && isGenericProduct(c.product);
    const exactGeneric = withMacros.filter((s) => standalone(s.cand) && s.extra === 0);
    const others = withMacros.filter((s) => !standalone(s.cand));
    if (exactGeneric.length === 1) {
      const derived = (c: Cand) => tokensOf(c.name).some((t) => DERIVED.has(t));
      const keep = others.filter((s) => s.cand.pantryItem || !derived(s.cand));
      withMacros = keep.length ? keep : exactGeneric;
    } else if (others.length) {
      withMacros = others;
    }
    if (withMacros.length === 1) chosen = withMacros[0]!.cand;
    else if (withMacros.length > 1) {
      // Si solo uno está realmente en la despensa, es el que quiere decir.
      const inPantry = withMacros.filter((s) => s.cand.pantryItem);
      if (inPantry.length === 1) chosen = inPantry[0]!.cand;
      else if (withMacros.every((s) => standalone(s.cand))) {
        // varios alimentos frescos que encajan ("pimiento"): el que se llama exactamente así; si no, se elige
        const minExtra = Math.min(...withMacros.map((s) => s.extra));
        const best = withMacros.filter((s) => s.extra === minExtra);
        if (best.length === 1) chosen = best[0]!.cand;
        else return { status: 'ambiguous', options: withMacros.slice(0, 6).map((s) => s.cand) };
      } else return { status: 'ambiguous', options: withMacros.slice(0, 6).map((s) => s.cand) };
    } else if (strong.length === 1) {
      return { status: 'needs_scan', pantryItem: strong[0]!.cand.pantryItem! }; // lo tienes pero sin macros
    } else if (strong.length > 1) {
      // Varias líneas del ticket sin macros que podrían ser (p. ej. "queso"): se elige cuál antes de escanear.
      return { status: 'ambiguous', options: strong.slice(0, 6).map((x) => x.cand) };
    }
    // Un alimento fresco "suelto" y, a la vez, una línea de ticket sin macros que también encaja ("tomate" y
    // "TOMATE FRITO"): no se adivina cuál es.
    if (chosen && standalone(chosen) && !overrides.choiceKey) {
      const unlinked = strong.filter((s) => s.cand.pantryItem && !s.cand.product);
      if (unlinked.length) return { status: 'ambiguous', options: [chosen, ...unlinked.map((s) => s.cand)].slice(0, 6) };
    }
  }

  if (!chosen) {
    const weak = scored
      .filter((s) => s.matched > 0)
      .sort((a, b) => b.matched / b.total - a.matched / a.total || byFit(a, b))
      .slice(0, 5)
      .map((s) => s.cand);
    return { status: 'unknown', suggestions: weak };
  }
  if (!chosen.product) return { status: 'needs_scan', pantryItem: chosen.pantryItem! };

  const product = chosen.product;
  let grams: number;
  const a = parsed.amount;
  if (a.type === 'metric') {
    grams = a.value;
  } else {
    const per = perUnitGrams(a, product, overrides.unitWeight);
    if (per === null || per <= 0) return { status: 'needs_unit_weight', product, packaging: a.packaging };
    grams = a.count * per;
  }
  grams = round1(grams);

  // Arroz, pasta, legumbres, pollo, pescado…: la tabla del envase es del producto CRUDO o SECO. Si lo pesas ya cocinado,
  // se convierte con el factor de cocción (100 g de arroz hecho ≈ 40 g de seco; 150 g de pollo hecho ≈ 200 g crudo).
  // Con «crudo»/«seco» no se convierte.
  const generic = isGenericProduct(product) ? genericById(product.id) : undefined;
  const saidRaw = parsed.rawWeight === true || q.some((t) => RAW_WORDS.has(t));
  const cookable = !generic && a.type === 'metric' && !saidRaw ? cookFactorOf(product) : null;
  const cook = cookable && !overrides.raw ? cookable : null;
  const dryGrams = cook ? round1(grams / cook) : grams;
  const cookInfo = cookable ? { yield: cookable, dryGrams: round1(grams / cookable), applied: cook !== null } : undefined;

  const m = macrosForAmount(product.macros100g, dryGrams);
  const macros: MealTotals = {
    kcal: m.kcal ?? 0,
    protein: m.protein ?? 0,
    fat: m.fat ?? 0,
    carbs: m.carbs ?? 0,
  };
  if (m.saturatedFat !== null) macros.saturatedFat = m.saturatedFat;
  if (m.sugars !== null) macros.sugars = m.sugars;
  if (m.fiber !== null) macros.fiber = m.fiber;
  if (m.salt !== null) macros.salt = m.salt;
  const micros = scaleMicros(product.micros100g, dryGrams);
  if (micros) macros.micros = micros;
  // Lo que sale del stock, tal como se compró (en crudo): un pollo cocinado pesa menos que crudo, el arroz más.
  const stockGrams = generic ? round1(grams * generic.toStock) : dryGrams;

  // Stock del que descontar: la línea del propio candidato; si no, una línea de ticket que case con lo dicho.
  let stock: PantryItem | null = chosen.pantryItem;
  if (!stock && generic) {
    // un alimento fresco suelto ("pechuga cruda", "huevo cocido") gasta de la línea del ticket de su misma familia
    const sameFamily = ctx.pantry.filter((i) => !i.product && genericFoodForLine(i.name)?.family === generic.family);
    stock = sameFamily.find((i) => i.quantity > 0) ?? sameFamily[0] ?? null;
  } else if (!stock) {
    const ticketLine = strong.find((s) => s.cand.pantryItem && !s.cand.product);
    stock = ticketLine?.cand.pantryItem ?? null;
  }
  if (!stock) return { status: 'ready', cand: chosen, product, grams, macros, deduction: null, noDeductionReason: 'not_in_pantry', cook: cookInfo };

  const d = deductionFor(stock, product, stockGrams, a);
  if ('reason' in d) {
    return { status: 'ready', cand: chosen, product, grams, macros, deduction: null, noDeductionReason: d.reason, cook: cookInfo };
  }
  const short = d.delta > stock.quantity + 0.0005;
  return {
    status: 'ready',
    cand: chosen,
    product,
    grams,
    macros,
    deduction: { itemId: stock.id, name: stock.name, delta: short ? stock.quantity : d.delta, short },
    cook: cookInfo,
  };
}

export function sumTotals(list: readonly MealTotals[]): MealTotals {
  const t: MealTotals = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const extra: { saturatedFat?: number; sugars?: number; fiber?: number; salt?: number } = {};
  let micros: Micros | undefined;
  for (const m of list) {
    t.kcal += m.kcal;
    t.protein += m.protein;
    t.fat += m.fat;
    t.carbs += m.carbs;
    for (const k of ['saturatedFat', 'sugars', 'fiber', 'salt'] as const) {
      if (typeof m[k] === 'number') extra[k] = (extra[k] ?? 0) + (m[k] as number);
    }
    micros = addMicros(micros, m.micros);
  }
  const out: MealTotals = { kcal: Math.round(t.kcal), protein: round1(t.protein), fat: round1(t.fat), carbs: round1(t.carbs) };
  for (const k of ['saturatedFat', 'sugars', 'fiber', 'salt'] as const) if (extra[k] !== undefined) out[k] = round1(extra[k]!);
  if (micros) out.micros = micros;
  return out;
}

/** El usuario dijo cuánto pesa una unidad (o un envase): se guarda en el producto para no volver a preguntar. */
export function withUnitWeight(product: Product, grams: number, packaging: boolean): Product {
  return packaging ? { ...product, packageSize: grams } : { ...product, servingSize: grams };
}
