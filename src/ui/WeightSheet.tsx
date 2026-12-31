import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, LayoutChangeEvent, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './text';
import { Button, Chip, Sheet } from './kit';
import { clamp, formatValue, parseTyped, RulerConfig, rulerConfig, RulerUnit, Tick, ticksAround, valueAfterDrag } from '../core/ruler';
import { colors, space, type, themed } from './theme';

/**
 * Poner una cantidad sin escribir: una regla que ocupa todo el ancho del móvil y se desliza a izquierda y derecha
 * (con inercia, como un dial). Debajo, atajos de un toque y ajuste fino de ±1. El número grande también se puede tocar
 * para escribirlo. Cada cambio se avisa al instante con `onChange`: no hay que confirmar nada, solo cerrar.
 */
export function WeightSheet(props: {
  visible: boolean;
  title: string;
  subtitle?: string;
  unit: RulerUnit;
  value: number;
  onChange: (value: number) => void;
  onClose: () => void;
  /** Texto del botón de cierre ("Listo", "Añadir"…). */
  doneLabel?: string;
  /** Lo que hace el botón de cierre. Sin él, solo cierra. Cerrar tocando fuera o arrastrando nunca lo ejecuta. */
  onDone?: () => void;
  /** Una salida extra (p. ej. pasar de unidades a gramos). */
  alt?: { label: string; onPress: () => void };
  testID?: string;
}) {
  const { visible, title, subtitle, unit, value, onChange, onClose, doneLabel = 'Listo', onDone, alt, testID = 'weight-sheet' } = props;
  const cfg = useMemo(() => rulerConfig(unit), [unit]);
  const [typing, setTyping] = useState<string | null>(null);
  /** El valor que había al empezar a teclear: es el que queda si se borra todo. */
  const beforeTyping = useRef(value);

  useEffect(() => {
    if (!visible) setTyping(null);
  }, [visible]);

  const startTyping = () => {
    beforeTyping.current = value;
    setTyping(String(value).replace('.', ','));
  };
  // Se avisa con cada tecla: si se pulsa «Listo» sin dar a Intro, lo escrito no se pierde.
  const typed = (next: string) => {
    setTyping(next);
    onChange(parseTyped(next, cfg) ?? beforeTyping.current);
  };
  const commitTyped = () => setTyping(null);
  const pick = (v: number) => {
    setTyping(null); // el campo no se queda enseñando un número que ya no es
    onChange(v);
  };
  const nudge = (d: number) => pick(clamp(Math.round((value + d) * 100) / 100, cfg.min, cfg.max));

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={s.body} testID={testID}>
        <Text style={s.title} numberOfLines={2}>{title}</Text>
        {subtitle ? <Text style={s.subtitle} numberOfLines={2}>{subtitle}</Text> : null}

        {typing === null ? (
          <Pressable testID={`${testID}-value`} onPress={startTyping} accessibilityLabel="Escribir la cantidad">
            <Text style={s.value}>{formatValue(value, unit)}</Text>
          </Pressable>
        ) : (
          <TextInput
            testID={`${testID}-input`}
            style={s.valueInput}
            value={typing}
            onChangeText={typed}
            onSubmitEditing={commitTyped}
            onEndEditing={commitTyped}
            keyboardType="decimal-pad"
            autoFocus
            selectTextOnFocus
          />
        )}
        <Text style={s.hint}>{typing === null ? 'Desliza la regla a izquierda o derecha. Toca el número para escribirlo.' : 'Escribe la cantidad.'}</Text>
      </View>

      <Ruler value={value} onChange={pick} cfg={cfg} testID={`${testID}-ruler`} />

      <View style={s.body}>
        <View style={s.row}>
          {cfg.nudges.map((d) => (
            <Chip key={d} testID={`${testID}-nudge${d}`} label={d > 0 ? `+${d}` : `−${-d}`} onPress={() => nudge(d)} />
          ))}
        </View>
        <View style={s.row}>
          {cfg.presets.map((p) => (
            <Chip key={p} testID={`${testID}-preset${p}`} label={String(p)} selected={value === p} onPress={() => pick(p)} />
          ))}
        </View>
        {alt && <Chip testID={`${testID}-alt`} label={alt.label} onPress={alt.onPress} />}
        <Button testID={`${testID}-done`} label={doneLabel} onPress={onDone ?? onClose} />
      </View>
    </Sheet>
  );
}

const RULER_HEIGHT = 96;

/** La regla en sí: sigue al dedo y, al soltar, sigue un poco más con inercia. */
function Ruler(props: { value: number; onChange: (v: number) => void; cfg: RulerConfig; testID: string }) {
  const { value, onChange, cfg } = props;
  const [width, setWidth] = useState(Dimensions.get('window').width);

  // Lo que necesita el gesto, siempre al día sin recrearlo.
  const live = useRef({ value, onChange, cfg });
  live.current = { value, onChange, cfg };
  const start = useRef(0);
  const frame = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);

  const stop = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };
  useEffect(() => stop, []);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 3 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false, // el scroll de la pantalla no se la puede quitar
        onPanResponderGrant: () => {
          stop();
          start.current = live.current.value;
        },
        onPanResponderMove: (_e, g) => {
          const next = valueAfterDrag(start.current, g.dx, live.current.cfg);
          if (next !== live.current.value) live.current.onChange(next);
        },
        onPanResponderRelease: (_e, g) => {
          // inercia: la velocidad (px/ms) pasa a unidades por fotograma y se va frenando
          let v = -(g.vx * 16) / live.current.cfg.pxPerUnit;
          let pos = live.current.value;
          const step = () => {
            v *= 0.94;
            if (Math.abs(v) < 0.04) {
              frame.current = null;
              return;
            }
            pos = clamp(pos + v, live.current.cfg.min, live.current.cfg.max);
            const snapped = Math.round(pos / live.current.cfg.step) * live.current.cfg.step;
            if (snapped !== live.current.value) live.current.onChange(snapped);
            frame.current = requestAnimationFrame(step);
          };
          if (Math.abs(v) >= 0.4) frame.current = requestAnimationFrame(step);
        },
      }),
    [],
  );

  const ticks = useMemo(() => ticksAround(value, width, cfg), [value, width, cfg]);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <View style={s.ruler} onLayout={onLayout} testID={props.testID} {...pan.panHandlers}>
      {ticks.map((t) => (
        <TickMark key={t.value} tick={t} />
      ))}
      <View style={s.marker} pointerEvents="none" />
    </View>
  );
}

function TickMark({ tick }: { tick: Tick }) {
  return (
    <View style={[s.tickBox, { left: tick.x - 20 }]} pointerEvents="none">
      {tick.label !== null && <Text style={s.tickLabel}>{tick.label}</Text>}
      <View style={[s.tick, tick.major ? s.tickMajor : s.tickMinor]} />
    </View>
  );
}

const s = themed(() =>
  StyleSheet.create({
    body: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm },
    title: { ...type.section, color: colors.text, textAlign: 'center' },
    subtitle: { ...type.small, color: colors.muted, textAlign: 'center' },
    value: { ...type.hero, color: colors.text, textAlign: 'center', paddingTop: space.sm },
    valueInput: { ...type.hero, color: colors.text, textAlign: 'center', backgroundColor: colors.cardHigh, borderRadius: 14, minHeight: 72 },
    hint: { ...type.small, color: colors.muted, textAlign: 'center' },
    ruler: { height: RULER_HEIGHT, width: '100%', backgroundColor: colors.cardHigh, overflow: 'hidden', marginVertical: space.sm },
    marker: { position: 'absolute', left: '50%', marginLeft: -2, top: 0, bottom: 0, width: 4, backgroundColor: colors.accent, borderRadius: 2 },
    tickBox: { position: 'absolute', bottom: 8, width: 40, alignItems: 'center' },
    tick: { width: 2, backgroundColor: colors.text, borderRadius: 1 },
    tickMajor: { height: 38 },
    tickMinor: { height: 20, opacity: 0.45 },
    tickLabel: { ...type.caption, color: colors.textSecondary, marginBottom: 2 },
    row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  }),
);
