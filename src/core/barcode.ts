/** Dígito de control GS1 para un código sin su último dígito. */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  // Se pondera de derecha a izquierda: 3, 1, 3, 1...
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Normaliza lo que devuelve el escáner a EAN-13 (o EAN-8 tal cual).
 * Acepta EAN-8, UPC-A (12), EAN-13 y GTIN-14 con cero inicial.
 * Devuelve null si no es un código válido (longitud o dígito de control incorrectos).
 */
export function normalizeBarcode(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(digits.length)) return null;

  const body = digits.slice(0, -1);
  const check = Number(digits[digits.length - 1]);
  if (gs1CheckDigit(body) !== check) return null;

  if (digits.length === 12) return '0' + digits;
  if (digits.length === 14) return digits.startsWith('0') ? digits.slice(1) : null;
  return digits;
}
