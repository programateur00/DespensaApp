import React, { useEffect, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, View, Linking } from 'react-native';
import {
  ACTIVITY_FACTOR,
  ACTIVITY_HINT,
  ACTIVITY_LABEL,
  Activity,
  Computed,
  Goal,
  GOAL_LABEL,
  Profile,
  Sex,
} from '../core/profile';
import { PRIVACY_URL } from '../config';
import { THEME_LABEL, THEME_MODES, ThemeMode } from '../core/themeMode';
import { Button, Chip, Sheet } from './kit';
import { Text, TextInput } from './text';
import { colors, radius, space, type, themed } from './theme';

const NUMBER_FIELDS = [
  { key: 'age', label: 'Edad', unit: 'años' },
  { key: 'heightCm', label: 'Altura', unit: 'cm' },
  { key: 'weightKg', label: 'Peso', unit: 'kg' },
] as const;
type NumberKey = (typeof NUMBER_FIELDS)[number]['key'];

const toDraft = (p: Profile): Record<NumberKey, string> => ({
  age: p.age === null ? '' : String(p.age),
  heightCm: p.heightCm === null ? '' : String(p.heightCm),
  weightKg: p.weightKg === null ? '' : String(p.weightKg).replace('.', ','),
});

const range = (r: { min: number; max: number }, unit: string) => `${r.min}–${r.max} ${unit}`;

/** Ajustes de la app: modo de color, si se usa despensa y el perfil del que sale el objetivo diario. */
export function SettingsSheet(props: {
  visible: boolean;
  onClose: () => void;
  themeMode: ThemeMode;
  onTheme: (mode: ThemeMode) => void;
  usePantry: boolean;
  onUsePantry: (on: boolean) => void;
  profile: Profile;
  onProfile: (p: Profile) => void;
  /** Objetivo calculado con el perfil (null si faltan datos). */
  computed: Computed | null;
}) {
  const { profile, onProfile, computed } = props;
  // Lo que se escribe se guarda en cuanto es un número; mientras tanto el campo conserva el texto tal cual.
  const [draft, setDraft] = useState<Record<NumberKey, string>>(() => toDraft(profile));
  useEffect(() => {
    if (props.visible) setDraft(toDraft(profile));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir: así no se pisa lo que se está tecleando
  }, [props.visible]);

  function edit(key: NumberKey, text: string) {
    setDraft((d) => ({ ...d, [key]: text }));
    if (text.trim() === '') {
      onProfile({ ...profile, [key]: null });
      return;
    }
    const n = Number(text.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) onProfile({ ...profile, [key]: n });
  }

  const t = computed?.targets;
  return (
    <Sheet visible={props.visible} onClose={props.onClose}>
      <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.82 }} keyboardShouldPersistTaps="handled">
        <View style={s.wrap} testID="settings-sheet">
          <Text style={s.title}>Ajustes</Text>

          <Text style={s.section}>Perfil</Text>
          <Text style={s.hintTop}>Con tus datos calculo cuánto deberías comer al día. Se quedan solo en este móvil.</Text>

          <Text style={s.label}>Sexo</Text>
          <View style={s.row}>
            {([['male', 'Hombre'], ['female', 'Mujer']] as [Sex, string][]).map(([k, label]) => (
              <Chip key={k} testID={`sex-${k}`} label={label} selected={profile.sex === k} onPress={() => onProfile({ ...profile, sex: k })} />
            ))}
          </View>

          {NUMBER_FIELDS.map((f) => (
            <View key={f.key} style={s.fieldRow}>
              <Text style={s.fieldLabel}>{f.label}</Text>
              <TextInput
                testID={`profile-${f.key}`}
                style={s.fieldInput}
                value={draft[f.key]}
                onChangeText={(v) => edit(f.key, v)}
                keyboardType="decimal-pad"
                maxLength={5}
                selectTextOnFocus
              />
              <Text style={s.fieldUnit}>{f.unit}</Text>
            </View>
          ))}

          <Text style={s.label}>Actividad física</Text>
          <View style={s.row}>
            {(Object.keys(ACTIVITY_FACTOR) as Activity[]).map((k) => (
              <Chip key={k} testID={`activity-${k}`} label={ACTIVITY_LABEL[k]} selected={profile.activity === k} onPress={() => onProfile({ ...profile, activity: k })} />
            ))}
          </View>
          <Text style={s.hint}>{ACTIVITY_HINT[profile.activity]}</Text>

          <Text style={s.label}>Objetivo</Text>
          <View style={s.row}>
            {(['lose', 'maintain', 'gain'] as Goal[]).map((k) => (
              <Chip key={k} testID={`goal-${k}`} label={GOAL_LABEL[k]} selected={profile.goal === k} onPress={() => onProfile({ ...profile, goal: k })} />
            ))}
          </View>

          <View style={s.summary} testID="profile-summary">
            <Text style={s.summaryTitle}>Tu objetivo diario</Text>
            {t && computed ? (
              <>
                <Text style={s.summaryLine} testID="summary-kcal">{`Calorías: ${range(t.kcal, 'kcal')}`}</Text>
                <Text style={s.summaryLine} testID="summary-protein">{`Proteínas: ${range(t.protein, 'g')}`}</Text>
                <Text style={s.summaryLine} testID="summary-fat">{`Grasas: ${range(t.fat, 'g')}`}</Text>
                <Text style={s.summaryLine} testID="summary-carbs">{`Hidratos: ${range(t.carbs, 'g')}`}</Text>
                <Text style={s.hint}>{`Tu metabolismo basal ronda las ${computed.bmr} kcal y tu mantenimiento las ${computed.tdee} kcal.`}</Text>
                {computed.raisedToFloor && <Text style={s.hint}>He subido el mínimo para no bajar de tu metabolismo basal.</Text>}
              </>
            ) : (
              <Text style={s.hint} testID="summary-empty">
                Rellena sexo, edad (14-100), altura (120-230 cm) y peso (30-250 kg) para calcularlo. Mientras tanto se usa un objetivo genérico.
              </Text>
            )}
            <Text style={s.hint}>Es una estimación orientativa, no sustituye a un dietista ni a un médico. Ajústala según cómo evolucione tu peso.</Text>
          </View>

          <Text style={s.section}>Despensa</Text>
          <View style={s.row}>
            <Chip testID="pantry-on" label="Con despensa" selected={props.usePantry} onPress={() => props.onUsePantry(true)} />
            <Chip testID="pantry-off" label="Solo escanear" selected={!props.usePantry} onPress={() => props.onUsePantry(false)} />
          </View>
          <Text style={s.hint}>
            {props.usePantry
              ? 'Llevas el stock de lo que tienes en casa y se descuenta cuando registras lo que comes.'
              : 'Sin despensa: escaneas productos, quedan guardados y los usas para registrar lo que comes.'}
          </Text>

          <Text style={s.section}>Tema</Text>
          <View style={s.row}>
            {THEME_MODES.map((m) => (
              <Chip key={m} testID={`theme-${m}`} label={THEME_LABEL[m]} selected={props.themeMode === m} onPress={() => props.onTheme(m)} />
            ))}
          </View>

          <Text style={s.section}>Fuentes</Text>
          <Text style={s.hintTop}>Los datos de productos vienen de Open Food Facts (openfoodfacts.org), con licencia ODbL.</Text>

          <Text style={s.section}>Privacidad</Text>
          <Text style={s.hintTop}>Lo que apuntas se guarda en este móvil. Al buscar un producto se envía su código de barras a Open Food Facts. El dictado usa la voz de tu móvil, que puede enviar el audio a su proveedor. Google ML Kit, que lee códigos y texto, recoge datos técnicos de diagnóstico.</Text>
          <Button testID="btn-privacy" variant="secondary" label="Ver política de privacidad" onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})} />

          <Button testID="settings-close" label="Listo" onPress={props.onClose} style={s.done} />
        </View>
      </ScrollView>
    </Sheet>
  );
}

const s = themed(() =>
  StyleSheet.create({
    wrap: { padding: space.lg, paddingBottom: space.xl },
    title: { ...type.largeTitle, color: colors.text },
    section: { ...type.section, color: colors.text, marginTop: space.xl, marginBottom: space.sm },
    label: { ...type.bodyStrong, color: colors.text, marginTop: space.md, marginBottom: space.sm },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    hint: { ...type.small, color: colors.textSecondary, marginTop: space.sm },
    hintTop: { ...type.small, color: colors.textSecondary, marginBottom: space.xs },
    done: { marginTop: space.xl },
    fieldRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm },
    fieldLabel: { ...type.bodyStrong, color: colors.text, flex: 1 },
    fieldInput: { width: 96, backgroundColor: colors.card, color: colors.text, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 8, fontSize: 16, textAlign: 'right', borderWidth: 1.5, borderColor: colors.rule },
    fieldUnit: { ...type.small, color: colors.muted, width: 40 },
    summary: { marginTop: space.lg, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.rule, backgroundColor: colors.card },
    summaryTitle: { ...type.section, color: colors.text, marginBottom: space.xs },
    summaryLine: { ...type.bodyStrong, color: colors.text, marginTop: 2 },
  }),
);
