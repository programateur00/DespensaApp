import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { normalizeText } from '../core/foodText';
import { AISLE_ORDER, AisleId, aisleOf } from '../core/aisle';
import type { Pantry } from '../core/pantry';
import type { ProductStore } from '../core/store';
import type { Product } from '../core/types';
import { Icon } from '../ui/icons';
import { AisleHeader, Avatar, Badge, Button, Chip, EmptyState, ScreenHeader, UndoBar } from '../ui/kit';
import { ProductSheet } from '../ui/ProductSheet';
import { Text, TextInput } from '../ui/text';
import { colors, radius, space, type, themed } from '../ui/theme';

/**
 * Productos: todo lo que has escaneado, haya o no despensa. Se escanea una vez y queda aquí para registrar lo que
 * comes hablando. Se puede corregir la ficha, llevar a la despensa (si se usa) o borrar.
 */
export function ProductosScreen(props: {
  pantry: Pantry;
  store: ProductStore;
  usePantry: boolean;
  onScan: () => void;
  onSettings: () => void;
  switcher?: React.ReactNode;
}) {
  const { pantry, store, usePantry } = props;
  const pantryItems = useSyncExternalStore(pantry.subscribe, pantry.getItems);
  const [products, setProducts] = useState<Product[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const list = (await store.list?.()) ?? [];
      if (alive.current) setProducts(list);
    } catch {
      // sin lista se enseña vacío
    } finally {
      if (alive.current) setLoaded(true);
    }
  }, [store]);

  useEffect(() => {
    alive.current = true;
    reload();
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [reload]);

  function offerUndo(label: string, restore: () => void) {
    if (timer.current) clearTimeout(timer.current);
    setUndo({ label, restore });
    timer.current = setTimeout(() => setUndo(null), 6000);
  }

  const inPantry = useMemo(() => new Map(pantryItems.filter((i) => i.product).map((i) => [i.product!.id, i])), [pantryItems]);
  const q = normalizeText(query); // sin tildes ni mayúsculas: «platano» encuentra «Plátano»
  const shown = useMemo(
    () => (q ? products.filter((p) => normalizeText(p.name).includes(q) || normalizeText(p.brand ?? '').includes(q)) : products),
    [products, q],
  );
  const sections = useMemo(() => {
    const by = new Map<AisleId, Product[]>();
    for (const p of shown) {
      const id = p.aisle ?? aisleOf(p.name);
      by.set(id, [...(by.get(id) ?? []), p]);
    }
    return AISLE_ORDER.filter((id) => by.has(id)).map((id) => ({
      aisle: id,
      data: by.get(id)!.sort((a, b) => a.name.localeCompare(b.name, 'es')),
    }));
  }, [shown]);

  const open = products.find((p) => p.id === openId) ?? null;
  const openStock = open ? inPantry.get(open.id) : undefined;

  async function save(updated: Product) {
    await store.put(updated).catch(() => {});
    if (inPantry.has(updated.id)) pantry.updateProduct(updated);
    setOpenId(null);
    await reload();
  }

  async function remove(p: Product) {
    await store.remove?.(p.id).catch(() => {});
    setOpenId(null);
    await reload();
    offerUndo(`Eliminado: ${p.name}`, () => {
      store.put(p).then(reload).catch(() => {});
    });
  }

  async function addToPantry(p: Product) {
    setOpenId(null);
    await pantry.add([p]).catch(() => {});
    offerUndo(`${p.name} está en la despensa`, () => {
      pantry.remove(p.id);
    });
  }

  return (
    <View style={s.root} testID="productos-screen">
      <ScreenHeader
        title={props.switcher ? 'Catálogo' : 'Productos'}
        subtitle={products.length === 0 ? 'Aún no hay ninguno' : `${products.length} guardado${products.length === 1 ? '' : 's'}, listos para registrar`}
        right={props.switcher ? undefined : <Chip testID="btn-settings" label="Ajustes" onPress={props.onSettings} />}
      />
      {props.switcher}

      {products.length > 0 && (
        <View style={s.search}>
          <Icon name="search" color={colors.muted} size={18} />
          <TextInput
            testID="input-productos-search"
            style={s.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar entre tus productos"
            placeholderTextColor={colors.muted}
          />
        </View>
      )}

      <SectionList
        sections={sections}
        keyExtractor={(p) => p.id}
        contentContainerStyle={s.list}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => <AisleHeader aisle={section.aisle} count={section.data.length} />}
        ListEmptyComponent={
          !loaded ? undefined : products.length === 0 ? (
            <View>
              <EmptyState
                testID="productos-empty"
                icon="products"
                title="Escanea una vez, úsalo siempre"
                text="Cada producto que escanees queda guardado aquí, tengas despensa o no. Luego lo registras hablando, sin volver a escanearlo."
              />
              <Button testID="btn-go-scan" label="Escanear un producto" icon="scan" onPress={props.onScan} />
            </View>
          ) : (
            <Text style={s.noResults}>{`Nada que coincida con «${query}».`}</Text>
          )
        }
        renderItem={({ item, index, section }) => {
          const stock = inPantry.get(item.id);
          return (
            <Pressable
              testID={`product-${item.id}`}
              onPress={() => setOpenId(item.id)}
              accessibilityLabel={`Ficha de ${item.name}`}
              style={({ pressed }) => [s.row, index === 0 && s.rowFirst, index === section.data.length - 1 && s.rowLast, index > 0 && s.rowRule, pressed && s.pressed]}
            >
              <Avatar name={item.name} size={40} aisle={section.aisle} />
              <View style={s.rowMain}>
                <Text style={s.name} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={s.sub} numberOfLines={2}>
                  {[item.brand, `${item.macros100g.kcal === null ? '—' : item.macros100g.kcal} kcal/100 ${item.basis}`].filter(Boolean).join(', ')}
                </Text>
              </View>
              {usePantry && stock ? <Badge label="En despensa" tone="ok" /> : null}
            </Pressable>
          );
        }}
      />

      <ProductSheet
        visible={open !== null}
        product={open}
        fallbackName={open?.name ?? ''}
        stock={usePantry && openStock ? { quantity: openStock.quantity, unit: openStock.unit } : null}
        onSave={save}
        onClose={() => setOpenId(null)}
        onDelete={open ? () => remove(open) : undefined}
        deleteLabel="Eliminar de mis productos"
        onAddToPantry={open && usePantry && !openStock ? () => addToPantry(open) : undefined}
      />

      {undo && (
        <UndoBar
          testID="productos-undo"
          label={undo.label}
          action="Deshacer"
          actionTestID="btn-productos-undo"
          onAction={() => {
            undo.restore();
            setUndo(null);
          }}
        />
      )}
    </View>
  );
}

const s = themed(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, marginBottom: space.xs, paddingHorizontal: space.md, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.rule },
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
  }),
);
