import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './text';
import { looksLiquid } from '../core/basis';
import { parseDecimal } from '../core/nutrition';
import { Basis, emptyMacros, isComplete, Macros100g, Product } from '../core/types';
import { Icon } from './icons';
import { AISLE_ORDER, AISLES, AisleId, aisleOf } from '../core/aisle';
import { Avatar, Badge, Button, Card, Chip, LabelRow, LabelTable, Sheet } from './kit';
import { colors, radius, space, type, themed } from './theme';

const SOURCE_LABEL: Record<Product['source'], string> = {
  openfoodfacts: 'OpenFoodFacts',
  label_ocr: 'Tabla del envase (OCR)',
  label_llm: 'Tabla del envase (IA)',
  manual: 'Introducido a mano',
  generic: 'Valor medio (tabla de alimentos frescos)',
};

function stockText(s: { quantity: number; unit: string }): string {
  const q = String(Math.round(s.quantity * 100) / 100).replace('.', ',');
  return s.unit === 'unidad' ? `${q} ${s.quantity === 1 ? 'unidad' : 'unidades'}` : `${q} ${s.unit}`;
}

const show = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));

interface Form {
  name: string;
  brand: string;
  basis: Basis;
  pack: string;
  serving: string;
  kcal: string;
  protein: string;
  fat: string;
  satFat: string;
  carbs: string;
  sugars: string;
  fiber: string;
  salt: string;
  aisle: AisleId;
  aisleTouched: boolean;
}

function formFrom(product: Product | null, fallbackName: string): Form {
  const m = product?.macros100g ?? emptyMacros();
  return {
    name: product?.name ?? fallbackName,
    brand: product?.brand ?? '',
    basis: product?.basis ?? (looksLiquid(fallbackName) ? 'ml' : 'g'),
    pack: show(product?.packageSize ?? null),
    serving: show(product?.servingSize ?? null),
    kcal: show(m.kcal),
    protein: show(m.protein),
    fat: show(m.fat),
    satFat: show(m.saturatedFat),
    carbs: show(m.carbs),
    sugars: show(m.sugars),
    fiber: show(m.fiber),
    salt: show(m.salt),
    aisle: product?.aisle ?? aisleOf(product?.name ?? fallbackName),
    aisleTouched: false,
  };
}

const opt = (t: string): number | null => (t.trim() === '' ? null : parseDecimal(t));

function macrosFrom(f: Form): Macros100g {
  return {
    kcal: opt(f.kcal),
    protein: opt(f.protein),
    fat: opt(f.fat),
    saturatedFat: opt(f.satFat),
    carbs: opt(f.carbs),
    sugars: opt(f.sugars),
    fiber: opt(f.fiber),
    salt: opt(f.salt),
  };
}

/**
 * Ficha de un producto: ver todos sus datos y corregirlos. Sirve para productos con macros y también para
 * líneas de un ticket que aún no tienen (se rellenan a mano y quedan enlazadas).
 */
export function ProductSheet(props: {
  visible: boolean;
  /** null = línea sin macros (p. ej. de un ticket). */
  product: Product | null;
  fallbackName: string;
  stock?: { quantity: number; unit: string } | null;
  onSave: (product: Product) => void;
  onClose: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  /** Si se da, se ofrece llevar el producto a la despensa. */
  onAddToPantry?: () => void;
  onScan?: () => void;
}) {
  const { product, fallbackName } = props;
  const [f, setF] = useState<Form>(() => formFrom(product, fallbackName));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (props.visible) {
      setF(formFrom(product, fallbackName));
      setError(null);
    }
  }, [props.visible, product, fallbackName]);

  const set = (k: keyof Form) => (v: string) => setF((cur) => ({ ...cur, [k]: v }));
  const macros = macrosFrom(f);
  const setName = (v: string) => setF((cur) => ({ ...cur, name: v, aisle: cur.aisleTouched ? cur.aisle : aisleOf(v) }));
  const pickAisle = (id: AisleId) => setF((cur) => ({ ...cur, aisle: id, aisleTouched: true }));
  const packSize = opt(f.pack);

  function save() {
    const name = f.name.trim();
    if (!name) return setError('Ponle un nombre.');
    const m = macrosFrom(f);
    const bad = (['kcal', 'protein', 'fat', 'carbs'] as const).filter((k) => m[k] === null);
    if (bad.length) return setError('Faltan kcal, proteína, grasas e hidratos (por 100 ' + f.basis + ').');
    for (const v of Object.values(m)) if (v !== null && v < 0) return setError('Los valores no pueden ser negativos.');

    const changedMacros = !product || JSON.stringify(product.macros100g) !== JSON.stringify(m);
    const base: Product = product ?? {
      id: `manual:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      barcode: null,
      name,
      brand: null,
      basis: f.basis,
      packageSize: null,
      macros100g: m,
      servingSize: null,
      aisle: f.aisle,
      source: 'manual',
      complete: true,
      learnedAt: new Date().toISOString(),
    };
    props.onSave({
      ...base,
      name,
      brand: f.brand.trim() || null,
      basis: f.basis,
      packageSize: packSize && packSize > 0 ? packSize : null,
      servingSize: opt(f.serving),
      aisle: f.aisle,
      macros100g: m,
      complete: isComplete(m),
      source: changedMacros ? 'manual' : base.source,
    });
  }

  const unit = f.basis;
  const packOk = !!(packSize && packSize > 0);
  const perPack = (v: number | null, digits = 1) => {
    if (v === null || !packOk) return '—';
    const x = (v * packSize!) / 100;
    const k = 10 ** digits;
    return String(Math.round(x * k) / k).replace('.', ',');
  };
  const missing = (k: 'kcal' | 'protein' | 'fat' | 'carbs') => error !== null && macros[k] === null;
  const headers = packOk ? [`por 100 ${unit}`, 'por envase'] : [`por 100 ${unit}`];
  const row = (key: string, label: string, form: keyof Form, value: number | null, extra: { sub?: boolean; digits?: number; core?: 'kcal' | 'protein' | 'fat' | 'carbs' } = {}): LabelRow => ({
    key,
    label,
    sub: extra.sub,
    values: packOk ? ['', perPack(value, extra.digits ?? 1)] : [''],
    input: { testID: `sheet-${key}`, value: f[form] as string, onChange: set(form), invalid: extra.core ? missing(extra.core) : false },
  });
  const rows: LabelRow[] = [
    row('kcal', 'Energía (kcal)', 'kcal', macros.kcal, { digits: 0, core: 'kcal' }),
    row('fat', 'Grasas', 'fat', macros.fat, { core: 'fat' }),
    row('satfat', 'saturadas', 'satFat', macros.saturatedFat, { sub: true }),
    row('carbs', 'Hidratos de carbono', 'carbs', macros.carbs, { core: 'carbs' }),
    row('sugars', 'azúcares', 'sugars', macros.sugars, { sub: true }),
    row('fiber', 'Fibra', 'fiber', macros.fiber),
    row('protein', 'Proteínas', 'protein', macros.protein, { core: 'protein' }),
    row('salt', 'Sal', 'salt', macros.salt, { digits: 2 }),
  ];
  const aisle = AISLES[f.aisle];

  return (
    <Sheet visible={props.visible} onClose={props.onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={st.scroll} keyboardShouldPersistTaps="handled" testID="product-sheet">
          <View style={st.head}>
            <Avatar name={f.name || '?'} size={54} aisle={f.aisle} />
            <View style={st.headText}>
              <Text style={st.headTitle} numberOfLines={2}>
                {f.name || 'Producto'}
              </Text>
              <View style={st.badges}>
                {product ? <Badge label={SOURCE_LABEL[product.source]} tone="info" /> : <Badge label="Sin macros todavía" tone="warn" />}
                {props.stock ? <Badge label={`En despensa: ${stockText(props.stock)}`} tone="ok" /> : null}
              </View>
            </View>
            <Pressable testID="sheet-close" onPress={props.onClose} hitSlop={12} accessibilityLabel="Cerrar" style={st.close}>
              <Icon name="close" color={colors.text} size={20} />
            </Pressable>
          </View>

          {!product && (
            <Card style={st.hintCard}>
              <Text style={st.hint}>
                Esta línea viene de un ticket y no sabemos sus valores nutricionales. Escanea el producto o escríbelos
                en la etiqueta de abajo (los tienes en la tabla del envase).
              </Text>
              {props.onScan ? <Button testID="sheet-scan" label="Escanear el producto" icon="scan" variant="secondary" small onPress={props.onScan} style={st.mt} /> : null}
            </Card>
          )}

          <Field label="Nombre" testID="sheet-name" value={f.name} onChange={setName} placeholder="Ej.: Yogur griego natural" style={st.mtLg} />

          <View style={st.labelWrap}>
            <LabelTable
              title="Información nutricional"
              headers={headers}
              rows={rows}
              testID="sheet-label"
              footer={<Text style={st.labelNote}>Toca un valor para corregirlo. Todo en gramos salvo la energía.</Text>}
            />
          </View>

          <Text style={st.section}>Pasillo</Text>
          <View style={st.wrapRow}>
            {AISLE_ORDER.map((id) => (
              <Chip key={id} testID={`sheet-aisle-${id}`} label={AISLES[id].label} selected={f.aisle === id} color={AISLES[id].color} onPress={() => pickAisle(id)} />
            ))}
          </View>

          <Text style={st.section}>Más datos</Text>
          <Card style={st.gap}>
            <Field label="Marca" testID="sheet-brand" value={f.brand} onChange={set('brand')} placeholder="Opcional" />
            <View>
              <Text style={st.label}>Se mide en</Text>
              <View style={st.seg}>
                <Chip testID="basis-g" label="Sólido (g)" selected={f.basis === 'g'} onPress={() => set('basis')('g')} />
                <Chip testID="basis-ml" label="Líquido (ml)" selected={f.basis === 'ml'} onPress={() => set('basis')('ml')} />
              </View>
            </View>
            <View style={st.two}>
              <Field label={`Envase (${unit})`} testID="sheet-pack" value={f.pack} onChange={set('pack')} numeric placeholder="Ej.: 500" style={st.flex} />
              <Field label={`Ración (${unit})`} testID="sheet-serving" value={f.serving} onChange={set('serving')} numeric placeholder="Ej.: 125" style={st.flex} />
            </View>
          </Card>

          {product?.barcode ? <Text style={st.footnote}>{`Código de barras ${product.barcode}`}</Text> : null}
          {error ? (
            <Text style={st.error} testID="sheet-error">
              {error}
            </Text>
          ) : null}

          <Button testID="sheet-save" label="Guardar" onPress={save} style={st.mtLg} />
          {props.onAddToPantry ? <Button testID="sheet-add-pantry" label="Añadir a la despensa" icon="pantry" variant="secondary" onPress={props.onAddToPantry} style={st.mt} /> : null}
          {props.onDelete ? <Button testID="sheet-delete" label={props.deleteLabel ?? 'Eliminar de la despensa'} icon="trash" variant="danger" onPress={props.onDelete} style={st.mt} /> : null}
          <View style={[st.aisleStripe, { backgroundColor: aisle.color }]} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Sheet>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  testID: string;
  numeric?: boolean;
  placeholder?: string;
  style?: object;
}) {
  return (
    <View style={props.style}>
      <Text style={st.label} numberOfLines={1}>
        {props.label}
      </Text>
      <TextInput
        testID={props.testID}
        style={st.input}
        value={props.value}
        onChangeText={props.onChange}
        keyboardType={props.numeric ? 'decimal-pad' : 'default'}
        placeholder={props.placeholder}
        placeholderTextColor={colors.muted}
        selectTextOnFocus
      />
    </View>
  );
}

const st = themed(() => StyleSheet.create({
  scroll: { padding: space.lg, paddingBottom: space.xxl },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headText: { flex: 1, gap: 6 },
  headTitle: { ...type.title, color: colors.text },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.cardHigh, alignItems: 'center', justifyContent: 'center' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  section: { ...type.section, color: colors.text, marginTop: space.xl, marginBottom: space.sm },
  labelWrap: { marginTop: space.lg },
  labelNote: { ...type.micro, color: colors.muted, marginTop: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  hint: { ...type.small, color: colors.textSecondary },
  hintCard: { marginTop: space.lg, backgroundColor: colors.warnSoft, borderColor: 'transparent' },
  mt: { marginTop: space.md },
  mtLg: { marginTop: space.lg },
  gap: { gap: space.md },
  two: { flexDirection: 'row', gap: space.md },
  flex: { flex: 1 },
  seg: { flexDirection: 'row', gap: space.sm, marginTop: 2 },
  label: { ...type.caption, color: colors.muted, marginBottom: 6 },
  input: { backgroundColor: colors.cardHigh, color: colors.text, borderRadius: radius.md, paddingHorizontal: space.md, minHeight: 48, fontSize: 17 },
  footnote: { ...type.small, color: colors.muted, marginTop: space.lg },
  error: { ...type.bodyStrong, color: colors.danger, marginTop: space.lg },
  aisleStripe: { height: 5, borderRadius: 3, marginTop: space.xl },
}));
