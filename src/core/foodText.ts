/**
 * Convierte lo que el usuario dice o escribe ("100 g de yogur griego y una manzana") en comidas sueltas
 * con su cantidad. No sabe nada de productos: eso lo resuelve foodMatch.
 */

export type Amount =
  /** Peso o volumen. `any` = medida de cocina (cucharada, vaso…): se toma en la base del producto. */
  | { type: 'metric'; value: number; basis: 'g' | 'ml' | 'any' }
  /** "2 huevos", "una lata de atún", "3 rebanadas de pan". `packaging` = envase entero (lata, paquete…). */
  | { type: 'count'; count: number; packaging: boolean; word: string | null };

export interface ParsedFood {
  raw: string;
  query: string;
  amount: Amount;
  /** Línea que viene de una receta: el peso es el de la receta (crudo/seco), no se convierte como si fuera cocinado. */
  rawWeight?: boolean;
  /** Producto fijado de antemano (el ingrediente guardado en la receta). El usuario puede cambiarlo con «Cambiar producto». */
  productId?: string;
  /** Nombre de la receta de la que sale esta línea. */
  fromRecipe?: string;
}

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .replace(/\./g, (_m, off: number, str: string) =>
      /\d/.test(str[off - 1] ?? '') && /\d/.test(str[off + 1] ?? '') ? '.' : ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_WORDS: Record<string, number> = {
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
  cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500,
  seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
};
const NUM_ALT = Object.keys(NUMBER_WORDS).join('|');
const NUM_RUN = new RegExp(`\\b(?:${NUM_ALT})(?:\\s+(?:y\\s+)?(?:${NUM_ALT}))*\\b`, 'g');

/** "ciento cincuenta" → 150, "treinta y cinco" → 35, "dos y tres" → 2 y 3. Deja "un/una/medio" para el parser. */
export function replaceNumberWords(text: string): string {
  return text.replace(NUM_RUN, (run) => {
    const tokens = run.split(/\s+/);
    const groups: (number | 'y')[] = [];
    let last = 0; // último valor sumado en el grupo actual (0 = grupo vacío)
    let sawY = false;
    for (const tok of tokens) {
      if (tok === 'y') {
        sawY = true;
        continue;
      }
      const v = NUMBER_WORDS[tok]!;
      const tensThenUnit = last >= 30 && last < 100 && v < 10;
      const canExtend = last > 0 && v < last && (sawY ? tensThenUnit : last >= 100 || tensThenUnit);
      if (canExtend) groups[groups.length - 1] = (groups[groups.length - 1] as number) + v;
      else {
        if (sawY) groups.push('y'); // "dos y tres": la "y" separa dos números, no forma uno
        groups.push(v);
      }
      last = v;
      sawY = false;
    }
    return groups.join(' ');
  });
}

const SEGMENT_SPLIT = /[,;+\n]|\s+(?:y|e|mas|luego|despues|tambien)\s+|\s+con\s+(?=\d)/;

const LEAD =
  /^(?:(?:hoy|ayer|ahora|esta manana|esta tarde|esta noche|anoche|(?:a\s+)?media\s+(?:manana|tarde)|por\s+la\s+(?:manana|tarde|noche)|en\s+(?:el|la)\s+(?:desayuno|almuerzo|comida|cena|merienda)|como\s+(?:postre|aperitivo|snack)|de\s+postre)\s+)?(?:(?:me\s+)?(?:he|hemos)\s+(?:comido|desayunado|almorzado|cenado|tomado|merendado|bebido|picado)|(?:me\s+)?(?:comi|desayune|almorce|cene|tome|merende|bebi|pique)|para\s+(?:desayunar|comer|almorzar|cenar|merendar)|de\s+(?:desayuno|comida|almuerzo|cena|merienda)|desayuno|almuerzo|comida|cena|merienda|tambien|ademas|luego|despues)(?:\s+|$)/;

export const STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'con', 'en', 'al', 'a', 'y', 'mi', 'mis',
  'poco', 'algo', 'unas', 'cantidad', 'of', 'amb', 'sense', 'pack', 'pequeno', 'pequena', 'grande', 'mediano', 'mediana', 'maduro', 'madura',
]);

const METRIC = /(\d+(?:\.\d+)?)\s*(kilogramos?|kilos?|kg|gramos?|grs?|gr|g|mililitros?|ml|centilitros?|cl|litros?|lt|l)\b/;
const METRIC_FACTOR: Record<string, [number, 'g' | 'ml']> = {
  kilogramo: [1000, 'g'], kilogramos: [1000, 'g'], kilo: [1000, 'g'], kilos: [1000, 'g'], kg: [1000, 'g'],
  gramo: [1, 'g'], gramos: [1, 'g'], gr: [1, 'g'], grs: [1, 'g'], g: [1, 'g'],
  mililitro: [1, 'ml'], mililitros: [1, 'ml'], ml: [1, 'ml'],
  centilitro: [10, 'ml'], centilitros: [10, 'ml'], cl: [10, 'ml'],
  litro: [1000, 'ml'], litros: [1000, 'ml'], lt: [1000, 'ml'], l: [1000, 'ml'],
};

const KITCHEN = /\b(\d+(?:\.\d+)?|un|una|medio|media)\s+(cucharadas?|cucharaditas?|vasos?|tazas?)\b/;
const KITCHEN_SIZE: Record<string, number> = { cucharada: 15, cucharadita: 5, vaso: 200, taza: 250 };

const PACKAGING = new Set([
  'lata', 'paquete', 'bote', 'tarro', 'botella', 'brick', 'bolsa', 'tarrina', 'caja', 'tableta', 'barra', 'sobre', 'envase',
]);
const PORTIONS = new Set([
  'rebanada', 'loncha', 'rodaja', 'trozo', 'porcion', 'racion', 'pieza', 'filete', 'cacho', 'punado', 'plato', 'bol', 'cuenco', 'diente',
]);

function singular(w: string): string {
  if (w.endsWith('es') && PACKAGING.has(w.slice(0, -2))) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

function countWord(t: string): number | null {
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === 'un' || t === 'una' || t === 'uno') return 1;
  if (t === 'medio' || t === 'media') return 0.5;
  return null;
}

function cleanQuery(q: string): string {
  const words = q.split(' ').filter(Boolean);
  while (words.length && STOPWORDS.has(words[0]!)) words.shift();
  while (words.length && STOPWORDS.has(words[words.length - 1]!)) words.pop();
  return words.join(' ');
}

/** Franja del día o comida que abre la frase sin verbo: "por la tarde 30 g de almendras". */
const TIME_LEAD =
  /^(?:hoy|ayer|ahora|esta manana|esta tarde|esta noche|anoche|(?:a\s+)?media\s+(?:manana|tarde)|por\s+la\s+(?:manana|tarde|noche)|en\s+(?:el|la)\s+(?:desayuno|almuerzo|comida|cena|merienda)|como\s+(?:postre|aperitivo|snack)|de\s+postre)\s+/;

function parseSegment(rawSeg: string): ParsedFood | null {
  let seg = normalizeText(rawSeg);
  for (let i = 0; i < 3; i++) {
    const next = seg.replace(TIME_LEAD, '').replace(LEAD, '');
    if (next === seg) break;
    seg = next;
  }
  if (!seg) return null;
  const raw = rawSeg.trim();

  // 1) Peso o volumen: "100 g", "1.5 l", "200ml".
  const m = seg.match(METRIC);
  if (m) {
    const [factor, basis] = METRIC_FACTOR[m[2]!]!;
    const query = cleanQuery(seg.replace(m[0], ' ').replace(/\s+/g, ' ').trim());
    if (!query) return null;
    // "1.250 g" en español es mil doscientos cincuenta gramos, no 1,25: punto + 3 cifras con g/ml = millares.
    const numStr = factor === 1 && /^[1-9]\d{0,2}\.\d{3}$/.test(m[1]!) ? m[1]!.replace('.', '') : m[1]!;
    return { raw, query, amount: { type: 'metric', value: Math.round(Number(numStr) * factor * 10) / 10, basis } };
  }
  const bare = seg.match(/\b(medio|un)?\s*(kilo|litro)\b/);
  if (bare) {
    const k = bare[1] === 'medio' ? 0.5 : 1;
    const query = cleanQuery(seg.replace(bare[0], ' ').replace(/\s+/g, ' ').trim());
    if (!query) return null;
    return { raw, query, amount: { type: 'metric', value: k * 1000, basis: bare[2] === 'kilo' ? 'g' : 'ml' } };
  }

  // 2) Medidas de cocina: "una cucharada de aceite", "2 vasos de leche".
  const k = seg.match(KITCHEN);
  if (k) {
    const n = countWord(k[1]!) ?? 1;
    const size = KITCHEN_SIZE[singular(k[2]!)]!;
    const query = cleanQuery(seg.replace(k[0], ' ').replace(/\s+/g, ' ').trim());
    if (!query) return null;
    return { raw, query, amount: { type: 'metric', value: n * size, basis: 'any' } };
  }

  // 3) Unidades: "2 huevos", "una lata de atún", "3 rebanadas de pan". Sin número = 1.
  const words = seg.split(' ');
  let count = 1;
  const n0 = countWord(words[0]!);
  if (n0 !== null) {
    count = n0;
    words.shift();
    if (words[0] === 'par' && words[1] === 'de') {
      count = 2;
      words.splice(0, 2);
    } else if (words[0] === 'cuarto' && words[1] === 'de') {
      count = 0.25;
      words.splice(0, 2);
    }
  }
  let packaging = false;
  let word: string | null = null;
  const first = words[0] ? singular(words[0]) : '';
  if (PACKAGING.has(first) || PORTIONS.has(first)) {
    packaging = PACKAGING.has(first);
    word = first;
    words.shift();
  }
  const query = cleanQuery(words.join(' '));
  if (!query) return null;
  return { raw, query, amount: { type: 'count', count, packaging, word } };
}

const UNIT_WORD =
  '(?:kilogramos?|kilos?|kg|gramos?|grs?|gr|g|mililitros?|ml|centilitros?|cl|litros?|lt|l|cucharadas?|cucharaditas?|vasos?|tazas?)';
const AMOUNT_AT = new RegExp(`(?:\\d+(?:\\.\\d+)?\\s*|(?:un|una|medio|media)\\s+)${UNIT_WORD}\\b`, 'g');
const toNum = (w: string) => (w === 'un' || w === 'una' ? 1 : Number(w));
const tidy = (n: number) => String(Math.round(n * 1000) / 1000);

const SYMBOL_FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };

/** "1/2", "½", "1 1/2" → número decimal; "0.25 de kilo" → "0.25 kilo" (si no, se leía como un kilo entero). */
function expandNumericFractions(text: string): string {
  return text
    .replace(/(?:(\d+)\s*)?([½¼¾])/g, (_m, whole: string | undefined, f: string) => ` ${tidy(Number(whole ?? 0) + SYMBOL_FRACTIONS[f]!)} `)
    .replace(/(?<![\d./])(?:(\d+)\s+)?([1-9])\/([2-9])(?![\d/])/g, (m, whole: string | undefined, n: string, d: string) =>
      Number(n) < Number(d) ? `${tidy(Number(whole ?? 0) + Number(n) / Number(d))}` : m,
    )
    .replace(/(\d+\.\d+)\s+de\s+(?=(?:kilo|litro)s?\b)/g, '$1 ');
}

/** "tres cuartos de litro" → "750 ml", "kilo y medio" → "1500 g", "dos y media tazas" → "2.5 tazas". Antes de separar por "y". */
function expandFractions(text: string): string {
  return text
    // "un yogur y medio" → "1.5 yogur". Solo si ahí acaba la frase: "un yogur y medio aguacate" son dos cosas.
    .replace(/\b(\d+|un|una)\s+(?!(?:kilo|litro|taza|vaso|cucharada|cucharadita|docena|cuarto)s?\b)([a-z]+)\s+y\s+(?:medio|media)(?=\s*(?:$|[,;+\n]|\.(?!\d)|\s+y\s))/g, (_m, n: string, food: string) =>
      `${tidy(toNum(n) + 0.5)} ${food}`,
    )
    .replace(/\bmedia\s+docena(?:\s+de)?\s+/g, '6 ')
    .replace(/(\d+(?:\.\d+)?|un|una)\s+docenas?(?:\s+de)?\s+/g, (_m, n: string) => `${tidy(toNum(n) * 12)} `)
    .replace(/(\d+(?:\.\d+)?|un|una)\s+cuartos?\s+de\s+(kilo|litro)s?\b/g, (_m, n: string, u: string) =>
      `${tidy(toNum(n) * 250)} ${u === 'kilo' ? 'g' : 'ml'}`,
    )
    .replace(/(?:(\d+(?:\.\d+)?|un|una)\s+)?(kilo|litro)s?\s+y\s+medio\b/g, (_m, n: string | undefined, u: string) =>
      `${tidy((n ? toNum(n) + 0.5 : 1.5) * 1000)} ${u === 'kilo' ? 'g' : 'ml'}`,
    )
    .replace(/(\d+(?:\.\d+)?|un|una)\s+(taza|vaso|cucharada|cucharadita)s?\s+y\s+(?:medio|media)\b/g, (_m, n: string, u: string) =>
      `${tidy(toNum(n) + 0.5)} ${u}s`,
    )
    .replace(/(\d+(?:\.\d+)?)\s+y\s+(?:medio|media)\s+(tazas?|vasos?|cucharadas?|cucharaditas?|litros?|kilos?)\b/g, (_m, n: string, u: string) =>
      `${tidy(Number(n) + 0.5)} ${u}`,
    );
}

/** "200 g de macarrones con 100 g de tomate": cada cantidad medida es un alimento distinto. */
function splitAtAmounts(seg: string): string[] {
  const starts = [...seg.matchAll(AMOUNT_AT)].map((m) => m.index ?? 0);
  if (starts.length < 2) return [seg];
  const parts: string[] = [];
  let from = 0;
  for (const st of starts.slice(1)) {
    parts.push(seg.slice(from, st));
    from = st;
  }
  parts.push(seg.slice(from));
  return parts;
}

export function parseMealText(text: string): ParsedFood[] {
  const base = replaceNumberWords(
    expandNumericFractions(
      text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/(\d),(\d)/g, '$1.$2'),
    ),
  );
  const out: ParsedFood[] = [];
  for (const seg of expandFractions(base).split(SEGMENT_SPLIT)) {
    if (!seg || !seg.trim()) continue;
    for (const part of splitAtAmounts(seg)) {
      const parsed = parseSegment(part);
      if (!parsed) continue;
      const a = parsed.amount;
      if ((a.type === 'metric' ? a.value : a.count) <= 0) continue; // "0 g de aceite" no es haber comido nada
      out.push(parsed);
    }
  }
  return out;
}

/**
 * Cantidad escrita a mano al corregir una línea: "150 g", "2", "media", "200 ml", "2 lonchas".
 * Devuelve null si no hay ninguna cantidad reconocible.
 */
export function parseAmountInput(input: string): Amount | null {
  const text = input.trim();
  if (!text) return null;
  const parsed = parseMealText(`${text} zzz`)[0];
  if (!parsed || parsed.query !== 'zzz') return null;
  const a = parsed.amount;
  if (a.type === 'count' && !/\d|[½¼¾]|\b(un|una|uno|medio|media|cuarto|par)\b/i.test(text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
    return null; // "hola" no es una cantidad: sin número se asumiría 1 sin querer
  }
  return a;
}
