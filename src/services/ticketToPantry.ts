import type { PantryDraft } from '../core/pantry';
import { Ticket, TicketItem } from '../types/pantry';

/**
 * Convierte las líneas ya parseadas de un ticket en items de despensa.
 *
 * En la app real esto ocurre en el backend (ver arquitectura-tecnica.md,
 * sección 9): el backend recibe el ticket, llama al LLM para
 * estructurarlo en JSON, casa cada línea con OpenFoodFacts por
 * código de barras si ya se conoce (learned_products) y devuelve
 * pantry_items listos. Aquí se simula esa última conversión en
 * cliente para tener la pantalla de despensa funcionando en la
 * Fase 1 antes de que el backend exista.
 */
export function ticketToPantryItems(ticket: Ticket): PantryDraft[] {
  const ticketId = ticketIdOf(ticket);
  return ticket.items.map((item, index) => toPantryItem(item, ticket, ticketId, index));
}

/** Identificador estable de un ticket: sirve para añadirlo, quitarlo o descartarlo sin duplicar. */
export function ticketIdOf(ticket: Ticket): string {
  return `ticket-${ticket.fecha}-${slug(ticket.tienda)}-${Math.round(ticket.total * 100)}`;
}

function toPantryItem(item: TicketItem, ticket: Ticket, ticketId: string, index: number): PantryDraft {
  const esAPeso = item.cantidadKg !== undefined;

  return {
    id: `${ticketId}-${index}-${slug(item.nombre)}`,
    name: item.nombre,
    // Sin código de barras todavía (`product` vacío): hace falta escanearlo una vez
    // (modo escaneo continuo, ver sección 3 punto 3 del doc técnico)
    // para enlazar con OpenFoodFacts y tener macros exactos.
    quantity: esAPeso ? item.cantidadKg! : (item.cantidad ?? 1),
    unit: esAPeso ? 'kg' : 'unidad',
    purchasedAt: ticket.fecha,
    ticketId,
    // fechaCaducidadEstimada: lo rellena el motor de caducidad (Fase 2)
    // categoria: se infiere al enlazar con OpenFoodFacts
  };
}

function slug(nombre: string): string {
  return nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
