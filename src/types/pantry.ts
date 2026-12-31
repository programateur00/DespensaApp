/**
 * Modelo de datos de la despensa.
 * Ver claude/arquitectura-tecnica.md, sección 7 (Modelo de datos).
 */

export type NivelConfianza = 'alta' | 'media' | 'baja';

export interface TicketItem {
  nombre: string;
  cantidad?: number;
  precioUnitario?: number;
  cantidadKg?: number;
  precioKg?: number;
  precio: number;
  promo?: number;
  descuento?: number;
}

export interface Ticket {
  tienda: string;
  fecha: string; // ISO yyyy-mm-dd
  total: number;
  items: TicketItem[];
}

// La línea de la despensa (PantryItem) vive ahora en src/core/pantry.ts: une lo que llega de un ticket
// con lo que se escanea (producto, macros). Aquí queda solo el modelo del ticket.
