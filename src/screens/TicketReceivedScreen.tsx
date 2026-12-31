import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { DismissedSet } from '../core/dismissed';
import type { Pantry } from '../core/pantry';
import { ticketIdOf, ticketToPantryItems } from '../services/ticketToPantry';
import type { Ticket } from '../types/pantry';
import { Badge, Button, EmptyState, Leader, Receipt, ScreenHeader, UndoBar } from '../ui/kit';
import { colors, space, type, themed } from '../ui/theme';

interface Props {
  ticket: Ticket;
  pantry: Pantry;
  dismissed: DismissedSet;
  /** Memoria de los tickets ya añadidos: sin ella, al gastar todas sus líneas volvería a salir «Pendiente». */
  addedTickets?: DismissedSet;
  /** Lleva a la pestaña Escanear (para completar con macros las líneas del ticket). */
  onScan?: () => void;
}

/**
 * Fase 1: aquí llegaría el ticket real recibido por share intent desde Lidl Plus
 * (react-native-share-menu / react-native-receive-sharing-intent, ver arquitectura-tecnica.md
 * secciones 3 y 6), ya parseado por el backend.
 *
 * De momento se muestra el ticket de ejemplo (uno de los dos reales de la Fase 0) para poder construir
 * y probar el resto del flujo. Se puede añadir a la despensa, quitar de ella (sin duplicar nada al
 * volver a añadirlo) o descartar para que no vuelva a salir.
 */
const NO_IDS: readonly string[] = [];
const getNoIds = () => NO_IDS;
const noSubscribe = () => () => {};

export function TicketReceivedScreen({ ticket, pantry, dismissed, addedTickets, onScan }: Props) {
  const id = ticketIdOf(ticket);
  const pantryItems = useSyncExternalStore(pantry.subscribe, pantry.getItems);
  const dismissedIds = useSyncExternalStore(dismissed.subscribe, dismissed.getIds);

  const lines = pantryItems.filter((i) => i.ticketId === id).length;
  const noMacros = pantryItems.filter((i) => i.ticketId === id && !i.product).length;
  const addedIds = useSyncExternalStore(addedTickets?.subscribe ?? noSubscribe, addedTickets?.getIds ?? getNoIds);
  const remembered = addedIds.includes(id);
  const added = lines > 0 || remembered;
  // Si hay líneas suyas en la despensa, está añadido (también los añadidos antes de que existiera esta memoria).
  useEffect(() => {
    if (lines > 0 && !remembered) addedTickets?.add(id);
  }, [lines, remembered, addedTickets, id]);
  const isDismissed = dismissedIds.includes(id);

  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function offerUndo(label: string, restore: () => void) {
    if (timer.current) clearTimeout(timer.current);
    setUndo({ label, restore });
    timer.current = setTimeout(() => setUndo(null), 6000);
  }

  function addToPantry() {
    pantry.addDrafts(ticketToPantryItems(ticket)).catch(() => {});
  }

  function removeFromPantry() {
    const removed = pantry.removeByTicket(id);
    addedTickets?.remove(id); // quitado a propósito: vuelve a estar pendiente (al deshacer, las líneas lo vuelven a marcar)
    if (removed.length > 0) offerUndo(`Quitadas ${removed.length} líneas de la despensa`, () => pantry.restoreMany(removed));
  }

  if (isDismissed) {
    return (
      <View style={styles.root} testID="ticket-dismissed">
        <ScreenHeader title="Ticket" />
        <EmptyState icon="ticket" title="Ticket descartado" text="No volverá a aparecer. Cuando llegue un ticket nuevo lo verás aquí." />
        <View style={styles.padded}>
          <Button testID="btn-ticket-restore" variant="secondary" label="Volver a mostrar el ticket de ejemplo" onPress={() => dismissed.remove(id)} />
        </View>
      </View>
    );
  }

  const money = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;

  return (
    <View style={styles.root} testID="ticket-screen">
      <ScreenHeader title="Ticket" subtitle="Recibido desde Lidl Plus" right={added ? <Badge label={lines > 0 ? 'En la despensa' : 'Ya añadido'} tone="ok" /> : <Badge label="Pendiente" tone="warn" />} />

      <ScrollView contentContainerStyle={styles.content}>
        <Receipt>
          <View style={styles.store}>
            <Text style={styles.storeName} numberOfLines={1}>
              {ticket.tienda}
            </Text>
            <Text style={styles.storeDate}>{ticket.fecha}</Text>
          </View>
          <View style={styles.rule} />
          {ticket.items.map((item, i) => (
            <View key={i} style={styles.line}>
              <Leader
                label={
                  item.cantidadKg !== undefined
                    ? `${item.nombre} (${String(item.cantidadKg).replace('.', ',')} kg)`
                    : item.cantidad && item.cantidad > 1
                      ? `${item.cantidad} × ${item.nombre}`
                      : item.nombre
                }
                value={money(item.precio)}
              />
            </View>
          ))}
          <View style={styles.totalRule} />
          <Leader label={`Total, ${ticket.items.length} líneas`} value={money(ticket.total)} labelStyle={styles.totalText} valueStyle={styles.totalValue} />
        </Receipt>
      </ScrollView>

      <View style={styles.actions}>
        {added && lines === 0 ? (
          <>
            <Text style={styles.added} testID="ticket-added">Ya lo añadiste y no queda nada de él en la despensa</Text>
            <Button testID="btn-ticket-readd" variant="ghost" label="Volver a añadirlo" onPress={addToPantry} />
          </>
        ) : added ? (
          <>
            <Text style={styles.added} testID="ticket-added">{`Añadido a la despensa (${lines} líneas)`}</Text>
            {noMacros > 0 && onScan && (
              <>
                <Text style={styles.scanHint} testID="ticket-scan-hint">
                  {`Escanea ahora los ${noMacros} productos para tener sus macros y que entren en el catálogo.`}
                </Text>
                <Button testID="btn-ticket-scan" label={`Escanear los productos (${noMacros})`} onPress={onScan} />
              </>
            )}
            <Button testID="btn-ticket-remove" variant="danger" label="Quitar este ticket de la despensa" onPress={removeFromPantry} />
          </>
        ) : (
          <>
            <Button testID="btn-ticket-add" label="Añadir a la despensa" onPress={addToPantry} />
            <Button testID="btn-ticket-dismiss" variant="ghost" label="Descartar ticket" onPress={() => dismissed.add(id)} />
          </>
        )}
      </View>

      {undo && (
        <UndoBar
          testID="ticket-undo-bar"
          label={undo.label}
          action="Deshacer"
          actionTestID="btn-ticket-undo"
          onAction={() => {
            undo.restore();
            setUndo(null);
          }}
        />
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  padded: { padding: space.lg },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xl },
  store: { alignItems: 'center', paddingTop: space.sm, paddingBottom: space.md },
  storeName: { ...type.largeTitle, color: colors.text },
  storeDate: { ...type.small, color: colors.muted },
  rule: { borderTopWidth: 2, borderTopColor: colors.rule, borderStyle: 'dashed', marginBottom: space.sm },
  line: { paddingVertical: 4 },
  totalRule: { borderTopWidth: 2, borderTopColor: colors.rule, borderStyle: 'dashed', marginTop: space.md, marginBottom: space.md },
  totalText: { ...type.title, color: colors.text },
  totalValue: { ...type.largeTitle, color: colors.text },
  actions: { padding: space.lg, gap: space.sm, backgroundColor: colors.panel, borderTopWidth: 2, borderTopColor: colors.rule },
  scanHint: { ...type.small, color: colors.text, textAlign: 'center' },
  added: { ...type.section, color: colors.ok, textAlign: 'center', marginBottom: 2 },
}));
