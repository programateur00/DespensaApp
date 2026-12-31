/* eslint-disable react-native/no-inline-styles -- los iconos se dibujan con medidas calculadas */
import React from 'react';
import { View } from 'react-native';

/**
 * Iconos dibujados con vistas (sin librerías nativas, así no cambia el APK ni hay que recompilar nada pesado).
 * Todos son de línea, del color que se les pase.
 */
export type IconName = 'pantry' | 'ticket' | 'eat' | 'scan' | 'trash' | 'search' | 'check' | 'close' | 'edit' | 'mic' | 'products' | 'recipe' | 'chevron-up' | 'chevron-down';

export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  const u = size / 24; // todo se dibuja en una rejilla de 24
  const box = { width: size, height: size, alignItems: 'center' as const, justifyContent: 'center' as const };
  const line = (w: number, h: number, extra: object = {}) => ({ width: w * u, height: h * u, backgroundColor: color, borderRadius: h * u, ...extra });
  const outline = (w: number, h: number, r: number, bw = 2) => ({
    width: w * u, height: h * u, borderRadius: r * u, borderWidth: bw * u, borderColor: color,
  });

  switch (name) {
    case 'pantry':
      return (
        <View style={box}>
          <View style={[outline(20, 20, 4), { justifyContent: 'space-evenly', alignItems: 'center' }]}>
            <View style={line(14, 2)} />
            <View style={line(14, 2)} />
          </View>
        </View>
      );
    case 'ticket':
      return (
        <View style={box}>
          <View style={[outline(16, 21, 3), { justifyContent: 'space-evenly', alignItems: 'center', paddingVertical: 1 * u }]}>
            <View style={line(8, 2)} />
            <View style={line(8, 2)} />
            <View style={line(5, 2, { alignSelf: 'flex-start', marginLeft: 3 * u })} />
          </View>
        </View>
      );
    case 'recipe':
      return (
        <View style={box}>
          <View style={{ alignItems: 'center' }}>
            <View style={line(22, 2.4)} />
            <View style={[outline(17, 12, 4), { marginTop: 2 * u }]} />
          </View>
        </View>
      );
    case 'eat':
      return (
        <View style={box}>
          <View style={[outline(21, 21, 11), { alignItems: 'center', justifyContent: 'center' }]}>
            <View style={outline(9, 9, 5, 1.6)} />
          </View>
        </View>
      );
    case 'scan':
      return (
        <View style={box}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 * u, height: 20 * u }}>
            {[2.4, 1.2, 3, 1.2, 2.4, 1.2].map((w, i) => (
              <View key={i} style={line(w, 20, { borderRadius: 1 })} />
            ))}
          </View>
        </View>
      );
    case 'trash':
      return (
        <View style={box}>
          <View style={line(8, 2.2, { marginBottom: 1 * u })} />
          <View style={line(18, 2.2)} />
          <View style={[outline(14, 13, 3), { borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, marginTop: 1 * u }]} />
        </View>
      );
    case 'search':
      return (
        <View style={box}>
          <View style={outline(14, 14, 7)} />
          <View style={line(8, 2.4, { position: 'absolute', right: 1 * u, bottom: 4 * u, transform: [{ rotate: '45deg' }] })} />
        </View>
      );
    case 'check':
      return (
        <View style={box}>
          <View style={{ width: 11 * u, height: 6 * u, borderLeftWidth: 2.6 * u, borderBottomWidth: 2.6 * u, borderColor: color, transform: [{ rotate: '-45deg' }], marginTop: -2 * u }} />
        </View>
      );
    case 'close':
      return (
        <View style={box}>
          <View style={line(16, 2.4, { position: 'absolute', transform: [{ rotate: '45deg' }] })} />
          <View style={line(16, 2.4, { position: 'absolute', transform: [{ rotate: '-45deg' }] })} />
        </View>
      );
    case 'edit':
      return (
        <View style={box}>
          <View style={line(5, 18, { transform: [{ rotate: '45deg' }], borderRadius: 2 })} />
        </View>
      );
    case 'products':
      return (
        <View style={box}>
          <View style={line(22, 2.4, { marginBottom: 1 * u })} />
          <View style={[outline(18, 12, 3), { borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, alignItems: 'center', paddingTop: 3 * u }]}>
            <View style={line(7, 2)} />
          </View>
        </View>
      );
    case 'chevron-up':
      return (
        <View style={box}>
          <View style={{ width: 11 * u, height: 11 * u, borderLeftWidth: 2.6 * u, borderTopWidth: 2.6 * u, borderColor: color, transform: [{ rotate: '45deg' }], marginTop: 4 * u }} />
        </View>
      );
    case 'chevron-down':
      return (
        <View style={box}>
          <View style={{ width: 11 * u, height: 11 * u, borderRightWidth: 2.6 * u, borderBottomWidth: 2.6 * u, borderColor: color, transform: [{ rotate: '45deg' }], marginBottom: 4 * u }} />
        </View>
      );
    case 'mic':
      return (
        <View style={box}>
          <View style={outline(8, 13, 4)} />
          <View style={line(2, 4, { marginTop: 1 * u })} />
          <View style={line(9, 2)} />
        </View>
      );
  }
}
