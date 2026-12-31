import TextRecognition from '@react-native-ml-kit/text-recognition';
import type { RecognizeText } from './core/labelReader';
import { linesToRows } from './core/ocrRows';

/**
 * Foto del envase → texto con ML Kit en el propio móvil (gratis y sin red).
 * Devuelve dos lecturas: la tabla reconstruida por filas (etiqueta y valor juntos) y el texto
 * en bruto de ML Kit; el lector se queda con la que mejor se interprete.
 */
export const recognizeText: RecognizeText = async (imageUri) => {
  const result = await TextRecognition.recognize(imageUri);
  const lines = result.blocks.flatMap((b) => b.lines);
  const rows = linesToRows(lines);
  return rows && rows !== result.text ? [rows, result.text] : [result.text];
};
