import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { aisleOf } from '../core/aisle';
import { Cand, searchCandidates, tokensOf, wordsMatch } from '../core/foodMatch';
import type { Pantry } from '../core/pantry';
import { canUseAsIngredient, ingredientsTotal, Recipe, RecipeIngredient, recipesUsing, recipeTotals, recipeYield, Recipes, subRecipeOf } from '../core/recipes';
import type { ProductStore } from '../core/store';
import type { Product } from '../core/types';
import { Icon } from '../ui/icons';
import { Avatar, Badge, Button, Card, Chip, EmptyState, ScreenHeader } from '../ui/kit';
import { WeightSheet } from '../ui/WeightSheet';
import { colors, radius, space, type, themed } from '../ui/theme';

const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const NO_PANTRY: ReturnType<Pantry['getItems']> = [];

interface Draft {
  id: string | null;
  name: string;
  ingredients: RecipeIngredient[];
  yieldGrams: number | null;
}

type Target = { type: 'ingredient'; index: number } | { type: 'yield' };

/**
 * Recetas: un plato que haces a menudo, con sus ingredientes y cantidades. Luego en Comer basta decir
 * «150 g de espaguetis carbonara» (o tocar la receta y deslizar la cantidad) y se reparte en sus ingredientes.
 * Una receta puede llevar otra dentro (pesto, salsa de tomate casera…), sin límite de niveles. Ninguna es stock: son
 * plantillas; al comerlas se descuentan de la despensa los productos que llevan.
 */
export function RecetasScreen(props: { recipes: Recipes; pantry: Pantry; store: ProductStore; usePantry: boolean; active: boolean }) {
  const { recipes, pantry, store, usePantry, active } = props;
  const list = useSyncExternalStore(recipes.subscribe, recipes.getRecipes);
  const allPantry = useSyncExternalStore(pantry.subscribe, pantry.getItems);
  const [products, setProducts] = useState<Product[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [picker, setPicker] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    try {
      setProducts((await store.list?.()) ?? []);
    } catch {
      // sin productos aprendidos se sigue con la despensa y los valores medios
    }
  }, [store]);
  useEffect(() => {
    if (active) loadProducts();
  }, [active, loadProducts]);

  const ctx = useMemo(() => ({ pantry: usePantry ? allPantry : NO_PANTRY, products }), [usePantry, allPantry, products]);

  const asRecipe = (d: Draft): Recipe => ({ id: d.id ?? 'draft', name: d.name, ingredients: d.ingredients, yieldGrams: d.yieldGrams, createdAt: 0 });

  /** kcal y macros por 100 g del plato terminado. */
  function per100(r: Recipe) {
    const y = recipeYield(r);
    const { totals, unresolved } = recipeTotals(r, ctx, list);
    const k = y > 0 ? 100 / y : 0;
    return { kcal: Math.round(totals.kcal * k), protein: totals.protein * k, fat: totals.fat * k, carbs: totals.carbs * k, unresolved };
  }

  const open = (r: Recipe | null) =>
    setDraft(r ? { id: r.id, name: r.name, ingredients: r.ingredients.map((i) => ({ ...i })), yieldGrams: r.yieldGrams } : { id: null, name: '', ingredients: [], yieldGrams: null });

  function addIngredient(c: Cand) {
    if (!draft) return;
    const ing: RecipeIngredient = { name: c.name, productId: c.product?.id ?? null, grams: 100 };
    setDraft({ ...draft, ingredients: [...draft.ingredients, ing] });
    setPicker(null);
    setTarget({ type: 'ingredient', index: draft.ingredients.length }); // directo a poner la cantidad
  }

  /** Mete otra receta como ingrediente: por defecto, 100 g de ese plato ya hecho (o entero, si pesa menos). */
  function addSubRecipe(r: Recipe) {
    if (!draft) return;
    const ing: RecipeIngredient = { name: r.name, productId: null, grams: Math.min(100, Math.round(recipeYield(r))) || 100, recipeId: r.id };
    setDraft({ ...draft, ingredients: [...draft.ingredients, ing] });
    setPicker(null);
    setTarget({ type: 'ingredient', index: draft.ingredients.length });
  }

  function save() {
    if (!draft || !canSave) return;
    const body = { name: draft.name, ingredients: draft.ingredients, yieldGrams: draft.yieldGrams };
    if (draft.id) recipes.update(draft.id, body);
    else recipes.add(body);
    setDraft(null);
  }

  function remove() {
    const id = draft?.id;
    if (!id) return;
    const users = recipesUsing(id, list);
    Alert.alert(
      `¿Borrar «${list.find((r) => r.id === id)?.name ?? draft.name}»?`,
      users.length > 0
        ? `La usan: ${users.map((r) => r.name).join(', ')}. ${users.length === 1 ? 'Se queda' : 'Se quedan'} con sus ingredientes ya repartidos. No se puede deshacer.`
        : 'No se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Borrar',
          style: 'destructive',
          onPress: () => {
            recipes.remove(id);
            setDraft(null);
          },
        },
      ],
    );
  }

  // A 0 g un ingrediente no cuenta (se quita al guardar): si todos están así, la receta quedaría vacía.
  const canSave = !!draft && draft.name.trim() !== '' && draft.ingredients.some((i) => i.grams > 0);
  const pickerList = picker !== null ? searchCandidates(picker, ctx) : [];
  // Recetas que se pueden meter dentro de esta: todas menos ella misma y las que ya la llevan (sería un bucle).
  const pickerRecipes = useMemo(() => {
    if (picker === null || !draft) return [];
    const q = tokensOf(picker);
    return list.filter(
      (r) =>
        r.ingredients.length > 0 &&
        canUseAsIngredient(draft.id, r, list) &&
        (q.length === 0 || q.every((w) => tokensOf(r.name).some((t) => wordsMatch(w, t)))),
    );
  }, [picker, draft, list]);
  const usedIn = draft?.id ? recipesUsing(draft.id, list) : [];
  const targetIng = draft && target?.type === 'ingredient' ? draft.ingredients[target.index] : undefined;
  const targetSub = targetIng ? subRecipeOf(targetIng, list) : null;
  const sheetValue =
    !draft || !target ? 0 : target.type === 'ingredient' ? (draft.ingredients[target.index]?.grams ?? 0) : (draft.yieldGrams ?? ingredientsTotal(draft));
  const sheetTitle = !draft || !target ? '' : target.type === 'ingredient' ? (draft.ingredients[target.index]?.name ?? '') : 'Peso del plato terminado';
  const sheetSub =
    target?.type === 'yield'
      ? 'Lo que pesa todo el plato ya hecho. Así «150 g de esta receta» reparte bien los ingredientes.'
      : targetSub
        ? `Gramos de «${targetSub.name}» ya hecha que lleva este plato. Entera pesa ${num(recipeYield(targetSub))} g.`
        : 'Pésalo como lo echas al plato: en crudo o en seco.';

  function setSheetValue(v: number) {
    if (!draft || !target) return;
    if (target.type === 'yield') setDraft({ ...draft, yieldGrams: v });
    else setDraft({ ...draft, ingredients: draft.ingredients.map((ing, i) => (i === target.index ? { ...ing, grams: v } : ing)) });
  }

  const preview = draft && draft.ingredients.length > 0 ? per100(asRecipe(draft)) : null;

  return (
    <View style={s.root} testID="recetas-screen">
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Recetas" subtitle="Guárdalas una vez, regístralas con una frase" />
        <View style={s.pad}>
          <Button testID="btn-new-recipe" label="Nueva receta" icon="edit" onPress={() => open(null)} />
        </View>

        {list.length === 0 ? (
          <EmptyState
            testID="recipes-empty"
            icon="recipe"
            title="Aún no tienes recetas"
            text="Crea, por ejemplo, «Espaguetis carbonara» con sus ingredientes. Luego en Comer dices «150 g de espaguetis carbonara» y se reparte solo."
          />
        ) : (
          list.map((r) => {
            const p = per100(r);
            return (
              <Pressable key={r.id} testID={`recipe-${r.id}`} onPress={() => open(r)} style={s.cardWrap}>
                <Card style={s.recipeCard}>
                  <View style={s.cardMain}>
                    <Text style={s.recipeName} numberOfLines={2}>{r.name}</Text>
                    <Text style={s.sub} numberOfLines={2}>
                      {`${r.ingredients.length} ingrediente${r.ingredients.length === 1 ? '' : 's'} · plato de ${num(recipeYield(r))} g`}
                    </Text>
                    {r.ingredients.some((i) => i.recipeId) && (
                      <Text style={s.sub} numberOfLines={1} testID={`recipe-${r.id}-uses`}>
                        {`Lleva: ${r.ingredients.filter((i) => i.recipeId).map((i) => subRecipeOf(i, list)?.name ?? i.name).join(', ')}`}
                      </Text>
                    )}
                    <Text style={s.sub}>
                      {`≈ ${p.kcal} kcal por 100 g · P ${num(p.protein)} · G ${num(p.fat)} · H ${num(p.carbs)}`}
                      {p.unresolved > 0 ? ` (faltan datos de ${p.unresolved})` : ''}
                    </Text>
                  </View>
                  <Icon name="edit" color={colors.muted} size={20} />
                </Card>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {/* Editor de receta */}
      <Modal visible={draft !== null} animationType="slide" onRequestClose={() => setDraft(null)}>
        <View style={s.root}>
          <ScreenHeader
            title={draft?.id ? 'Editar receta' : 'Nueva receta'}
            right={
              <Pressable testID="btn-recipe-close" onPress={() => setDraft(null)} hitSlop={12} accessibilityLabel="Cerrar">
                <Icon name="close" color={colors.text} size={24} />
              </Pressable>
            }
          />
          <ScrollView contentContainerStyle={s.editor} keyboardShouldPersistTaps="handled">
            <Text style={s.label}>Nombre (como lo dirías: «espaguetis carbonara»)</Text>
            <TextInput
              testID="input-recipe-name"
              style={s.input}
              value={draft?.name ?? ''}
              onChangeText={(t) => setDraft((d) => (d ? { ...d, name: t } : d))}
              placeholder="Ej.: Espaguetis carbonara"
              placeholderTextColor={colors.muted}
            />

            <Text style={s.label}>Ingredientes</Text>
            {draft?.ingredients.length === 0 && <Text style={s.sub}>Añade lo que lleva el plato entero, con su peso.</Text>}
            {draft?.ingredients.map((ing, i) => (
              <View key={`${i}-${ing.name}`} style={s.ingRow} testID={`ing-${i}`}>
                <View style={s.ingMain}>
                  <Text style={s.ingNameIn} numberOfLines={2}>{ing.recipeId ? (subRecipeOf(ing, list)?.name ?? ing.name) : ing.name}</Text>
                  {ing.recipeId ? <Badge label={subRecipeOf(ing, list) ? 'Receta' : 'Receta borrada'} tone={subRecipeOf(ing, list) ? 'info' : 'danger'} /> : null}
                </View>
                <Chip testID={`btn-ing-weight-${i}`} tone="primary" label={`${num(ing.grams)} g`} onPress={() => setTarget({ type: 'ingredient', index: i })} />
                <Pressable
                  testID={`btn-ing-del-${i}`}
                  hitSlop={10}
                  accessibilityLabel="Quitar ingrediente"
                  onPress={() => setDraft((d) => (d ? { ...d, ingredients: d.ingredients.filter((_, n) => n !== i) } : d))}
                >
                  <Icon name="trash" color={colors.muted} size={20} />
                </Pressable>
              </View>
            ))}
            <Button testID="btn-add-ingredient" label="Añadir ingrediente u otra receta" variant="secondary" icon="search" onPress={() => setPicker('')} />

            <Text style={s.label}>Peso del plato terminado</Text>
            <View style={s.ingRow}>
              <Text style={s.ingName}>
                {draft && draft.yieldGrams !== null
                  ? 'Lo pesas ya hecho (opcional)'
                  : `Sin indicar: se usa la suma de los ingredientes${draft && draft.ingredients.length ? ` (${num(ingredientsTotal(draft))} g)` : ''}`}
              </Text>
              <Chip
                testID="btn-yield"
                tone={draft && draft.yieldGrams !== null ? 'primary' : 'neutral'}
                label={draft && draft.yieldGrams !== null ? `${num(draft.yieldGrams)} g` : 'Indicar'}
                onPress={() => setTarget({ type: 'yield' })}
              />
              {draft && draft.yieldGrams !== null && (
                <Pressable testID="btn-yield-clear" hitSlop={10} accessibilityLabel="Quitar peso final" onPress={() => setDraft({ ...draft, yieldGrams: null })}>
                  <Icon name="close" color={colors.muted} size={20} />
                </Pressable>
              )}
            </View>

            {preview && (
              <Card style={s.previewCard}>
                <Text style={s.sub}>Por cada 100 g del plato</Text>
                <Text style={s.previewKcal} testID="recipe-preview">{`${preview.kcal} kcal`}</Text>
                <Text style={s.sub}>{`P ${num(preview.protein)} g · G ${num(preview.fat)} g · H ${num(preview.carbs)} g`}</Text>
                {preview.unresolved > 0 && <Text style={s.warn}>{`Faltan datos de ${preview.unresolved} ingrediente(s): escanéalos para que cuenten.`}</Text>}
              </Card>
            )}

            <Button testID="btn-recipe-save" label="Guardar receta" onPress={save} disabled={!canSave} />
            {usedIn.length > 0 && (
              <Text style={s.sub} testID="recipe-used-in">
                {`La usan: ${usedIn.map((r) => r.name).join(', ')}. Lo que cambies aquí cambia también en ${usedIn.length === 1 ? 'ella' : 'ellas'}; si la borras, se ${usedIn.length === 1 ? 'queda' : 'quedan'} con sus ingredientes.`}
              </Text>
            )}
            {draft?.id && <Button testID="btn-recipe-delete" label="Borrar receta" variant="danger" onPress={remove} />}
          </ScrollView>

          {/* Elegir ingrediente */}
          <Modal visible={picker !== null} animationType="slide" onRequestClose={() => setPicker(null)}>
            <View style={s.root}>
              <ScreenHeader
                title="Añadir ingrediente"
                right={
                  <Pressable testID="btn-ing-picker-close" onPress={() => setPicker(null)} hitSlop={12} accessibilityLabel="Cerrar">
                    <Icon name="close" color={colors.text} size={24} />
                  </Pressable>
                }
              />
              <View style={s.search}>
                <Icon name="search" color={colors.muted} size={18} />
                <TextInput
                  testID="input-ing-picker"
                  style={s.searchInput}
                  value={picker ?? ''}
                  onChangeText={setPicker}
                  placeholder="Buscar productos, alimentos básicos u otra receta"
                  placeholderTextColor={colors.muted}
                  autoFocus
                />
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.pickList}>
                {pickerRecipes.length > 0 && <Text style={s.pickHead}>Tus recetas</Text>}
                {pickerRecipes.map((r) => (
                  <Pressable key={r.id} testID={`ing-recipe-${r.id}`} style={[s.pickRow, s.pickRecipe]} onPress={() => addSubRecipe(r)}>
                    <View style={s.pickIcon}>
                      <Icon name="recipe" color={colors.accentText} size={22} />
                    </View>
                    <View style={s.cardMain}>
                      <Text style={s.ingName} numberOfLines={2}>{r.name}</Text>
                      <Text style={s.sub} numberOfLines={1}>{`Receta · plato de ${num(recipeYield(r))} g`}</Text>
                    </View>
                  </Pressable>
                ))}
                {pickerRecipes.length > 0 && pickerList.length > 0 && <Text style={s.pickHead}>Productos</Text>}
                {pickerList.length === 0 && pickerRecipes.length === 0 && <Text style={s.empty}>No hay nada que coincida. Escanéalo primero.</Text>}
                {pickerList.map((c) => (
                  <Pressable key={c.key} testID={`ing-pick-${c.key}`} style={s.pickRow} onPress={() => addIngredient(c)}>
                    <Avatar name={c.name} size={40} aisle={c.product?.aisle ?? aisleOf(c.name)} />
                    <View style={s.cardMain}>
                      <Text style={s.ingName} numberOfLines={2}>{c.name}</Text>
                      <Text style={s.sub} numberOfLines={1}>
                        {[c.brand, c.pantryItem ? 'en tu despensa' : c.product?.source === 'generic' ? 'valor medio' : 'escaneado', c.product ? null : 'sin macros']
                          .filter(Boolean)
                          .join(', ')}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </Modal>

          <WeightSheet
            visible={target !== null}
            title={sheetTitle}
            subtitle={sheetSub}
            unit="g"
            value={sheetValue}
            onChange={setSheetValue}
            onClose={() => setTarget(null)}
            testID="recipe-weight"
          />
        </View>
      </Modal>
    </View>
  );
}

const s = themed(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingBottom: space.xxl, gap: space.md },
    pad: { marginHorizontal: space.lg },
    cardWrap: { marginHorizontal: space.lg },
    recipeCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
    cardMain: { flex: 1, gap: 2 },
    recipeName: { ...type.title, color: colors.text },
    sub: { ...type.small, color: colors.muted },
    warn: { ...type.small, color: colors.warn, marginTop: 4 },
    editor: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
    label: { ...type.caption, color: colors.muted, marginTop: space.md },
    input: { backgroundColor: colors.cardHigh, borderRadius: radius.md, color: colors.text, paddingHorizontal: space.md, minHeight: 50, fontSize: 17 },
    ingRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.card, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.border },
    ingName: { ...type.bodyStrong, color: colors.text, flex: 1 },
    ingMain: { flex: 1, gap: 4 },
    ingNameIn: { ...type.bodyStrong, color: colors.text },
    pickHead: { ...type.caption, color: colors.muted, marginTop: space.sm },
    pickRecipe: { borderColor: colors.rule, borderWidth: 1.5 },
    pickIcon: { width: 40, height: 40, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    previewCard: { padding: space.md, gap: 2 },
    previewKcal: { ...type.title, color: colors.text },
    search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, paddingHorizontal: space.md, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.rule },
    searchInput: { flex: 1, color: colors.text, fontSize: 17, minHeight: 48 },
    pickList: { padding: space.lg, gap: space.sm },
    pickRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.card, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.border },
    empty: { ...type.body, color: colors.muted, textAlign: 'center', paddingVertical: space.lg },
  }),
);
