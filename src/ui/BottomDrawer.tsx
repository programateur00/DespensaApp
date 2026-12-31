import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { DrawerSnap, nextSnap, snapAfterDrag, snapHeights } from '../core/drawerSnap';
import { Icon } from './icons';
import { Text } from './text';
import { colors, radius, space, type, themed } from './theme';

export type { DrawerSnap };

/**
 * Cajón inferior con tres posiciones (compacto, medio, pantalla completa) que se arrastra desde el asa y se
 * mueve con un muelle. El contenido compacto (`peek`) se ve solo en la posición baja; el resto (`children`) se
 * funde al subir. `hidden` lo esconde del todo (p. ej. mientras se fotografía una tabla).
 */
export function BottomDrawer(props: {
  total: number;
  peekHeight: number;
  snap: DrawerSnap;
  onSnap: (s: DrawerSnap) => void;
  hidden?: boolean;
  peek: React.ReactNode;
  count: number;
  children: React.ReactNode;
  testID?: string;
}) {
  const { total, peekHeight, snap, onSnap, hidden } = props;
  const heights = useMemo(() => snapHeights(total, peekHeight), [total, peekHeight]);
  const target = hidden ? 0 : heights[snap];
  const h = useRef(new Animated.Value(target)).current;
  const startH = useRef(target);
  const heightsRef = useRef(heights);
  heightsRef.current = heights;
  const onSnapRef = useRef(onSnap);
  onSnapRef.current = onSnap;

  // Cada cambio de posición (botón, arrastre o cambio de tamaño) se anima con un muelle suave.
  useEffect(() => {
    const anim = Animated.spring(h, { toValue: target, useNativeDriver: false, damping: 22, stiffness: 210, mass: 0.9, overshootClamping: false });
    anim.start();
    return () => anim.stop();
  }, [h, target]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          h.stopAnimation((v) => {
            startH.current = v;
          });
        },
        onPanResponderMove: (_e, g) => {
          const hs = heightsRef.current;
          h.setValue(Math.max(hs.peek, Math.min(hs.full, startH.current - g.dy)));
        },
        onPanResponderRelease: (_e, g) => {
          const hs = heightsRef.current;
          const cur = Math.max(hs.peek, Math.min(hs.full, startH.current - g.dy));
          const next = snapAfterDrag(cur, g.vy, hs);
          onSnapRef.current(next);
          // Si ya estaba en esa posición el efecto no se dispara: se devuelve el cajón a mano.
          Animated.spring(h, { toValue: hs[next], useNativeDriver: false, damping: 22, stiffness: 210, mass: 0.9 }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(h, { toValue: heightsRef.current[snap], useNativeDriver: false }).start();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- h es estable; snap solo se usa al cancelar el gesto
    [h],
  );

  const range = Math.max(1, heights.half - heights.peek);
  const peekOpacity = h.interpolate({ inputRange: [heights.peek, heights.peek + range * 0.5], outputRange: [1, 0], extrapolate: 'clamp' });
  const bodyOpacity = h.interpolate({ inputRange: [heights.peek + range * 0.25, heights.peek + range * 0.9], outputRange: [0, 1], extrapolate: 'clamp' });
  const corner = h.interpolate({ inputRange: [heights.full - 40, heights.full], outputRange: [radius.xl, 0], extrapolate: 'clamp' });
  const label = snap === 'peek' ? `Ver la lista (${props.count})` : snap === 'half' ? 'Ampliar la lista' : 'Volver a la cámara';

  return (
    <Animated.View
      testID={props.testID}
      style={[styles.drawer, { height: h, borderTopLeftRadius: corner, borderTopRightRadius: corner }]}
      pointerEvents={hidden ? 'none' : 'auto'}
    >
      <View style={styles.handle} {...pan.panHandlers}>
        <Pressable
          testID="btn-list-toggle"
          style={styles.handleBtn}
          onPress={() => onSnap(nextSnap(snap))}
          accessibilityLabel={label}
          accessibilityRole="button"
        >
          <View style={styles.grab} />
          <View style={styles.handleRow}>
            <Icon name={snap === 'full' ? 'chevron-down' : 'chevron-up'} color={colors.text} size={18} />
            <Text style={styles.handleText}>{label}</Text>
          </View>
        </Pressable>
      </View>

      <View style={styles.stack}>
        <Animated.View style={[styles.layer, { opacity: bodyOpacity }]} pointerEvents={snap === 'peek' ? 'none' : 'auto'}>
          {props.children}
        </Animated.View>
        <Animated.View style={[styles.peek, { opacity: peekOpacity }]} pointerEvents={snap === 'peek' ? 'auto' : 'none'}>
          {props.peek}
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  drawer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg,
    overflow: 'hidden',
    elevation: 18,
  },
  handle: { alignItems: 'stretch' },
  handleBtn: { alignItems: 'center', paddingTop: 8, paddingBottom: 2 },
  grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 2 },
  handleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 4 },
  handleText: { ...type.section, color: colors.text },
  stack: { flex: 1 },
  layer: { ...StyleSheet.absoluteFill },
  peek: { ...StyleSheet.absoluteFill },
}));
