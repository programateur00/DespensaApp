import { Basis, emptyMacros, Macros100g, missingCoreFields } from './types';
import { Confidence, ParsedLabel, parseNutritionText } from './nutritionLabelParser';

export interface LabelReadResult extends ParsedLabel {
  source: 'label_ocr' | 'label_llm' | 'manual';
}

/** Ficha vacía para teclear los valores a mano cuando ni el OCR ni el modelo han podido leer la tabla. */
export function manualLabelResult(): LabelReadResult {
  const macros = emptyMacros();
  return {
    macros,
    basis: 'g',
    servingSize: null,
    missing: missingCoreFields(macros),
    confidence: 'low',
    warnings: [],
    source: 'manual',
  };
}

/** Adaptador de OCR en el móvil (p. ej. ML Kit): imagen → texto en bruto. */
export type RecognizeText = (imageUri: string) => Promise<string | string[]>;

/** Llamada a un modelo con visión (vive en el backend): imagen + prompt → texto de respuesta. */
export type ModelCall = (args: { imageBase64: string; mediaType: string; prompt: string }) => Promise<string>;

export interface LabelInput {
  /** Ruta/URI de la foto, para el OCR del dispositivo. */
  imageUri?: string;
  /** Foto en base64, para el modelo con visión. */
  imageBase64?: string;
  mediaType?: string;
}

export interface LabelReaderDeps {
  recognizeText?: RecognizeText;
  callModel?: ModelCall;
}

export class LabelReadError extends Error {}

export const LABEL_PROMPT = `Eres un extractor de tablas de información nutricional de envases de alimentos.
Mira la foto y devuelve SOLO un objeto JSON, sin texto alrededor, con esta forma exacta:
{
  "basis": "g" | "ml",
  "servingSize": number | null,
  "kcal": number | null,
  "protein": number | null,
  "fat": number | null,
  "saturatedFat": number | null,
  "carbs": number | null,
  "sugars": number | null,
  "fiber": number | null,
  "salt": number | null
}
Reglas:
- Usa SIEMPRE la columna "por 100 g" (o "por 100 ml"), nunca la de "por ración".
- Las kcal van en kcal (no en kJ). Si solo aparece kJ, divide entre 4,184 y redondea.
- El resto de valores van en gramos. Si algo viene en mg, conviértelo a gramos.
- "<0,5" se escribe 0. Si un valor no aparece o no se lee con seguridad, pon null. No inventes ni estimes nada.`;

function numOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

/** Extrae y valida el JSON que devuelve el modelo. Lanza LabelReadError si no hay JSON utilizable. */
export function parseModelJson(raw: string): ParsedLabel {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new LabelReadError('La respuesta del modelo no contiene JSON.');

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new LabelReadError('El JSON del modelo no es válido.');
  }

  const macros: Macros100g = {
    ...emptyMacros(),
    kcal: numOrNull(obj.kcal),
    protein: numOrNull(obj.protein),
    fat: numOrNull(obj.fat),
    saturatedFat: numOrNull(obj.saturatedFat),
    carbs: numOrNull(obj.carbs),
    sugars: numOrNull(obj.sugars),
    fiber: numOrNull(obj.fiber),
    salt: numOrNull(obj.salt),
  };
  const basis: Basis = obj.basis === 'ml' ? 'ml' : 'g';
  const missing: string[] = missingCoreFields(macros);
  const warnings: string[] = [];

  // Mismas comprobaciones de coherencia que el parser de texto: se avisa, no se descarta.
  const { protein, fat, carbs, kcal, fiber } = macros;
  if (protein !== null && fat !== null && carbs !== null) {
    if (protein + fat + carbs > 105) warnings.push('Proteína + grasa + hidratos suman más de 100 g por 100 g.');
    if (kcal !== null) {
      const expected = 4 * protein + 4 * carbs + 9 * fat + 2 * (fiber ?? 0);
      if (expected > 0 && Math.abs(kcal - expected) / expected > 0.3 && Math.abs(kcal - expected) > 25)
        warnings.push(`Las kcal (${kcal}) no cuadran con los macros (≈${Math.round(expected)}).`);
    }
  }
  const confidence: Confidence =
    missing.length > 0 || warnings.length >= 2 ? 'low' : warnings.length === 1 ? 'medium' : 'high';

  return { macros, basis, servingSize: numOrNull(obj.servingSize), missing, confidence, warnings };
}

const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

function better(a: LabelReadResult, b: LabelReadResult): LabelReadResult {
  if (a.missing.length !== b.missing.length) return a.missing.length < b.missing.length ? a : b;
  return RANK[a.confidence] >= RANK[b.confidence] ? a : b;
}

/**
 * Lee la tabla nutricional de una foto del envase.
 * 1) OCR del dispositivo + parser (gratis, sin red). 2) Si falta algo o la lectura no cuadra,
 * respaldo con modelo de visión (backend). Devuelve siempre el mejor intento: la UI debe
 * mostrarlo para confirmar antes de guardar (nunca se aplica a ciegas).
 */
export async function readNutritionLabel(input: LabelInput, deps: LabelReaderDeps): Promise<LabelReadResult> {
  let ocrResult: LabelReadResult | null = null;
  let ocrError: unknown = null;

  if (deps.recognizeText && input.imageUri) {
    try {
      const out = await deps.recognizeText(input.imageUri);
      // Varias lecturas del mismo OCR (por filas / en bruto): se queda con la mejor interpretada.
      for (const text of Array.isArray(out) ? out : [out]) {
        const r: LabelReadResult = { ...parseNutritionText(text), source: 'label_ocr' };
        ocrResult = ocrResult ? better(r, ocrResult) : r;
      }
    } catch (e) {
      ocrError = e;
    }
  }

  if (ocrResult && ocrResult.confidence === 'high') return ocrResult;

  if (deps.callModel && input.imageBase64) {
    try {
      const raw = await deps.callModel({
        imageBase64: input.imageBase64,
        mediaType: input.mediaType ?? 'image/jpeg',
        prompt: LABEL_PROMPT,
      });
      const llm: LabelReadResult = { ...parseModelJson(raw), source: 'label_llm' };
      return ocrResult ? better(llm, ocrResult) : llm;
    } catch (e) {
      if (ocrResult) return ocrResult; // mejor una lectura parcial que nada
      throw e instanceof LabelReadError ? e : new LabelReadError(`Fallo al leer con el modelo: ${String(e)}`);
    }
  }

  if (ocrResult) return ocrResult;
  throw new LabelReadError(
    ocrError
      ? `El OCR del dispositivo falló: ${String(ocrError)}`
      : 'No hay lector disponible: falta la imagen o los lectores (OCR / modelo).',
  );
}
