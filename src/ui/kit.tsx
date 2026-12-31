import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Modal, PanResponder, Pressable, StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import { AISLES, AisleId, aisleOf } from '../core/aisle';
import type { MealTotals } from '../core/foodMatch';
import type { Range } from '../core/profile';
import { Icon, IconName } from './icons';
import { Text, TextInput } from './text';
import { colors, radius, space, type, themed } from './theme';

/** Piezas comunes de la interfaz, para que todas las pantallas se vean como una sola app. */

export function ScreenHeader(props: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <View style={s.header}>
      <View style={s.headerText}>
        <Text style={s.headerTitle} numberOfLines={1}>
          {props.title}
        </Text>
        {props.subtitle ? (
          <Text style={s.headerSub} numberOfLines={1}>
            {props.subtitle}
          </Text>
        ) : null}
      </View>
      {props.right}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** Subrayado de rotulador amarillo detrás de lo más importante (un solo sitio por pantalla). */
export function Marker({ children, style, size = 'big' }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; size?: 'big' | 'small' }) {
  return (
    <View style={[s.markerWrap, style]}>
      <View style={[s.markerSwash, size === 'small' && s.markerSwashSmall]} />
      {children}
    </View>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button(props: {
  label: string;
  onPress: () => void;
  testID?: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  small?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const v = props.variant ?? 'primary';
  const fg = v === 'primary' ? colors.accentText : v === 'danger' ? colors.danger : v === 'ghost' ? colors.textSecondary : colors.text;
  return (
    <Pressable
      testID={props.testID}
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        s.btn,
        props.small && s.btnSmall,
        v === 'primary' && s.btnPrimary,
        v === 'secondary' && s.btnSecondary,
        v === 'danger' && s.btnDanger,
        v === 'ghost' && s.btnGhost,
        props.disabled && s.disabled,
        pressed && s.pressed,
        props.style,
      ]}
    >
      {props.icon ? <Icon name={props.icon} color={fg} size={props.small ? 16 : 20} /> : null}
      <Text style={[props.small ? s.btnTextSmall : s.btnText, { color: fg }]} numberOfLines={1}>
        {props.label}
      </Text>
    </Pressable>
  );
}

export function Chip(props: { label: string; onPress?: () => void; testID?: string; tone?: 'neutral' | 'primary' | 'warn'; selected?: boolean; color?: string }) {
  const tone = props.selected ? 'primary' : (props.tone ?? 'neutral');
  const tint = props.color;
  return (
    <Pressable
      testID={props.testID}
      onPress={props.onPress}
      accessibilityState={{ selected: !!props.selected }}
      style={({ pressed }) => [
        s.chip,
        tone === 'primary' && s.chipPrimary,
        tone === 'primary' && tint ? { backgroundColor: tint, borderColor: tint } : null,
        tone === 'warn' && s.chipWarn,
        pressed && s.pressed,
      ]}
    >
      <Text
        style={[s.chipText, tone === 'primary' && { color: tint ? colors.onAisle : colors.accentText }, tone === 'warn' && { color: colors.warn }]}
        numberOfLines={1}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info' }) {
  const bg = { neutral: colors.cardHigh, ok: colors.okSoft, warn: colors.warnSoft, danger: colors.dangerSoft, info: colors.infoSoft }[tone];
  const fg = { neutral: colors.textSecondary, ok: colors.ok, warn: colors.warn, danger: colors.danger, info: colors.info }[tone];
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Cartel de pasillo: cuadrado del color del pasillo con la inicial del producto. */
export function Avatar({ name, size = 44, aisle }: { name: string; size?: number; aisle?: AisleId }) {
  const letter = (name.trim()[0] ?? '?').toUpperCase();
  const meta = AISLES[aisle ?? aisleOf(name)];
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size * 0.22, backgroundColor: meta.color }]}>
      {/* eslint-disable-next-line react-native/no-inline-styles -- el tamaño depende del cartel */}
      <Text style={{ fontFamily: 'display', color: colors.onAisle, fontSize: size * 0.56, fontWeight: '800', lineHeight: size * 0.66 }}>{letter}</Text>
    </View>
  );
}

/** Cabecera de un pasillo en la lista: punto de color, nombre y cuántos hay. */
export function AisleHeader({ aisle, count }: { aisle: AisleId; count: number }) {
  const meta = AISLES[aisle];
  return (
    <View style={s.aisleHeader} testID={`aisle-${aisle}`}>
      <View style={[s.aisleDot, { backgroundColor: meta.color }]} />
      <Text style={s.aisleName}>{meta.label}</Text>
      <View style={s.aisleLine} />
      <Text style={[s.aisleCount, { color: meta.color }]}>{count}</Text>
    </View>
  );
}

export function EmptyState(props: { icon: IconName; title: string; text: string; testID?: string }) {
  return (
    <View style={s.empty} testID={props.testID}>
      <View style={s.emptyIcon}>
        <Icon name={props.icon} color={colors.accentText} size={30} />
      </View>
      <Text style={s.emptyTitle}>{props.title}</Text>
      <Text style={s.emptyText}>{props.text}</Text>
    </View>
  );
}

/** Aviso inferior con acción (p. ej. "Deshacer"). */
export function UndoBar(props: { label: string; action: string; onAction: () => void; testID?: string; actionTestID?: string }) {
  return (
    <View style={s.undoBar} testID={props.testID}>
      <Text style={s.undoText} numberOfLines={2}>
        {props.label}
      </Text>
      <Pressable testID={props.actionTestID} onPress={props.onAction} hitSlop={10}>
        <Text style={s.undoAction}>{props.action}</Text>
      </Pressable>
    </View>
  );
}

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** kcal + tres macros. Los macros van en tinta, con una muestra de su tono en la barra de reparto. */
export function MacroRow({ macros, compact }: { macros: MealTotals; compact?: boolean }) {
  return (
    <View style={s.macroRow}>
      <MacroCell value={String(Math.round(macros.kcal))} label="kcal" compact={compact} />
      <MacroCell value={`${fmt(macros.protein)} g`} label="Proteínas" swatch={colors.protein} compact={compact} />
      <MacroCell value={`${fmt(macros.fat)} g`} label="Grasas" swatch={colors.fat} compact={compact} />
      <MacroCell value={`${fmt(macros.carbs)} g`} label="Hidratos" swatch={colors.carbs} compact={compact} />
    </View>
  );
}

function MacroCell(props: { value: string; label: string; compact?: boolean; swatch?: string }) {
  return (
    <View style={s.macroCell}>
      <Text style={props.compact ? s.macroValueSmall : s.macroValue} numberOfLines={1}>
        {props.value}
      </Text>
      <View style={s.macroLabelRow}>
        {props.swatch ? <View style={[s.swatch, { backgroundColor: props.swatch }]} /> : null}
        <Text style={s.macroLabel} numberOfLines={1}>
          {props.label}
        </Text>
      </View>
    </View>
  );
}

/** Barra con el reparto de calorías entre proteínas, grasas e hidratos. */
export function MacroSplitBar({ macros, height = 8 }: { macros: MealTotals; height?: number }) {
  const p = macros.protein * 4;
  const c = macros.carbs * 4;
  const f = macros.fat * 9;
  const total = p + c + f;
  if (total <= 0) return <View style={[s.splitBar, { height, backgroundColor: colors.cardHigh }]} />;
  return (
    <View style={[s.splitBar, { height }]}>
      <View style={{ flex: p, backgroundColor: colors.protein }} />
      <View style={{ flex: f, backgroundColor: colors.fat }} />
      <View style={{ flex: c, backgroundColor: colors.carbs }} />
    </View>
  );
}

/**
 * Barra hacia el objetivo del día, que es una franja (mínimo-máximo) marcada con dos rayitas. La barra se pone verde al
 * entrar en la franja y roja al pasarse del máximo. `pending` es lo ya analizado pero sin registrar: extensión suave.
 */
/** `barId` es el testID de la barra (no se llama `testID` para que identifique a la barra pintada y no a este componente). */
export function GoalBar({ value, goal, pending = 0, height = 10, barId }: { value: number; goal: Range; pending?: number; height?: number; barId?: string }) {
  const scale = Math.max(1, goal.max * 1.2);
  const clamp = (n: number) => Math.max(0, Math.min(1, n / scale));
  const fill = clamp(value);
  const ghost = clamp(value + pending);
  const state = value > goal.max ? 'over' : value >= goal.min ? 'in' : 'under';
  const fillAnim = useRef(new Animated.Value(fill)).current;
  const ghostAnim = useRef(new Animated.Value(ghost)).current;
  useEffect(() => {
    const cfg = { duration: 450, useNativeDriver: false } as const;
    Animated.timing(fillAnim, { toValue: fill, ...cfg }).start();
    Animated.timing(ghostAnim, { toValue: ghost, ...cfg }).start();
  }, [fill, ghost, fillAnim, ghostAnim]);
  const pct = (a: Animated.Value) => a.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const at = (n: number) => `${Math.max(0, Math.min(100, (n / scale) * 100))}%` as `${number}%`;
  return (
    <View
      style={[s.goalTrack, { height, borderRadius: height / 2 }]}
      testID={barId}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: Math.round(goal.max), now: Math.round(value) }}
    >
      <View style={[s.goalBand, { left: at(goal.min), width: at(goal.max - goal.min) }]} />
      <Animated.View style={[s.goalGhost, { width: pct(ghostAnim) }]} />
      <Animated.View style={[s.goalFill, { width: pct(fillAnim) }, state === 'in' && s.goalIn, state === 'over' && s.goalOver]} />
      <View style={[s.goalTick, { left: at(goal.min) }]} />
      <View style={[s.goalTick, { left: at(goal.max) }]} />
    </View>
  );
}

/** Barra de objetivo con su estado (falta, dentro, te pasas) y la franja objetivo al lado. */
export function GoalMeter({ value, goal, pending = 0, unit, height = 10, testID }: { value: number; goal: Range; pending?: number; unit: string; height?: number; testID?: string }) {
  const state = value > goal.max ? 'over' : value >= goal.min ? 'in' : 'under';
  const text =
    state === 'under' ? `Faltan ${Math.round(goal.min - value)} ${unit}` : state === 'in' ? 'En tu objetivo' : `Te pasas ${Math.round(value - goal.max)} ${unit}`;
  return (
    <View style={s.goalMeter} testID={testID}>
      <GoalBar value={value} goal={goal} pending={pending} height={height} barId={testID ? `${testID}-bar` : undefined} />
      <View style={s.goalCaptionRow}>
        <Text style={[s.goalCaption, state === 'in' && s.goalCaptionIn, state === 'over' && s.goalCaptionOver]} numberOfLines={1} testID={testID ? `${testID}-left` : undefined}>
          {text}
        </Text>
        <Text style={s.goalCaption} numberOfLines={1}>{`${Math.round(goal.min)}–${Math.round(goal.max)} ${unit}`}</Text>
      </View>
    </View>
  );
}

/** Texto, línea de puntos y valor: así se leen los tickets. */
export function Leader(props: { label: string; value: string; testID?: string; labelStyle?: StyleProp<TextStyle>; valueStyle?: StyleProp<TextStyle> }) {
  return (
    <View style={s.leader} testID={props.testID}>
      <Text style={[s.leaderLabel, props.labelStyle]} numberOfLines={1}>
        {props.label}
      </Text>
      <Text style={s.leaderDots} numberOfLines={1} ellipsizeMode="clip">
        {'.'.repeat(120)}
      </Text>
      <Text style={[s.leaderValue, props.valueStyle]} numberOfLines={1}>
        {props.value}
      </Text>
    </View>
  );
}

/** Papel de ticket con los bordes en pico arriba y abajo. */
export function Receipt({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View style={style} testID={testID}>
      <Scallop position="top" />
      <View style={s.receiptBody}>{children}</View>
      <Scallop position="bottom" />
    </View>
  );
}

const SCALLOPS = Array.from({ length: 28 }, (_, i) => i);

function Scallop({ position }: { position: 'top' | 'bottom' }) {
  return (
    <View style={s.scallop} pointerEvents="none">
      {SCALLOPS.map((i) => (
        <View key={i} style={[s.scallopDot, position === 'top' ? s.scallopTop : s.scallopBottom]} />
      ))}
    </View>
  );
}

export interface LabelRow {
  key: string;
  label: string;
  /** Un valor por columna. */
  values: string[];
  /** Fila secundaria ("de las cuales…"), con sangría. */
  sub?: boolean;
  testID?: string;
  /** Contenido bajo la fila (p. ej. la barra hacia el objetivo del día). */
  below?: React.ReactNode;
  /** Si se da, la primera columna es un campo editable (la etiqueta sirve de formulario). */
  input?: { testID: string; value: string; onChange: (v: string) => void; invalid?: boolean };
}

/**
 * Tabla nutricional como la del envase: marco de tinta, título, regla gruesa y filas con regla fina.
 * Es la pieza central de la app: el resumen del día y la ficha de cada producto se leen igual.
 */
export function LabelTable(props: {
  title: string;
  headers: string[];
  rows: LabelRow[];
  testID?: string;
  hero?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <View style={s.label} testID={props.testID}>
      <Text style={s.labelTitle} numberOfLines={1}>
        {props.title}
      </Text>
      {props.headers.length > 0 && (
        <View style={s.labelHead}>
          {props.headers.map((h) => (
            <Text key={h} style={s.labelColHead} numberOfLines={1}>
              {h}
            </Text>
          ))}
        </View>
      )}
      <View style={s.labelThick} />
      {props.hero}
      {props.rows.map((r, i) => (
        <View key={r.key} testID={r.testID} style={(i > 0 || !!props.hero) && s.labelRowRule}>
         <View style={s.labelRow}>
          <Text style={[s.labelRowText, r.sub && s.labelRowSub]} numberOfLines={1}>
            {r.label}
          </Text>
          <View style={s.labelCols}>
            {r.values.map((v, j) =>
              j === 0 && r.input ? (
                <TextInput
                  key={j}
                  testID={r.input.testID}
                  style={[s.labelInput, r.input.invalid && s.labelInputBad]}
                  value={r.input.value}
                  onChangeText={r.input.onChange}
                  keyboardType="decimal-pad"
                  placeholder="—"
                  placeholderTextColor={colors.muted}
                  selectTextOnFocus
                />
              ) : (
                <Text key={j} style={[s.labelValue, r.sub && s.labelValueSub]} numberOfLines={1}>
                  {v}
                </Text>
              ),
            )}
          </View>
         </View>
         {r.below ? <View style={s.labelBelow}>{r.below}</View> : null}
        </View>
      ))}
      {props.footer}
    </View>
  );
}

/** Ventana que sube desde abajo, para fichas y formularios. */
/**
 * Hoja inferior: el fondo se oscurece con un fundido y la hoja sube con un muelle; se cierra tocando fuera o
 * arrastrando el asa hacia abajo (baja con animación antes de desaparecer).
 */
export function Sheet(props: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const { visible, onClose } = props;
  const [mounted, setMounted] = useState(visible);
  const enter = useRef(new Animated.Value(visible ? 1 : 0)).current; // 0 = fuera, 1 = dentro
  const drag = useRef(new Animated.Value(0)).current; // píxeles arrastrados hacia abajo
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      drag.setValue(0);
      Animated.spring(enter, { toValue: 1, useNativeDriver: true, damping: 24, stiffness: 240, mass: 0.9 }).start();
    } else {
      Animated.timing(enter, { toValue: 0, duration: 170, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, enter, drag]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 90 || g.vy > 0.8) onCloseRef.current();
          else Animated.spring(drag, { toValue: 0, useNativeDriver: true, damping: 20, stiffness: 260 }).start();
        },
        onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [drag],
  );

  const offscreen = Dimensions.get('window').height * 0.6;
  const translateY = Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [offscreen, 0] }), drag);
  const dim = Animated.multiply(enter, drag.interpolate({ inputRange: [0, 300], outputRange: [1, 0.35], extrapolate: 'clamp' }));

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.sheetBackdrop}>
        <Animated.View style={[StyleSheet.absoluteFill, s.sheetDim, { opacity: dim }]} pointerEvents="none" />
        <Pressable style={s.sheetDismiss} onPress={onClose} accessibilityLabel="Cerrar" />
        <Animated.View style={[s.sheet, { transform: [{ translateY }] }]}>
          <View style={s.sheetHandle} {...pan.panHandlers}>
            <View style={s.sheetGrab} />
          </View>
          {props.children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const COL_W = 72;

const s = themed(() => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md, gap: space.md },
  headerText: { flex: 1 },
  headerTitle: { ...type.largeTitle, color: colors.text },
  headerSub: { ...type.small, color: colors.muted, marginTop: 2 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: colors.border },
  markerWrap: { alignSelf: 'flex-start', justifyContent: 'center' },
  markerSwash: { position: 'absolute', left: -6, right: -6, bottom: 3, height: '46%', backgroundColor: colors.marker, borderRadius: 3, transform: [{ rotate: '-1.4deg' }] },
  markerSwashSmall: { height: '40%', bottom: 1, left: -3, right: -3 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 0, gap: space.sm, minHeight: 52, borderRadius: radius.md, paddingHorizontal: space.lg, backgroundColor: colors.cardHigh },
  btnSmall: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.sm },
  btnPrimary: { backgroundColor: colors.accent },
  btnSecondary: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.text },
  btnGhost: { backgroundColor: 'transparent' },
  btnDanger: { backgroundColor: colors.dangerSoft },
  btnText: { ...type.section, fontSize: 19 },
  btnTextSmall: { ...type.section, fontSize: 16 },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 36, justifyContent: 'center', maxWidth: '100%', borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card },
  chipPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipWarn: { backgroundColor: colors.warnSoft, borderColor: 'transparent' },
  chipText: { ...type.small, color: colors.text, fontWeight: '600' },
  badge: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 3 },
  badgeText: { ...type.micro },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  aisleHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.lg, paddingBottom: space.sm },
  aisleDot: { width: 10, height: 10, borderRadius: 3 },
  aisleName: { ...type.section, color: colors.text },
  aisleLine: { flex: 1, height: 1, backgroundColor: colors.border },
  aisleCount: { ...type.section },
  empty: { alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.xl, gap: space.sm },
  emptyIcon: { width: 68, height: 68, borderRadius: 18, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm, transform: [{ rotate: '-4deg' }] },
  emptyTitle: { ...type.title, color: colors.text, textAlign: 'center' },
  emptyText: { ...type.body, color: colors.textSecondary, textAlign: 'center' },
  undoBar: { position: 'absolute', left: space.md, right: space.md, bottom: space.md, backgroundColor: colors.toast, borderRadius: radius.md, paddingVertical: space.md, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  undoText: { ...type.body, color: colors.onDark, flex: 1 },
  undoAction: { ...type.section, color: colors.accent },
  macroRow: { flexDirection: 'row' },
  macroCell: { flex: 1, alignItems: 'center' },
  macroValue: { ...type.title, color: colors.text },
  macroValueSmall: { ...type.number, color: colors.text },
  macroLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 },
  swatch: { width: 7, height: 7, borderRadius: 2 },
  macroLabel: { ...type.micro, color: colors.muted },
  splitBar: { flexDirection: 'row', borderRadius: 2, overflow: 'hidden', backgroundColor: colors.cardHigh },
  leader: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  leaderLabel: { ...type.body, color: colors.text, flexShrink: 1 },
  leaderDots: { flex: 1, minWidth: 8, color: colors.muted, fontSize: 14, lineHeight: 17, letterSpacing: 2 },
  leaderValue: { ...type.number, color: colors.text, flexShrink: 0 },
  receiptBody: { backgroundColor: colors.panel, paddingHorizontal: space.lg, paddingVertical: space.md },
  scallop: { flexDirection: 'row', justifyContent: 'space-between', height: 7, overflow: 'hidden', backgroundColor: colors.panel, paddingHorizontal: 2 },
  scallopDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.bg },
  scallopTop: { marginTop: -6 },
  scallopBottom: { marginTop: 2 },
  label: { borderWidth: 2, borderColor: colors.rule, borderRadius: 4, backgroundColor: colors.panel, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.sm },
  labelHead: { flexDirection: 'row', justifyContent: 'flex-end', paddingBottom: 4, minHeight: 18 },
  labelTitle: { ...type.title, color: colors.text, paddingBottom: 2 },
  labelCols: { flexDirection: 'row' },
  labelColHead: { ...type.micro, color: colors.muted, width: COL_W, textAlign: 'right' },
  labelThick: { height: 6, backgroundColor: colors.rule },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 34, gap: space.sm },
  labelBelow: { paddingBottom: space.sm },
  goalTrack: { backgroundColor: colors.cardHigh, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  goalGhost: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.accentSoft },
  goalFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.accent },
  goalIn: { backgroundColor: colors.ok },
  goalOver: { backgroundColor: colors.danger },
  goalBand: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.okSoft },
  goalTick: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: colors.text, opacity: 0.5 },
  goalMeter: { gap: 3 },
  goalCaptionRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  goalCaption: { ...type.micro, color: colors.muted },
  goalCaptionIn: { color: colors.ok, fontWeight: '700' },
  goalCaptionOver: { color: colors.danger, fontWeight: '700' },
  labelRowRule: { borderTopWidth: 1, borderTopColor: colors.border },
  labelRowText: { ...type.bodyStrong, color: colors.text, flexShrink: 1 },
  labelRowSub: { ...type.small, fontWeight: '500', color: colors.textSecondary, paddingLeft: space.lg },
  labelValue: { ...type.number, color: colors.text, width: COL_W, textAlign: 'right', lineHeight: 32 },
  labelValueSub: { fontWeight: '600', color: colors.textSecondary },
  labelInput: { ...type.number, width: COL_W - 8, marginLeft: 8, height: 32, paddingVertical: 0, paddingHorizontal: 8, textAlign: 'right', color: colors.text, backgroundColor: colors.cardHigh, borderRadius: 4 },
  labelInputBad: { backgroundColor: colors.dangerSoft, borderWidth: 1.5, borderColor: colors.danger },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end' },
  sheetDim: { backgroundColor: colors.overlay },
  sheetHandle: { paddingTop: 2, paddingBottom: 2 },
  sheetDismiss: { flex: 1 },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '93%', paddingTop: space.sm },
  sheetGrab: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: space.sm },
}));
