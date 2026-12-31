import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { dayKey, FoodLog, FoodLogDraft } from '../core/foodLog';
import {
  Cand,
  candKeyForProduct,
  MealTotals,
  Overrides,
  Resolution,
  resolveFood,
  searchCandidates,
  sumTotals,
  withUnitWeight,
} from '../core/foodMatch';
import { aisleOf } from '../core/aisle';
import { Amount, ParsedFood, parseMealText } from '../core/foodText';
import type { Pantry } from '../core/pantry';
import { defaultPortion, expandRecipe, expandRecipesIn, Recipe, recipeYield, Recipes } from '../core/recipes';
import type { RulerUnit } from '../core/ruler';
import type { ProductStore } from '../core/store';
import type { Product } from '../core/types';
import { mergeSpoken, VoiceInput } from '../core/voice';
import { Icon } from '../ui/icons';
import { animateLayout } from '../ui/motion';
import { Avatar, Button, Card, Chip, GoalBar, GoalMeter, Leader, LabelTable, MacroRow, MacroSplitBar, Marker, Receipt, ScreenHeader } from '../ui/kit';
import { DEFAULT_TARGETS, MacroTargets } from '../core/profile';
import { MoreNutrients } from '../ui/MoreNutrients';
import { WeightSheet } from '../ui/WeightSheet';
import { ProductSheet } from '../ui/ProductSheet';
import { LineScanMode, LineScanServices, LineScanSheet } from './LineScanSheet';
import { colors, radius, space, type, themed } from '../ui/theme';

const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

function amountText(a: Amount): string {
  if (a.type === 'metric') return `${num(a.value)} ${a.basis === 'any' ? 'g/ml' : a.basis}`;
  return `${num(a.count)} ${a.word ?? 'ud'}`;
}

function macrosText(m: MealTotals): string {
  return `${m.kcal} kcal, P ${num(m.protein)} g, G ${num(m.fat)} g, H ${num(m.carbs)} g`;
}

/** Cómo se escribe una línea que queda sin registrar: lo que dijiste o, si cambiaste la cantidad, con la nueva. */
function leftoverPhrase(p: ParsedFood): string {
  const again = parseMealText(p.raw);
  if (again.length === 1 && again[0]!.query === p.query && JSON.stringify(again[0]!.amount) === JSON.stringify(p.amount)) return p.raw;
  const a = p.amount;
  if (a.type === 'metric') return `${num(a.value)} ${a.basis === 'any' ? 'g' : a.basis} de ${p.query}`;
  return `${num(a.count)} ${a.word ? `${a.word} de ` : 'de '}${p.query}`;
}

const NO_PANTRY: ReturnType<Pantry['getItems']> = [];

const NO_RECIPES: readonly Recipe[] = [];
const getNoRecipes = () => NO_RECIPES;
const noopSubscribe = () => () => {};
const NO_VOICE = { status: 'idle', partial: '', error: null, unavailable: false } as const;
const getNoVoice = () => NO_VOICE;

const NO_DEDUCTION = {
  not_in_pantry: 'No está en tu despensa: se cuentan los macros pero no se descuenta nada.',
  no_package_size: 'No sé cuánto pesa su envase: se cuentan los macros pero no se descuenta del stock.',
} as const;

function todayLabel(): string {
  try {
    const t = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  } catch {
    return 'Hoy';
  }
}

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Comer: dices (o escribes) lo que has comido, la app lo reconoce en tu despensa o entre lo que ya has escaneado,
 * calcula los macros y descuenta del stock. Lo que no conoce, te pide escanearlo.
 * Se puede hablar con el micrófono de la app (o con el del teclado). Si a una línea le faltan datos, se escanea ahí mismo.
 */
export function ComerScreen(props: {
  pantry: Pantry;
  store: ProductStore;
  foodLog: FoodLog;
  active: boolean;
  onGoScan: () => void;
  /** Si se da, las líneas sin datos se escanean aquí mismo (código o foto de la tabla) en vez de ir a la pestaña Escanear. */
  scanServices?: LineScanServices;
  /** Dictado dentro de la app. Sin él solo se puede escribir (o usar el micrófono del teclado). */
  voice?: VoiceInput;
  /** Tus recetas: «150 g de espaguetis carbonara» se reparte en sus ingredientes, y salen como fichas de un toque. */
  recipes?: Recipes;
  /** Sin despensa: se reconoce lo escaneado y se cuentan los macros, pero no se descuenta nada. */
  usePantry?: boolean;
  /** Objetivo diario (franja mínimo-máximo) de calorías y macros: las barras de "Hoy" lo marcan. */
  goals?: MacroTargets;
  /** false = el objetivo es el genérico porque falta el perfil: "Hoy" lo dice y ofrece completarlo. */
  personalGoals?: boolean;
  /** Abre el perfil (sexo, edad, altura, peso y objetivo). */
  onProfile?: () => void;
}) {
  const { pantry, store, foodLog, active, onGoScan, usePantry = true, scanServices, voice, recipes, goals = DEFAULT_TARGETS, personalGoals = true, onProfile } = props;
  const recipeList = useSyncExternalStore(recipes ? recipes.subscribe : noopSubscribe, recipes ? recipes.getRecipes : getNoRecipes);
  const allPantryItems = useSyncExternalStore(pantry.subscribe, pantry.getItems);
  const pantryItems = usePantry ? allPantryItems : NO_PANTRY;
  const logEntries = useSyncExternalStore(foodLog.subscribe, foodLog.getEntries);

  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedFood[]>([]);
  const [overrides, setOverrides] = useState<Record<number, Overrides>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  /** «2 yogures» sin saber lo que pesa uno: el peso de la unidad (o del envase) se pone con la regla, no tecleando. */
  const [unitEdit, setUnitEdit] = useState<{ index: number; grams: number } | null>(null);
  const [picker, setPicker] = useState<{ index: number; text: string } | null>(null);
  const [sheetProduct, setSheetProduct] = useState<Product | null>(null);
  const [scanTarget, setScanTarget] = useState<{ index: number; query: string; mode: LineScanMode; pantryItemId: string | null } | null>(null);
  /** Línea cuya cantidad se está ajustando con la regla. */
  const [weightIndex, setWeightIndex] = useState<number | null>(null);
  /** Receta que se va a añadir y los gramos del plato que has comido. */
  const [recipeAdd, setRecipeAdd] = useState<{ recipe: Recipe; grams: number } | null>(null);

  const voiceState = useSyncExternalStore(
    voice ? voice.subscribe : noopSubscribe,
    voice ? voice.getState : getNoVoice,
  );
  const listening = voiceState.status === 'listening' || voiceState.status === 'processing';
  const textRef = useRef(text);
  textRef.current = text;

  const loadProducts = useCallback(async () => {
    try {
      setProducts((await store.list?.()) ?? []);
    } catch {
      // sin productos aprendidos se sigue con la despensa
    }
  }, [store]);

  // Al volver a esta pestaña (p. ej. tras escanear algo) se revisa lo aprendido.
  useEffect(() => {
    if (active) loadProducts();
  }, [active, loadProducts]);

  // ¿Puede este móvil dictar? Así se sabe antes de pulsar. Y al salir de la pestaña se deja de escuchar.
  useEffect(() => {
    voice?.check();
  }, [voice]);
  useEffect(() => {
    if (!active) voice?.cancel();
  }, [active, voice]);
  useEffect(() => () => voice?.cancel(), [voice]);

  const ctx = useMemo(() => ({ pantry: pantryItems, products }), [pantryItems, products]);
  const resolutions: Resolution[] = useMemo(
    () => parsed.map((p, i) => resolveFood(p, ctx, overrides[i])),
    [parsed, ctx, overrides],
  );
  // Una línea a 0 g (la regla bajada del todo) no es nada que registrar.
  const isLoggable = (r: Resolution): r is Extract<Resolution, { status: 'ready' }> => r.status === 'ready' && r.grams > 0;
  const readyCount = resolutions.filter(isLoggable).length;

  // El día de «Hoy» cambia solo a medianoche aunque la app siga abierta (antes seguía sumando en el día anterior en pantalla).
  const [today, setToday] = useState(() => dayKey(Date.now()));
  useEffect(() => {
    if (!active) return;
    const tick = () => setToday((d) => (d === dayKey(Date.now()) ? d : dayKey(Date.now())));
    tick();
    const t = setInterval(tick, 30000);
    return () => clearInterval(t);
  }, [active]);

  async function analyze(source: string = text) {
    const list = expandRecipesIn(parseMealText(source), recipeList); // «150 g de espaguetis carbonara» → sus ingredientes
    setMessage(null);
    setWeightIndex(null);
    if (list.length === 0) {
      setParsed([]);
      setMessage('No he entendido qué has comido. Prueba con algo como "100 g de yogur griego".');
      return;
    }
    await loadProducts();
    setOverrides({});
    setUnitEdit(null);
    animateLayout();
    setParsed(list);
  }

  function choose(index: number, cand: Cand) {
    setOverrides((o) => ({ ...o, [index]: { ...o[index], choiceKey: cand.key } }));
    setPicker(null);
  }

  function drop(index: number) {
    setWeightIndex(null);
    animateLayout();
    setParsed((p) => p.filter((_, i) => i !== index));
    setOverrides((o) => remap(o, index));
    setUnitEdit(null);
  }

  async function saveUnitWeight() {
    const edit = unitEdit;
    setUnitEdit(null);
    const r = edit ? resolutions[edit.index] : undefined;
    if (!edit || !r || r.status !== 'needs_unit_weight' || !(edit.grams > 0)) return;
    const grams = edit.grams;
    const updated = withUnitWeight(r.product, grams, r.packaging);
    pantry.updateProduct(updated); // la copia que hay en la despensa
    await store.put(updated).catch(() => {}); // y la aprendida, para no volver a preguntar
    await loadProducts();
  }

  async function saveSheet(updated: Product) {
    pantry.updateProduct(updated);
    await store.put(updated).catch(() => {});
    await loadProducts();
    setSheetProduct(null);
  }

  function toggleMic() {
    voice?.toggle({
      onFinal: (spoken) => {
        const merged = mergeSpoken(textRef.current, spoken);
        setText(merged);
        analyze(merged); // hablar → lista para confirmar, sin pulsar nada más
      },
    });
  }

  function openScan(index: number, mode: LineScanMode) {
    const r = resolutions[index];
    if (!r || !parsed[index]) return;
    setScanTarget({ index, query: parsed[index]!.query, mode, pantryItemId: r.status === 'needs_scan' ? r.pantryItem.id : null });
  }

  /** Se escaneó el producto de una línea: se enlaza con ella y solo esa línea se resuelve. */
  async function scanned(product: Product) {
    const target = scanTarget;
    setScanTarget(null);
    if (!target) return;
    if (target.pantryItemId) pantry.setProduct(target.pantryItemId, product); // la línea del ticket ya tiene macros
    await store.put(product).catch(() => {}); // aprendido para siempre (ya lo hizo el escáner; esto es por si acaso)
    const list = (await store.list?.().catch(() => undefined)) ?? [];
    const known = list.some((p) => p.id === product.id) ? list : [...list, product];
    setProducts(known);
    const key = candKeyForProduct(product, { pantry: usePantry ? pantry.getItems() : NO_PANTRY, products: known });
    if (key) setOverrides((o) => ({ ...o, [target.index]: { ...o[target.index], choiceKey: key } }));
    setMessage(`Guardado: ${product.name}`);
  }

  /** La regla cambia la cantidad de una línea al instante (los macros se recalculan solos). */
  function setAmountValue(index: number, value: number) {
    const v = Math.max(0, value);
    setParsed((list) => list.map((p, i) => (i !== index ? p : { ...p, amount: p.amount.type === 'metric' ? { ...p.amount, value: v } : { ...p.amount, count: v } })));
    setOverrides((o) => ({ ...o, [index]: { ...o[index], unitWeight: undefined } }));
  }

  /** «2 yogures» sin saber lo que pesa uno: se pasa a gramos y se ajusta con la regla. */
  function countToGrams(index: number) {
    setParsed((list) => list.map((p, i) => (i === index ? { ...p, amount: { type: 'metric', value: 100, basis: 'g' } } : p)));
    setOverrides((o) => ({ ...o, [index]: { ...o[index], unitWeight: undefined } }));
  }

  /** Receta + gramos del plato → sus ingredientes se añaden a la lista, cada uno editable antes de registrar. */
  function addRecipe(recipe: Recipe, grams: number) {
    const lines = expandRecipe(recipe, { type: 'metric', value: grams, basis: 'g' }, recipeList);
    setRecipeAdd(null);
    if (lines.length === 0) return;
    loadProducts();
    animateLayout();
    setMessage(null);
    setParsed((p) => [...p, ...lines]);
  }

  function confirm() {
    const drafts: FoodLogDraft[] = [];
    const done = new Set<number>();
    resolutions.forEach((r, i) => {
      if (!isLoggable(r)) return;
      const token = r.deduction ? pantry.consume(r.deduction.itemId, r.deduction.delta) : null;
      drafts.push({
        raw: parsed[i]!.raw,
        name: r.product.name,
        productId: r.product.id,
        amount: r.grams,
        basis: r.product.basis,
        macros: r.macros,
        consumed: token,
      });
      done.add(i);
    });
    if (drafts.length === 0) return;
    animateLayout();
    foodLog.add(drafts);

    const keep = parsed.map((_, i) => i).filter((i) => !done.has(i));
    setParsed(keep.map((i) => parsed[i]!));
    setOverrides(Object.fromEntries(keep.map((old, n) => [n, overrides[old]]).filter(([, v]) => v)));
    setUnitEdit(null);
    setWeightIndex(null);
    // Lo que queda sin resolver se queda escrito; lo registrado ya no, para no volver a registrarlo al re-analizar.
    // Los ingredientes de una receta no se pasan a texto: «Espaguetis (Espaguetis carbonara)» se volvería a leer como la
    // receta entera. Siguen en la lista de abajo para resolverlos.
    setText(keep.map((i) => parsed[i]!).filter((p) => !p.fromRecipe).map(leftoverPhrase).join(', '));
    setMessage(
      `Registrado: ${macrosText(sumTotals(drafts.map((d) => d.macros)))}` +
        (keep.length ? `. Quedan ${keep.length} sin resolver` : ''),
    );
  }

  function deleteLog(id: string) {
    animateLayout();
    const gone = foodLog.remove(id);
    if (gone?.consumed) pantry.unconsume(gone.consumed); // el stock vuelve a la despensa
  }

  const todayEntries = logEntries.filter((e) => e.day === today);
  const totals = sumTotals(todayEntries.map((e) => e.macros));
  // Lo que está analizado y aún sin registrar (se suma aparte para verlo antes de confirmar).
  const pendingTotals = sumTotals(resolutions.filter(isLoggable).map((r) => r.macros));
  const pendingCount = readyCount;
  const wp = weightIndex !== null ? parsed[weightIndex] : undefined;
  const wr = weightIndex !== null ? resolutions[weightIndex] : undefined;
  const sheetIsCount = wp?.amount.type === 'count';
  const sheetUnit: RulerUnit = !wp || wp.amount.type === 'count' ? (sheetIsCount ? 'ud' : 'g') : wp.amount.basis === 'any' ? (wr?.status === 'ready' ? wr.product.basis : 'g') : wp.amount.basis;
  const sheetValue = !wp ? 0 : wp.amount.type === 'count' ? wp.amount.count : wp.amount.value;
  const pickerList = picker ? searchCandidates(picker.text, ctx) : [];

  return (
    <View style={s.root} testID="comer-screen">
      <View style={s.todayBar} testID="today-bar">
        <View style={s.todayMain}>
          <Text style={s.todayLabel}>Hoy</Text>
          <Text style={s.todayKcal} testID="today-bar-kcal">{`${totals.kcal} kcal`}</Text>
        </View>
        <Text style={s.todayMacros} testID="today-bar-macros" numberOfLines={1}>
          {`P ${num(totals.protein)} · G ${num(totals.fat)} · H ${num(totals.carbs)}`}
        </Text>
        {pendingCount > 0 && (
          <Text style={s.todayPending} testID="today-bar-pending" numberOfLines={1}>
            {`+ ${pendingTotals.kcal} kcal por registrar`}
          </Text>
        )}
        <View style={s.todayGoal}>
          <GoalBar barId="today-bar-goal" value={totals.kcal} goal={goals.kcal} pending={pendingTotals.kcal} height={6} />
        </View>
      </View>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Comer" subtitle={todayLabel()} />

        {/* Resumen de hoy: la etiqueta nutricional del día */}
        <View style={s.pad}>
          <LabelTable
            testID="today-totals"
            title="Hoy"
            headers={[]}
            hero={
              <View style={s.hero}>
                <Text style={s.heroLabel}>Valor energético</Text>
                <View style={s.heroNumber}>
                  <Marker>
                    <Text style={s.kcalBig} testID="today-kcal">
                      {totals.kcal}
                    </Text>
                  </Marker>
                  <Text style={s.kcalUnit}>kcal</Text>
                </View>
                <GoalMeter testID="goal-kcal" value={totals.kcal} goal={goals.kcal} pending={pendingTotals.kcal} unit="kcal" height={14} />
                <MacroSplitBar macros={totals} height={6} />
              </View>
            }
            rows={[
              {
                key: 'fat',
                label: 'Grasas',
                values: [`${num(totals.fat)} g`],
                below: <GoalMeter testID="goal-fat" value={totals.fat} goal={goals.fat} pending={pendingTotals.fat} unit="g" />,
              },
              {
                key: 'carbs',
                label: 'Hidratos de carbono',
                values: [`${num(totals.carbs)} g`],
                below: <GoalMeter testID="goal-carbs" value={totals.carbs} goal={goals.carbs} pending={pendingTotals.carbs} unit="g" />,
              },
              {
                key: 'protein',
                label: 'Proteínas',
                values: [`${num(totals.protein)} g`],
                below: <GoalMeter testID="goal-protein" value={totals.protein} goal={goals.protein} pending={pendingTotals.protein} unit="g" />,
              },
            ]}
          />
          {onProfile && (
            <Pressable testID="btn-goal-profile" style={s.goalNote} onPress={onProfile} accessibilityRole="button">
              <Text style={s.goalNoteText} numberOfLines={2}>
                {personalGoals
                  ? `Tu objetivo: ${goals.kcal.min}–${goals.kcal.max} kcal al día, según tu perfil.`
                  : 'Objetivo genérico. Pon tu sexo, edad, altura, peso y meta para calcular el tuyo.'}
              </Text>
              <Text style={s.goalNoteLink}>{personalGoals ? 'Perfil' : 'Completar perfil'}</Text>
            </Pressable>
          )}
          <MoreNutrients totals={totals} />
        </View>

        {/* Qué has comido */}
        <Text style={s.section}>¿Qué has comido?</Text>
        <Card style={s.inputCard}>
          <TextInput
            testID="input-meal"
            style={s.input}
            value={listening && voiceState.partial ? mergeSpoken(text, voiceState.partial) : text}
            onChangeText={setText}
            editable={!listening}
            multiline
            placeholder="Ej.: 100 g de yogur griego, dos huevos y 200 ml de leche"
            placeholderTextColor={colors.muted}
            textAlignVertical="top"
          />
          <View style={s.hintRow}>
            <Icon name="mic" color={voiceState.status === 'listening' ? colors.danger : colors.muted} size={16} />
            <Text style={[s.hint, voiceState.error ? s.hintError : null]} testID="voice-hint">
              {voiceState.error
                ? voiceState.error
                : voiceState.status === 'starting'
                  ? 'Preparando el micrófono…'
                  : voiceState.status === 'listening'
                    ? 'Escuchando… di todo lo que has comido y pulsa Parar.'
                    : voiceState.status === 'processing'
                      ? 'Entendiendo lo que has dicho…'
                      : voice && !voiceState.unavailable
                        ? 'Pulsa Hablar y dilo todo seguido: «100 g de yogur, dos huevos y una manzana».'
                        : 'Pulsa el micrófono de tu teclado y dilo hablando.'}
            </Text>
          </View>
          <View style={s.inputActions}>
            {voice && !voiceState.unavailable && (
              <Button
                testID="btn-mic"
                label={voiceState.status === 'listening' ? 'Parar' : voiceState.status === 'processing' ? 'Un momento…' : 'Hablar'}
                icon="mic"
                variant={voiceState.status === 'listening' ? 'danger' : 'primary'}
                disabled={voiceState.status === 'processing' || voiceState.status === 'starting'}
                onPress={toggleMic}
                style={s.flex}
              />
            )}
            <Button
              testID="btn-analyze"
              label="Analizar"
              variant={voice && !voiceState.unavailable ? 'secondary' : 'primary'}
              onPress={() => analyze()}
              disabled={!text.trim() || listening}
              style={s.flex}
            />
          </View>
        </Card>

        {recipeList.length > 0 && (
          <View testID="recipe-strip">
            <Text style={s.stripLabel}>Tus recetas: toca una y desliza la cantidad</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip} keyboardShouldPersistTaps="handled">
              {recipeList.map((r) => (
                <Chip key={r.id} testID={`recipe-chip-${r.id}`} label={r.name} onPress={() => setRecipeAdd({ recipe: r, grams: defaultPortion(r) })} />
              ))}
            </ScrollView>
          </View>
        )}

        {message && (
          <Text style={s.message} testID="meal-message">
            {message}
          </Text>
        )}

        {parsed.map((p, i) => (
          <EntryCard
            key={`${i}-${p.raw}`}
            index={i}
            parsed={p}
            r={resolutions[i]!}
            onUnitWeight={() => setUnitEdit({ index: i, grams: 100 })}
            onChoose={(c) => choose(i, c)}
            onSearch={() => setPicker({ index: i, text: '' })}
            canScanHere={!!scanServices}
            onScan={() => (scanServices ? openScan(i, 'code') : onGoScan())}
            onPhoto={() => openScan(i, 'table')}
            onAmountEdit={() => setWeightIndex(i)}
            onToggleRaw={() => setOverrides((o) => ({ ...o, [i]: { ...o[i], raw: !o[i]?.raw } }))}
            onDrop={() => drop(i)}
            onSheet={(product) => setSheetProduct(product)}
            usePantry={usePantry}
          />
        ))}

        {parsed.length > 0 && (
          <View style={s.actions}>
            <Button testID="btn-confirm-meal" label={`Registrar (${readyCount})`} onPress={confirm} disabled={readyCount === 0} />
            {parsed.length > readyCount && (
              <Text style={s.pendingNote} testID="pending-note">
                {readyCount > 0
                  ? `Se registran las ${readyCount} que están listas; las otras ${parsed.length - readyCount} se quedan aquí hasta resolverlas.`
                  : `Faltan datos en ${parsed.length - readyCount === 1 ? 'una línea' : `${parsed.length - readyCount} líneas`}: resuélvelas para poder registrar.`}
              </Text>
            )}
            <Button testID="btn-recheck" label="Volver a comprobar lo escaneado" variant="ghost" small onPress={loadProducts} />
          </View>
        )}

        {/* Diario de hoy: un ticket con lo que has comido */}
        <Text style={s.section}>Registrado hoy</Text>
        <Receipt style={s.pad}>
          {todayEntries.length === 0 ? (
            <Text style={s.empty} testID="log-empty">
              Todavía no has registrado nada hoy.
            </Text>
          ) : (
            <>
              {[...todayEntries].reverse().map((e, n) => (
                <View key={e.id} style={[s.logRow, n > 0 && s.logRowRule]} testID={`log-${e.id}`}>
                  <View style={s.logMain}>
                    <Leader label={e.name} value={`${e.macros.kcal} kcal`} />
                    <View style={s.logMeta}>
                      <Text style={s.logSub}>{hhmm(e.at)}</Text>
                      <Text style={s.logSub}>{`${num(e.amount)} ${e.basis}`}</Text>
                      <Text style={s.logSub}>{`P ${num(e.macros.protein)}`}</Text>
                      <Text style={s.logSub}>{`G ${num(e.macros.fat)}`}</Text>
                      <Text style={s.logSub}>{`H ${num(e.macros.carbs)}`}</Text>
                    </View>
                  </View>
                  <Pressable testID={`btn-del-log-${e.id}`} hitSlop={10} onPress={() => deleteLog(e.id)} accessibilityLabel="Borrar registro">
                    <Icon name="trash" color={colors.muted} size={19} />
                  </Pressable>
                </View>
              ))}
              <View style={s.logTotal}>
                <Leader label="Total" value={`${totals.kcal} kcal`} labelStyle={s.logTotalText} valueStyle={s.logTotalText} />
              </View>
            </>
          )}
        </Receipt>
      </ScrollView>

      <Modal visible={picker !== null} animationType="slide" onRequestClose={() => setPicker(null)}>
        <View style={s.pickerRoot}>
          <ScreenHeader
            title="Elegir producto"
            right={
              <Pressable testID="btn-picker-close" onPress={() => setPicker(null)} hitSlop={12} accessibilityLabel="Cerrar">
                <Icon name="close" color={colors.text} size={24} />
              </Pressable>
            }
          />
          <View style={s.pickerSearch}>
            <Icon name="search" color={colors.muted} size={18} />
            <TextInput
              testID="input-picker"
              style={s.pickerInput}
              value={picker?.text ?? ''}
              onChangeText={(t) => setPicker((p) => (p ? { ...p, text: t } : p))}
              placeholder={usePantry ? "Buscar en tu despensa y en lo escaneado" : "Buscar entre tus productos"}
              placeholderTextColor={colors.muted}
              autoFocus
            />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.pickerList}>
            {pickerList.length === 0 && <Text style={s.empty}>No hay nada que coincida. Escanéalo primero.</Text>}
            {pickerList.map((c) => (
              <Pressable key={c.key} testID={`pick-${c.key}`} style={s.pickRow} onPress={() => picker && choose(picker.index, c)}>
                <Avatar name={c.name} size={40} aisle={c.product?.aisle ?? aisleOf(c.name)} />
                <View style={s.logMain}>
                  <Text style={s.logName} numberOfLines={2}>{c.name}</Text>
                  <Text style={s.logSub} numberOfLines={1}>
                    {[c.brand, c.pantryItem ? `en despensa: ${num(c.pantryItem.quantity)} ${c.pantryItem.unit}` : c.product?.source === 'generic' ? 'valor medio' : 'escaneado', c.product ? null : 'sin macros']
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
        visible={weightIndex !== null && parsed[weightIndex] !== undefined}
        title={weightIndex !== null ? (parsed[weightIndex]?.query ?? '') : ''}
        subtitle={weightIndex !== null && parsed[weightIndex]?.fromRecipe ? `De «${parsed[weightIndex]!.fromRecipe}»` : undefined}
        unit={sheetUnit}
        value={sheetValue}
        onChange={(v) => weightIndex !== null && setAmountValue(weightIndex, v)}
        onClose={() => setWeightIndex(null)}
        alt={sheetIsCount && weightIndex !== null ? { label: 'Mejor en gramos', onPress: () => countToGrams(weightIndex) } : undefined}
        testID="amount-sheet"
      />

      <WeightSheet
        visible={unitEdit !== null}
        title={unitEdit && resolutions[unitEdit.index]?.status === 'needs_unit_weight' ? (resolutions[unitEdit.index] as Extract<Resolution, { status: 'needs_unit_weight' }>).product.name : ''}
        subtitle="Se guarda en el producto y no se vuelve a preguntar."
        unit={unitEdit && resolutions[unitEdit.index]?.status === 'needs_unit_weight' ? (resolutions[unitEdit.index] as Extract<Resolution, { status: 'needs_unit_weight' }>).product.basis : 'g'}
        value={unitEdit?.grams ?? 0}
        onChange={(v) => setUnitEdit((e) => (e ? { ...e, grams: v } : e))}
        onClose={() => setUnitEdit(null)}
        doneLabel="Guardar"
        onDone={saveUnitWeight}
        testID="unit-sheet"
      />

      <WeightSheet
        visible={recipeAdd !== null}
        title={recipeAdd?.recipe.name ?? ''}
        subtitle={recipeAdd ? `¿Cuánto has comido? El plato entero pesa ${num(recipeYield(recipeAdd.recipe))} g.` : undefined}
        unit="g"
        value={recipeAdd?.grams ?? 0}
        onChange={(v) => setRecipeAdd((a) => (a ? { ...a, grams: v } : a))}
        onClose={() => setRecipeAdd(null)}
        doneLabel="Añadir a la lista"
        onDone={() => recipeAdd && addRecipe(recipeAdd.recipe, recipeAdd.grams)}
        testID="recipe-sheet"
      />

      {scanTarget && scanServices && (
        <LineScanSheet
          query={scanTarget.query}
          initialMode={scanTarget.mode}
          services={scanServices}
          onClose={() => setScanTarget(null)}
          onProduct={scanned}
        />
      )}

      <ProductSheet
        visible={sheetProduct !== null}
        product={sheetProduct}
        fallbackName={sheetProduct?.name ?? ''}
        onSave={saveSheet}
        onClose={() => setSheetProduct(null)}
      />
    </View>
  );
}

/** Quita el índice `removed` de un mapa por posición y recoloca los siguientes. */
function remap<T>(map: Record<number, T>, removed: number): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [k, v] of Object.entries(map)) {
    const n = Number(k);
    if (n < removed) out[n] = v;
    else if (n > removed) out[n - 1] = v;
  }
  return out;
}

function EntryCard(props: {
  index: number;
  parsed: ParsedFood;
  r: Resolution;
  /** Abre la regla para decir cuánto pesa una unidad (o un envase). */
  onUnitWeight: () => void;
  onChoose: (c: Cand) => void;
  onSearch: () => void;
  /** Si se puede escanear sin salir de Comer: entonces hay dos botones (código / foto de la tabla). */
  canScanHere: boolean;
  onScan: () => void;
  onPhoto: () => void;
  /** Abre la regla para ajustar la cantidad. */
  onAmountEdit: () => void;
  /** Cambia entre «pesado cocinado» (se convierte) y «pesado en seco/crudo» (se cuenta tal cual). */
  onToggleRaw: () => void;
  onDrop: () => void;
  onSheet: (p: Product) => void;
  usePantry: boolean;
}) {
  const { index: i, parsed, r } = props;
  const stripe =
    r.status === 'ready' ? colors.ok : r.status === 'unknown' ? colors.danger : colors.warn;
  // En cuanto se sabe el producto, la cantidad se muestra en su unidad (ml para la leche, g para el yogur).
  const head = r.status === 'ready' ? `${num(r.grams)} ${r.product.basis} de ${parsed.query}` : `${amountText(parsed.amount)} de ${parsed.query}`;

  return (
    <View style={s.entry} testID={`entry-${i}`}>
      <View style={[s.stripe, { backgroundColor: stripe }]} />
      <View style={s.entryBody}>
        <View style={s.entryHead}>
          <Pressable testID={`entry-${i}-title`} style={s.entryTitleBox} onPress={props.onAmountEdit} accessibilityLabel="Cambiar la cantidad">
            {parsed.fromRecipe ? <Text style={s.entrySub} numberOfLines={1}>{`De «${parsed.fromRecipe}»`}</Text> : null}
            <Text style={s.entryTitle} numberOfLines={2}>{head}</Text>
          </Pressable>
          <Pressable testID={`btn-drop-${i}`} hitSlop={10} onPress={props.onDrop} accessibilityLabel="Quitar">
            <Icon name="close" color={colors.muted} size={20} />
          </Pressable>
        </View>

        {r.status === 'ready' && (
          <>
            <Text style={s.ok} testID={`entry-${i}-ready`}>{`${r.product.name}, ${r.product.source === 'generic' ? `valor medio${r.cand.pantryItem ? ', de tu despensa' : ''}` : r.cand.pantryItem ? 'de tu despensa' : 'ya escaneado'}`}</Text>
            <View style={s.macroBox} testID={`entry-${i}-macros`}>
              <MacroRow compact macros={r.macros} />
            </View>
            {r.product.name.endsWith('(peso cocinado)') && (
              <Text style={s.entrySub}>Cuenta el peso ya cocinado. Si lo pesaste antes de cocinar, di «crudo».</Text>
            )}
            {r.cook && (
              <Text style={s.entrySub} testID={`entry-${i}-cook`}>
                {r.cook.applied
                  ? `Contado como peso COCINADO: ${num(r.grams)} g hechos ≈ ${num(r.cook.dryGrams)} g en seco/crudo, que es lo que lleva la tabla de «${r.product.name}». Si los pesaste antes de cocinar, pulsa «Era en seco/crudo».`
                  : `Contado como peso en seco/crudo: los ${num(r.grams)} g se multiplican tal cual por la tabla de «${r.product.name}».`}
              </Text>
            )}
            <Text style={s.entrySub}>
              {r.deduction
                ? `Se descuenta ${num(r.deduction.delta)} de «${r.deduction.name}»${r.deduction.short ? ' (era lo que quedaba)' : ''}.`
                : props.usePantry
                  ? NO_DEDUCTION[r.noDeductionReason ?? 'not_in_pantry']
                  : 'Se cuentan los macros de tu producto guardado.'}
            </Text>
            <View style={s.chips}>
              <Chip testID={`btn-amount-${i}`} label="Cantidad" onPress={props.onAmountEdit} />
              {r.cook && (
                <Chip
                  testID={`btn-raw-${i}`}
                  label={r.cook.applied ? 'Era en seco/crudo' : 'Era cocinado'}
                  tone={r.cook.applied ? 'primary' : undefined}
                  onPress={props.onToggleRaw}
                />
              )}
              <Chip testID={`btn-change-${i}`} label="Cambiar producto" onPress={props.onSearch} />
              <Chip testID={`btn-sheet-${i}`} label="Ver ficha" onPress={() => props.onSheet(r.product)} />
            </View>
          </>
        )}

        {r.status === 'ambiguous' && (
          <>
            <Text style={s.warn}>¿Cuál de estos es?</Text>
            <View style={s.chips}>
              {r.options.map((c) => (
                <Chip key={c.key} testID={`opt-${i}-${c.key}`} label={c.name + (c.pantryItem ? ' ✔' : '')} onPress={() => props.onChoose(c)} />
              ))}
              <Chip testID={`btn-change-${i}`} label="Buscar otro" onPress={props.onSearch} />
              <Chip testID={`btn-amount-${i}`} label="Cantidad" onPress={props.onAmountEdit} />
            </View>
          </>
        )}

        {r.status === 'needs_unit_weight' && (
          <>
            <Text style={s.warn}>{`¿Cuánto ${r.product.basis === 'ml' ? 'contiene' : 'pesa'} ${r.packaging ? 'un envase' : 'una unidad'} de «${r.product.name}»? (en ${r.product.basis})`}</Text>
            <Text style={s.entrySub}>Se guarda en el producto y no se vuelve a preguntar.</Text>
            <View style={s.chips}>
              <Chip testID={`btn-weight-${i}`} tone="primary" label={r.packaging ? 'Poner el peso del envase' : 'Poner el peso de una unidad'} onPress={props.onUnitWeight} />
              <Chip testID={`btn-amount-${i}`} label="Cantidad" onPress={props.onAmountEdit} />
            </View>
          </>
        )}

        {r.status === 'needs_scan' && (
          <>
            <Text style={s.warn}>{`«${r.pantryItem.name}» está en tu despensa pero aún no tiene macros.`}</Text>
            <Text style={s.entrySub}>
              {props.canScanHere ? 'Escanea su código o hazle foto a la tabla nutricional: solo esta línea.' : 'Escanea su código (o la tabla nutricional) y vuelve aquí.'}
            </Text>
            <View style={s.chips}>
              <Chip testID={`btn-scan-${i}`} label={props.canScanHere ? 'Escanear código' : 'Escanear'} tone="primary" onPress={props.onScan} />
              {props.canScanHere && <Chip testID={`btn-photo-${i}`} label="Foto de la tabla" tone="primary" onPress={props.onPhoto} />}
              <Chip testID={`btn-change-${i}`} label="Ya lo escaneé: elegir" onPress={props.onSearch} />
              <Chip testID={`btn-amount-${i}`} label="Cantidad" onPress={props.onAmountEdit} />
            </View>
          </>
        )}

        {r.status === 'unknown' && (
          <>
            <Text style={s.bad}>{`No tengo «${parsed.query}» escaneado.`}</Text>
            <Text style={s.entrySub}>
              {props.canScanHere
                ? 'Escanea su código o hazle foto a la tabla nutricional. Solo hace falta una vez.'
                : 'Escanéalo una vez: si no está en OpenFoodFacts, le haces foto a la tabla nutricional.'}
            </Text>
            {r.suggestions.length > 0 && <Text style={s.entrySub}>¿Quizá sea alguno de estos?</Text>}
            <View style={s.chips}>
              {r.suggestions.map((c) => (
                <Chip key={c.key} testID={`opt-${i}-${c.key}`} label={c.name} onPress={() => props.onChoose(c)} />
              ))}
              <Chip testID={`btn-scan-${i}`} label={props.canScanHere ? 'Escanear código' : 'Escanear'} tone="primary" onPress={props.onScan} />
              {props.canScanHere && <Chip testID={`btn-photo-${i}`} label="Foto de la tabla" tone="primary" onPress={props.onPhoto} />}
              <Chip testID={`btn-change-${i}`} label="Buscar" onPress={props.onSearch} />
              <Chip testID={`btn-amount-${i}`} label="Cantidad" onPress={props.onAmountEdit} />
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const s = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  todayBar: { paddingHorizontal: space.lg, paddingVertical: 8, backgroundColor: colors.panel, borderBottomWidth: 2, borderBottomColor: colors.rule, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md },
  todayMain: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  todayLabel: { ...type.small, color: colors.muted },
  todayKcal: { ...type.title, color: colors.text },
  todayMacros: { ...type.small, color: colors.textSecondary },
  todayPending: { ...type.small, color: colors.warn, fontWeight: '700' },
  todayGoal: { flexBasis: '100%', paddingTop: 6 },
  scroll: { paddingBottom: 48 },
  goalNote: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, marginTop: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  goalNoteText: { ...type.small, color: colors.textSecondary, flex: 1 },
  goalNoteLink: { ...type.section, fontSize: 16, color: colors.text, textDecorationLine: 'underline' },
  pad: { marginHorizontal: space.lg },
  entryTitleBox: { flex: 1 },
  stripLabel: { ...type.caption, color: colors.muted, marginHorizontal: space.lg, marginTop: space.md, marginBottom: space.sm },
  strip: { paddingHorizontal: space.lg, gap: space.sm },
  flex: { flex: 1, minWidth: 0 },
  section: { ...type.title, color: colors.text, marginHorizontal: space.lg, marginTop: space.xl, marginBottom: space.md },
  hero: { paddingTop: space.sm, paddingBottom: space.md, gap: 6 },
  heroLabel: { ...type.bodyStrong, color: colors.text },
  heroNumber: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingVertical: 4, paddingLeft: 6 },
  kcalBig: { ...type.hero, color: colors.text },
  kcalUnit: { ...type.title, color: colors.text, marginBottom: 12 },
  inputCard: { marginHorizontal: space.lg },
  input: { backgroundColor: colors.cardHigh, color: colors.text, borderRadius: radius.md, padding: space.md, fontSize: 17, minHeight: 88 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.sm },
  hint: { ...type.small, color: colors.muted, flex: 1 },
  hintError: { color: colors.danger },
  inputActions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  pendingNote: { ...type.small, color: colors.textSecondary, textAlign: 'center' },
  message: { ...type.bodyStrong, color: colors.ok, marginHorizontal: space.lg, marginTop: space.md },
  actions: { gap: space.sm, marginHorizontal: space.lg, marginTop: space.lg },
  entry: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.md, marginHorizontal: space.lg, marginTop: space.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  stripe: { width: 6 },
  entryBody: { flex: 1, padding: space.md, gap: 6 },
  entryHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm },
  entryTitle: { ...type.title, color: colors.text },
  entrySub: { ...type.small, color: colors.muted },
  macroBox: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm, marginTop: 2 },
  ok: { ...type.bodyStrong, color: colors.ok },
  warn: { ...type.bodyStrong, color: colors.warn },
  bad: { ...type.bodyStrong, color: colors.danger },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 4 },
  empty: { ...type.body, color: colors.muted, textAlign: 'center', paddingVertical: space.lg, paddingHorizontal: space.lg },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2 },
  logRowRule: { borderTopWidth: 1, borderTopColor: colors.paperEdge },
  logMain: { flex: 1, gap: 2 },
  logName: { ...type.bodyStrong, color: colors.text },
  logSub: { ...type.small, color: colors.muted },
  logMeta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md },
  logTotal: { borderTopWidth: 2, borderTopColor: colors.rule, borderStyle: 'dashed', paddingTop: space.md, paddingBottom: 4, marginTop: space.xs },
  logTotalText: { ...type.title, color: colors.text },
  pickerRoot: { flex: 1, backgroundColor: colors.bg },
  pickerSearch: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.lg, paddingHorizontal: space.md, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.rule },
  pickerInput: { flex: 1, color: colors.text, fontSize: 17, minHeight: 48 },
  pickerList: { padding: space.lg, gap: space.sm },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.card, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.border },
}));
