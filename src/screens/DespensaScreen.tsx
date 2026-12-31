import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { normalizeText } from '../core/foodText';
import { AISLES, AISLE_ORDER, AisleId, aisleOf } from '../core/aisle';
import type { Pantry, PantryItem } from '../core/pantry';
import type { ProductStore } from '../core/store';
import type { Product } from '../core/types';
import { Icon } from '../ui/icons';
import { AisleHeader, Avatar, Badge, Chip, EmptyState, ScreenHeader, UndoBar } from '../ui/kit';
import { ProductSheet } from '../ui/ProductSheet';
import { WeightSheet } from '../ui/WeightSheet';
import type { RulerUnit } from '../core/ruler';
import { colors, radius, space, type, themed } from '../ui/theme';

/** La regla trabaja en gramos, mililitros o unidades: los kg y los litros de la despensa se pasan a g y ml. */
const rulerUnitOf = (i: PantryItem): RulerUnit => (i.unit === 'unidad' ? 'ud' : i.unit === 'kg' || i.unit === 'g' ? 'g' : 'ml');
const rulerFactor = (i: PantryItem) => (i.unit === 'kg' || i.unit === 'l' ? 1000 : 1);
const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');

/** Guarda un producto corregido en la despensa y en lo aprendido (así se reconoce bien la próxima vez). */
export function saveProductEverywhere(product: Product, pantry: Pantry, store?: ProductStore) {
  pantry.updateProduct(product);
  store?.put(product).catch(() => {});
}

/**
 * Despensa: lo que has añadido desde un ticket o escaneando. Se pulsa un producto para ver y corregir su ficha,
 * se corrige la cantidad deslizando la regla (sin teclear) y se borra (con deshacer).
 */
export function DespensaScreen({ pantry, store, onScan, switcher }: { pantry: Pantry; store?: ProductStore; onScan?: () => void; switcher?: React.ReactNode }) {
  const items = useSyncExternalStore(pantry.subscribe, pantry.getItems);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  /** Cantidad que se está corrigiendo con la regla (en g, ml o unidades). No se guarda hasta pulsar «Guardar». */
  const [qtyEdit, setQtyEdit] = useState<{ id: string; value: number; initial: number } | null>(null);
  // Lo último que se borró, para poder deshacerlo unos segundos.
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

  function removeItem(item: PantryItem) {
    const removed = pantry.remove(item.id);
    if (removed) offerUndo(`Eliminado: ${removed.name}`, () => pantry.restore(removed));
    if (openId === item.id) setOpenId(null);
  }

  function openQty(item: PantryItem) {
    const value = Math.round(item.quantity * rulerFactor(item) * 100) / 100;
    setQtyEdit({ id: item.id, value, initial: value });
  }
  function saveQty() {
    if (!qtyEdit) return;
    const item = items.find((i) => i.id === qtyEdit.id);
    setQtyEdit(null);
    if (!item || qtyEdit.value === qtyEdit.initial) return; // sin cambios: no se redondea ni se borra nada
    if (qtyEdit.value <= 0) removeItem(item); // sin nada que guardar: se quita (con deshacer)
    else pantry.setQuantity(item.id, qtyEdit.value / rulerFactor(item));
  }
  const qtyItem = qtyEdit ? (items.find((i) => i.id === qtyEdit.id) ?? null) : null;
  function clearAll() {
    Alert.alert('Vaciar la despensa', `Se borrarán los ${items.length} productos. ¿Seguro?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Vaciar',
        style: 'destructive',
        onPress: () => {
          const old = pantry.clear();
          offerUndo(`Despensa vaciada (${old.length})`, () => pantry.restoreMany(old));
        },
      },
    ]);
  }

  const withoutMacros = items.filter((i) => !i.product).length;
  const q = normalizeText(query); // sin tildes ni mayúsculas: «platano» encuentra «Plátano»
  const shown = useMemo(() => (q ? items.filter((i) => normalizeText(i.name).includes(q) || normalizeText(i.product?.brand ?? '').includes(q)) : items), [items, q]);
  const open = items.find((i) => i.id === openId) ?? null;
  const sections = useMemo(() => {
    const by = new Map<AisleId, PantryItem[]>();
    for (const it of shown) {
      const id = it.product?.aisle ?? aisleOf(it.name);
      by.set(id, [...(by.get(id) ?? []), it]);
    }
    return AISLE_ORDER.filter((id) => by.has(id)).map((id) => ({
      aisle: id,
      data: by.get(id)!.sort((a, b) => a.name.localeCompare(b.name, 'es')),
    }));
  }, [shown]);

  function saveSheet(product: Product) {
    if (!open) return;
    if (open.product) pantry.updateProduct(product);
    else pantry.setProduct(open.id, product); // línea de ticket que ya tiene ficha
    store?.put(product).catch(() => {});
    setOpenId(null);
  }

  return (
    <View style={s.root} testID="pantry-screen">
      <ScreenHeader
        title="Despensa"
        subtitle={
          items.length === 0
            ? 'Vacía'
            : `${items.length} producto${items.length === 1 ? '' : 's'}${withoutMacros ? `, ${withoutMacros} sin macros` : ''}`
        }
        right={
          <Pressable testID="btn-clear-pantry" onPress={clearAll} disabled={items.length === 0} hitSlop={8}>
            <Text style={[s.clear, items.length === 0 && s.clearOff]}>Vaciar</Text>
          </Pressable>
        }
      />

      {switcher}

      {withoutMacros > 0 && onScan && (
        <View style={s.todo} testID="pantry-todo">
          <Text style={s.todoText}>
            {`${withoutMacros} producto${withoutMacros === 1 ? '' : 's'} sin macros. Escanéa${withoutMacros === 1 ? 'lo' : 'los'} para llevar el seguimiento.`}
          </Text>
          <Chip testID="btn-pantry-scan" tone="primary" label="Escanear" onPress={onScan} />
        </View>
      )}

      {items.length > 6 && (
        <View style={s.search}>
          <Icon name="search" color={colors.muted} size={18} />
          <TextInput
            testID="input-pantry-search"
            style={s.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar en la despensa"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
          />
        </View>
      )}

      {items.length > 0 && <AisleMap sections={sections} total={shown.length} />}

      <SectionList
        sections={sections}
        keyExtractor={(i) => i.id}
        contentContainerStyle={s.list}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <AisleHeader aisle={section.aisle} count={section.data.length} />}
        ListEmptyComponent={
          items.length === 0 ? (
            <EmptyState
              testID="pantry-empty"
              icon="pantry"
              title="Tu despensa está vacía"
              text={'Escanea productos y pulsa "Añadir a la despensa".'}
            />
          ) : (
            <Text style={s.noResults}>{`Nada que coincida con «${query}».`}</Text>
          )
        }
        renderItem={({ item, index, section }) => {
          const p = item.product;
          const meta = AISLES[section.aisle];
          return (
            <Pressable
              testID={`pantry-item-${item.id}`}
              onPress={() => setOpenId(item.id)}
              style={({ pressed }) => [
                s.row,
                index === 0 && s.rowFirst,
                index === section.data.length - 1 && s.rowLast,
                index > 0 && s.rowRule,
                pressed && s.pressed,
              ]}
              accessibilityLabel={`Ficha de ${item.name}`}
            >
              <Avatar name={item.name} size={40} aisle={section.aisle} />
              <View style={s.rowMain}>
                <Text style={s.name} numberOfLines={2}>
                  {item.name}
                </Text>
                {p ? (
                  <Text style={s.sub} numberOfLines={2}>
                    {[p.brand, `${p.macros100g.kcal === null ? '—' : p.macros100g.kcal} kcal/100\u00A0${p.basis}`].filter(Boolean).join(', ')}
                  </Text>
                ) : (
                  <View style={s.pendingRow}>
                    <Badge label="Sin enlazar" tone="warn" />
                  </View>
                )}
              </View>

              <View style={s.qtyCol}>
                <View style={[s.qtyPill, { borderColor: meta.color }]}>
                  <Text style={s.qtyNum} testID={`qty-${item.id}`}>
                    {item.unit === 'unidad' ? fmt(item.quantity) : `${fmt(item.quantity)} ${item.unit}`}
                  </Text>
                </View>
                <Pressable testID={`btn-edit-qty-${item.id}`} onPress={() => openQty(item)} hitSlop={8} accessibilityLabel={`Editar cantidad de ${item.name}`}>
                  <Text style={s.editLink}>Editar</Text>
                </Pressable>
              </View>

              <Pressable testID={`btn-delete-${item.id}`} style={s.del} onPress={() => removeItem(item)} hitSlop={8} accessibilityLabel="Eliminar">
                <Icon name="trash" color={colors.muted} size={19} />
              </Pressable>
            </Pressable>
          );
        }}
      />

      <WeightSheet
        testID="qty-sheet"
        visible={qtyEdit !== null && qtyItem !== null}
        title={qtyItem?.name ?? ''}
        subtitle="¿Cuánto te queda? Con 0 se quita de la despensa."
        unit={qtyItem ? rulerUnitOf(qtyItem) : 'ud'}
        value={qtyEdit?.value ?? 0}
        onChange={(v) => setQtyEdit((e) => (e ? { ...e, value: v } : e))}
        onClose={() => setQtyEdit(null)}
        doneLabel="Guardar"
        onDone={saveQty}
        alt={{ label: 'Cancelar', onPress: () => setQtyEdit(null) }}
      />
      <ProductSheet
        visible={open !== null}
        product={open?.product ?? null}
        fallbackName={open?.name ?? ''}
        stock={open ? { quantity: open.quantity, unit: open.unit } : null}
        onSave={saveSheet}
        onClose={() => setOpenId(null)}
        onDelete={open ? () => removeItem(open) : undefined}
        onScan={onScan ? () => { setOpenId(null); onScan(); } : undefined}
      />

      {undo && (
        <UndoBar
          testID="undo-bar"
          label={undo.label}
          action="Deshacer"
          actionTestID="btn-undo-delete"
          onAction={() => {
            undo.restore();
            setUndo(null);
          }}
        />
      )}
    </View>
  );
}

/** Mapa del súper: una barra con un tramo de color por pasillo, según cuántos productos hay en cada uno. */
function AisleMap({ sections, total }: { sections: { aisle: AisleId; data: unknown[] }[]; total: number }) {
  if (total === 0) return null;
  return (
    <View style={s.map} testID="aisle-map">
      {sections.map((sec) => (
        <View key={sec.aisle} style={{ flex: sec.data.length, backgroundColor: AISLES[sec.aisle].color }} />
      ))}
    </View>
  );
}

const s = themed(() => StyleSheet.create({
  todo: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginHorizontal: space.lg, marginBottom: space.sm, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  todoText: { ...type.small, color: colors.text, flex: 1 },
  root: { flex: 1, backgroundColor: colors.bg },
  clear: { ...type.section, color: colors.danger },
  clearOff: { opacity: 0.3 },
  map: { flexDirection: 'row', height: 8, marginHorizontal: space.lg, borderRadius: 4, overflow: 'hidden', gap: 2, marginBottom: space.xs },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginTop: space.sm, paddingHorizontal: space.md, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.rule },
  searchInput: { flex: 1, color: colors.text, fontSize: 17, minHeight: 46 },
  list: { paddingHorizontal: space.lg, paddingBottom: 100, flexGrow: 1 },
  noResults: { ...type.body, color: colors.muted, textAlign: 'center', padding: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.card, paddingVertical: space.md, paddingHorizontal: space.md, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border },
  rowFirst: { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, borderTopWidth: 1 },
  rowLast: { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, borderBottomWidth: 1 },
  rowRule: { borderTopWidth: 1, borderTopColor: colors.paperEdge },
  pressed: { backgroundColor: colors.cardHigh },
  rowMain: { flex: 1, minWidth: 0, gap: 3 },
  name: { ...type.bodyStrong, color: colors.text },
  sub: { ...type.small, color: colors.muted },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  qtyCol: { alignItems: 'center', gap: 2 },
  qtyPill: { borderWidth: 1.5, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 5, minWidth: 54, alignItems: 'center' },
  qtyNum: { ...type.number, color: colors.text },
  editLink: { ...type.caption, color: colors.textSecondary, textDecorationLine: 'underline' },
  flex: { flex: 1 },
  del: { padding: 2 },
}));
