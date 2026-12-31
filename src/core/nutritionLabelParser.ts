import { Basis, emptyMacros, Macros100g, missingCoreFields } from './types';

export type Confidence = 'high' | 'medium' | 'low';

export interface ParsedLabel {
  macros: Macros100g;
  basis: Basis;
  servingSize: number | null;
  /** Campos clave (kcal, proteína, grasa, hidratos) que no se han podido leer. */
  missing: string[];
  confidence: Confidence;
  warnings: string[];
}

type NutrientKey = keyof Macros100g;

const KJ_PER_KCAL = 4.184;

// El orden importa: "saturadas" y "azúcares" llevan la palabra de su nutriente padre,
// así que se comprueban antes que grasas / hidratos.
const LABELS: { key: NutrientKey; re: RegExp }[] = [
  { key: 'saturatedFat', re: /(saturad|saturat|saturates)/ },
  { key: 'sugars', re: /(azucar|sucres|sugars)/ },
  { key: 'kcal', re: /(valor energetic|energia|energy|calorias|calories)/ },
  { key: 'fat', re: /(grasas?|greixos?|lipidos|\bfat\b)/ },
  { key: 'carbs', re: /(hidratos?\s*de\s*carbon|hidrats?\s*de\s*carboni|carbohidratos|glucidos|carbohydrates?)/ },
  { key: 'fiber', re: /(fibra|fibre|fiber)/ },
  { key: 'protein', re: /(proteina|protein)/ },
  { key: 'salt', re: /(\bsal\b|\bsalt\b)/ },
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[|¦]/g, ' ')
    .replace(/\t/g, ' ');
}

interface Token {
  value: number;
  unit: string | null;
}

/** Números con unidad opcional. Ignora porcentajes (%VRN) y trata "<0,5" como 0. */
function numberTokens(s: string): Token[] {
  const tokens: Token[] = [];
  const re = /(<|menos de\s*)?\s*(\d+(?:\.\d+)?)\s*(kj|kcal|mg|g|ml)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const after = s.slice(re.lastIndex).trimStart();
    if (after.startsWith('%')) continue;
    tokens.push({ value: m[1] ? 0 : Number(m[2]), unit: m[3] ?? null });
  }
  return tokens;
}

function detectKey(segment: string): { key: NutrientKey; end: number } | null {
  for (const { key, re } of LABELS) {
    const m = segment.match(re);
    if (m && m.index !== undefined) return { key, end: m.index + m[0].length };
  }
  return null;
}

/** Qué columna usar si la tabla trae "por 100 g" y "por ración": 0 = primera, 1 = segunda. */
function per100Column(text: string): number {
  const idx100 = text.search(/por\s*100\s*(g|ml)|per\s*100\s*(g|ml)|100\s*(g|ml)/);
  const idxServing = text.search(/por\s*(racion|porcion)|per\s*(serving|portion)/);
  if (idx100 >= 0 && idxServing >= 0 && idxServing < idx100) return 1;
  return 0;
}

function energyFrom(rest: string, col: number): { kcal: number | null; kj: number | null } {
  const kcals = [...rest.matchAll(/(\d+(?:\.\d+)?)\s*kcal/g)].map((x) => Number(x[1]));
  const kjs = [...rest.matchAll(/(\d+(?:\.\d+)?)\s*kj/g)].map((x) => Number(x[1]));
  const pick = (a: number[]) => (a.length > col ? a[col]! : a[0] ?? null);
  return { kcal: pick(kcals), kj: pick(kjs) };
}

function valueFrom(tokens: Token[], col: number): number | null {
  const usable = tokens.filter((t) => t.unit === null || t.unit === 'g' || t.unit === 'mg' || t.unit === 'ml');
  if (usable.length === 0) return null;
  const t = usable.length > col ? usable[col]! : usable[0]!;
  // Todos los nutrientes se guardan en gramos; si la etiqueta los da en mg se convierte.
  return t.unit === 'mg' ? t.value / 1000 : t.value;
}

export function parseNutritionText(rawText: string): ParsedLabel {
  const text = normalize(rawText);
  const col = per100Column(text);
  const macros = emptyMacros();
  const warnings: string[] = [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const orphanLabels: NutrientKey[] = []; // etiquetas sin números en su línea (OCR por columnas)
  const orphanNumbers: Token[][] = []; // líneas con solo números

  const assign = (key: NutrientKey, rest: string) => {
    if (macros[key] !== null) return;
    if (key === 'kcal') {
      const { kcal, kj } = energyFrom(rest, col);
      if (kcal !== null) macros.kcal = kcal;
      else if (kj !== null) macros.kcal = Math.round(kj / KJ_PER_KCAL);
      return;
    }
    const v = valueFrom(numberTokens(rest), col);
    if (v !== null) macros[key] = v;
  };

  for (const line of lines) {
    // "Hidratos 30 g de los cuales azúcares 5 g" → dos segmentos independientes.
    const segments = line.split(/\b(?:de los cuales|de las cuales|of which)\b/);
    let hadLabel = false;
    for (const seg of segments) {
      const found = detectKey(seg);
      if (!found) continue;
      hadLabel = true;
      const rest = seg.slice(found.end);
      const hasNumbers =
        found.key === 'kcal' ? /\d\s*(kcal|kj)/.test(rest) : numberTokens(rest).length > 0;
      if (hasNumbers) assign(found.key, rest);
      else orphanLabels.push(found.key);
    }
    if (!hadLabel) {
      const tokens = numberTokens(line);
      const onlyNumbers = line.replace(/[\d.\s<%gmlkjcal/()-]/g, '') === '';
      if (tokens.length > 0 && onlyNumbers) orphanNumbers.push(tokens);
    }
  }

  // Modo columnas: ML Kit a veces devuelve primero todas las etiquetas y luego todos los valores.
  const pending = orphanLabels.filter((k) => macros[k] === null);
  if (pending.length > 0 && orphanNumbers.length >= orphanLabels.length) {
    orphanLabels.forEach((key, i) => {
      const toks = orphanNumbers[i];
      if (!toks || macros[key] !== null) return;
      if (key === 'kcal') {
        const joined = toks.map((t) => `${t.value}${t.unit ?? ''}`).join(' ');
        assign(key, joined);
      } else {
        assign(key, toks.map((t) => `${t.value}${t.unit ?? ''}`).join(' '));
      }
    });
  }

  const basis: Basis = /100\s*ml/.test(text) && !/100\s*g\b/.test(text) ? 'ml' : 'g';

  const servingMatch = text.match(/(?:racion|porcion|serving|portion)[^0-9\n]{0,25}(\d+(?:\.\d+)?)\s*(g|ml)/);
  const servingSize = servingMatch ? Number(servingMatch[1]) : null;

  const missing: string[] = missingCoreFields(macros);

  // Comprobaciones de coherencia: nunca descartan datos, solo bajan la confianza.
  const { kcal, protein, fat, carbs, saturatedFat, sugars, fiber } = macros;
  if (protein !== null && fat !== null && carbs !== null) {
    if (protein + fat + carbs > 105) warnings.push('Proteína + grasa + hidratos suman más de 100 g por 100 g.');
    if (kcal !== null) {
      const expected = 4 * protein + 4 * carbs + 9 * fat + 2 * (fiber ?? 0);
      if (expected > 0 && Math.abs(kcal - expected) / expected > 0.3 && Math.abs(kcal - expected) > 25) {
        warnings.push(`Las kcal (${kcal}) no cuadran con los macros (≈${Math.round(expected)}).`);
      }
    }
  }
  if (saturatedFat !== null && fat !== null && saturatedFat > fat + 0.1)
    warnings.push('Las grasas saturadas superan las grasas totales.');
  if (sugars !== null && carbs !== null && sugars > carbs + 0.1)
    warnings.push('Los azúcares superan los hidratos totales.');

  let confidence: Confidence = 'high';
  if (missing.length > 0 || warnings.length >= 2) confidence = 'low';
  else if (warnings.length === 1) confidence = 'medium';

  return { macros, basis, servingSize, missing, confidence, warnings };
}
