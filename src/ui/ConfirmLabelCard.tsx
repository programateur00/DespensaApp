import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './text';
import type { LabelReadResult } from '../core/labelReader';
import { parseDecimal } from '../core/nutrition';
import type { Basis, Macros100g } from '../core/types';
import { colors, radius, space, type, themed } from './theme';

export interface ConfirmedLabel {
  name: string;
  brand: string | null;
  packageSize: number | null;
  basis: Basis;
  confirmedMacros: Macros100g;
}

interface Props {
  label: LabelReadResult;
  initial: { name: string; brand: string; packageSize: number | null };
  onSave: (value: ConfirmedLabel) => void;
  onCancel: () => void;
}

type MacroKey = keyof Macros100g;

const FIELDS: { key: MacroKey; label: string; required: boolean }[] = [
  { key: 'kcal', label: 'Energía (kcal)', required: true },
  { key: 'protein', label: 'Proteínas (g)', required: true },
  { key: 'fat', label: 'Grasas (g)', required: true },
  { key: 'carbs', label: 'Hidratos de carbono (g)', required: true },
  { key: 'saturatedFat', label: 'de las cuales saturadas (g)', required: false },
  { key: 'sugars', label: 'de los cuales azúcares (g)', required: false },
  { key: 'fiber', label: 'Fibra (g)', required: false },
  { key: 'salt', label: 'Sal (g)', required: false },
];

const toText = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));

const SOURCE_NOTE: Record<LabelReadResult['source'], string> = {
  label_ocr: 'Leído de la foto con el OCR del móvil.',
  label_llm: 'Leído de la foto con IA.',
  manual: 'No se pudo leer la foto: escribe los valores del envase.',
};

/** Tarjeta de confirmación: nada se guarda sin que el usuario revise (o corrija) lo leído. */
export function ConfirmLabelCard({ label, initial, onSave, onCancel }: Props) {
  const [name, setName] = useState(initial.name);
  const [brand, setBrand] = useState(initial.brand);
  const [size, setSize] = useState(initial.packageSize === null ? '' : String(initial.packageSize));
  const [basis, setBasis] = useState<Basis>(label.basis);
  const [values, setValues] = useState<Record<MacroKey, string>>(() => {
    const out = {} as Record<MacroKey, string>;
    for (const f of FIELDS) out[f.key] = toText(label.macros[f.key]);
    return out;
  });

  const parsed = useMemo(() => {
    const macros = {} as Macros100g;
    const invalid = new Set<MacroKey>();
    for (const f of FIELDS) {
      const text = values[f.key];
      const n = parseDecimal(text);
      macros[f.key] = n;
      if (n === null && (f.required || text.trim() !== '')) invalid.add(f.key);
    }
    return { macros, invalid };
  }, [values]);

  const sizeText = size.trim();
  const sizeNumber = sizeText === '' ? null : parseDecimal(sizeText);
  const sizeInvalid = sizeText !== '' && sizeNumber === null;
  const nameOk = name.trim() !== '';
  const canSave = nameOk && parsed.invalid.size === 0 && !sizeInvalid;

  const save = () => {
    if (!canSave) return;
    onSave({
      name: name.trim(),
      brand: brand.trim() === '' ? null : brand.trim(),
      packageSize: sizeNumber,
      basis,
      confirmedMacros: parsed.macros,
    });
  };

  return (
    <View style={styles.wrap} testID="confirm-label-card">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text style={styles.title}>Revisa los valores nutricionales</Text>
        <Text style={styles.note}>{SOURCE_NOTE[label.source]}</Text>
        {label.warnings.map((w) => (
          <Text key={w} style={styles.warning}>{`⚠ ${w}`}</Text>
        ))}

        <Text style={styles.fieldLabel}>Nombre del producto *</Text>
        <TextInput
          testID="input-name"
          style={[styles.input, !nameOk && styles.invalid]}
          value={name}
          onChangeText={setName}
          placeholder="Ej. Galletas María"
          placeholderTextColor={colors.muted}
        />
        <Text style={styles.fieldLabel}>Marca</Text>
        <TextInput
          testID="input-brand"
          style={styles.input}
          value={brand}
          onChangeText={setBrand}
          placeholderTextColor={colors.muted}
        />
        <Text style={styles.fieldLabel}>{`Tamaño del envase (${basis})`}</Text>
        <TextInput
          testID="input-size"
          style={[styles.input, sizeInvalid && styles.invalid]}
          value={size}
          onChangeText={setSize}
          keyboardType="decimal-pad"
          placeholder="Opcional"
          placeholderTextColor={colors.muted}
        />

        <View style={styles.basisRow}>
          <Text style={styles.fieldLabel}>Los valores son por 100</Text>
          <Pressable
            testID="toggle-basis"
            onPress={() => setBasis(basis === 'g' ? 'ml' : 'g')}
            style={styles.basisBtn}
          >
            <Text style={styles.basisText}>{basis}</Text>
          </Pressable>
        </View>

        {FIELDS.map((f) => (
          <View key={f.key}>
            <Text style={styles.fieldLabel}>{f.label + (f.required ? ' *' : '')}</Text>
            <TextInput
              testID={`input-${f.key}`}
              style={[styles.input, parsed.invalid.has(f.key) && styles.invalid]}
              value={values[f.key]}
              onChangeText={(t) => setValues((v) => ({ ...v, [f.key]: t }))}
              keyboardType="decimal-pad"
              placeholderTextColor={colors.muted}
            />
          </View>
        ))}
      </ScrollView>

      <View style={styles.actions}>
        <Pressable testID="cancel" onPress={onCancel} style={[styles.btn, styles.btnGhost]}>
          <Text style={styles.btnGhostText}>Cancelar</Text>
        </Pressable>
        <Pressable
          testID="save"
          onPress={save}
          disabled={!canSave}
          accessibilityState={{ disabled: !canSave }}
          style={[styles.btn, styles.btnPrimary, !canSave && styles.btnDisabled]}
        >
          <Text style={styles.btnPrimaryText}>Guardar producto</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: space.xl },
  title: { ...type.largeTitle, color: colors.text },
  note: { ...type.small, color: colors.muted, marginTop: 6, marginBottom: 6 },
  warning: { ...type.small, color: colors.warn, marginTop: 4 },
  fieldLabel: { ...type.caption, color: colors.muted, marginTop: space.lg, marginBottom: 6 },
  input: {
    backgroundColor: colors.cardHigh,
    borderColor: 'transparent',
    borderWidth: 1.5,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: space.md,
    minHeight: 48,
    fontSize: 16,
  },
  invalid: { borderColor: colors.danger },
  basisRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  basisBtn: {
    marginTop: space.md,
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    paddingVertical: 8,
  },
  basisText: { ...type.section, color: colors.accentText },
  actions: { flexDirection: 'row', gap: space.md, padding: space.lg, backgroundColor: colors.panel, borderTopColor: colors.rule, borderTopWidth: 2 },
  btn: { flex: 1, borderRadius: radius.md, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.text },
  btnGhostText: { ...type.section, color: colors.text },
  btnPrimary: { backgroundColor: colors.accent },
  btnPrimaryText: { ...type.section, color: colors.accentText },
  btnDisabled: { opacity: 0.4 },
}));
