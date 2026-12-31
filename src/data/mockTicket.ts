import { Ticket } from '../types/pantry';

/**
 * Ticket de ejemplo inventado (tienda, fecha y precios ficticios), usado por las
 * pruebas. Mantiene los casos que suelen romper un parser simple: peso variable
 * en kg, multiplicador de unidades y nombres abreviados en catalán.
 */
export const MOCK_TICKET: Ticket = {
  tienda: 'Supermercado de ejemplo',
  fecha: '2026-01-15',
  total: 61.36,
  items: [
    { nombre: 'PACK LLET SEMI', cantidad: 1, precio: 6 },
    { nombre: 'OUS 12L', cantidad: 4, precioUnitario: 3, precio: 12 },
    { nombre: 'MACARRÓ Nº6', cantidad: 1, precio: 1 },
    { nombre: 'TOMÀQUET FREGIT', cantidad: 1, precio: 1 },
    { nombre: 'OLI DE GIRA-SOL', cantidad: 2, precioUnitario: 2, precio: 4 },
    { nombre: 'CROISSANTS AMB CACAU', cantidad: 2, precioUnitario: 2, precio: 4 },
    { nombre: 'NABIU 500 g', cantidad: 1, precio: 5 },
    { nombre: 'PIT SENCER', cantidadKg: 0.893, precioKg: 6, precio: 5.36 },
    { nombre: 'XOCOLATA NEGRA', cantidad: 1, precio: 1 },
    { nombre: 'BATUT DE XOCOLATA', cantidad: 1, precio: 2 },
    { nombre: 'MANTEGA AMB SAL', cantidad: 1, precio: 2 },
    { nombre: 'PA BLANC S/CROSTA', cantidad: 3, precioUnitario: 1, precio: 3 },
    { nombre: 'BURGER MEAT PORC', cantidad: 2, precioUnitario: 4, precio: 8 },
    { nombre: 'FORMATGE BURGOS 0%', cantidad: 1, precio: 1 },
    { nombre: 'FORMATGE BURGOS', cantidad: 1, precio: 2 },
    { nombre: 'FORMATG.GOUDA TENDRE', cantidad: 2, precioUnitario: 2, precio: 4 },
  ],
};
