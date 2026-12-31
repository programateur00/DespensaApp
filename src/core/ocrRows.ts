export interface OcrLine {
  text: string;
  frame?: { top: number; left: number; width: number; height: number };
}

/**
 * ML Kit devuelve el texto por bloques (a menudo columna a columna): primero todas las etiquetas
 * y luego todos los valores. Aquí se reconstruyen las FILAS de la tabla usando la posición de
 * cada línea: las que están a la misma altura se unen, de izquierda a derecha.
 */
export function linesToRows(lines: OcrLine[]): string {
  const withFrame = lines.filter((l) => l.frame && l.text.trim());
  if (withFrame.length === 0) return lines.map((l) => l.text).join('\n');

  const items = withFrame
    .map((l) => ({ text: l.text.trim(), left: l.frame!.left, cy: l.frame!.top + l.frame!.height / 2, h: l.frame!.height }))
    .sort((a, b) => a.cy - b.cy);

  const rows: { cy: number; h: number; parts: { left: number; text: string }[] }[] = [];
  for (const it of items) {
    const row = rows.find((r) => Math.abs(r.cy - it.cy) <= Math.max(r.h, it.h) * 0.5);
    if (row) {
      row.parts.push({ left: it.left, text: it.text });
      row.cy = (row.cy * (row.parts.length - 1) + it.cy) / row.parts.length;
    } else {
      rows.push({ cy: it.cy, h: it.h, parts: [{ left: it.left, text: it.text }] });
    }
  }
  return rows
    .sort((a, b) => a.cy - b.cy)
    .map((r) => r.parts.sort((a, b) => a.left - b.left).map((p) => p.text).join(' '))
    .join('\n');
}
