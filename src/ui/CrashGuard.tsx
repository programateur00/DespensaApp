import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './text';
import { colors, themed } from './theme';

interface State {
  /** Error al dibujar la pantalla: se sustituye todo por un aviso. */
  renderError: string | null;
  /** Error de JavaScript fuera del dibujo (callbacks, promesas...): la app sigue y se avisa arriba. */
  jsError: string | null;
}

const describe = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/**
 * Red de seguridad: en vez de que un error de JavaScript cierre la app sin decir nada, lo enseña en pantalla
 * para poder copiarlo. No cubre los fallos nativos (esos solo se ven con el log del móvil).
 */
export class CrashGuard extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { renderError: null, jsError: null };
  private previousHandler: ((e: unknown, isFatal?: boolean) => void) | undefined;
  private installed = false;

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { renderError: describe(error) };
  }

  componentDidMount() {
    const eu = (globalThis as any).ErrorUtils;
    if (!eu?.setGlobalHandler) return;
    this.previousHandler = eu.getGlobalHandler?.();
    this.installed = true;
    eu.setGlobalHandler((error: unknown) => {
      this.setState({ jsError: describe(error) });
    });
  }

  componentWillUnmount() {
    if (!this.installed) return;
    (globalThis as any).ErrorUtils?.setGlobalHandler?.(this.previousHandler);
  }

  render() {
    const { renderError, jsError } = this.state;
    if (renderError) {
      return (
        <View style={styles.full} testID="crash-render">
          <Text style={styles.title}>Algo ha fallado</Text>
          <Text selectable style={styles.msg}>{renderError}</Text>
          <Pressable testID="btn-crash-retry" style={styles.btn} onPress={() => this.setState({ renderError: null, jsError: null })}>
            <Text style={styles.btnText}>Reintentar</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.fill}>
        {this.props.children}
        {jsError && (
          <View style={styles.banner} testID="crash-js">
            <Text style={styles.bannerTitle}>Error (se puede copiar):</Text>
            <Text selectable style={styles.msg}>{jsError}</Text>
            <Pressable testID="btn-crash-close" onPress={() => this.setState({ jsError: null })}>
              <Text style={styles.close}>Cerrar aviso</Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  }
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  full: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  msg: { color: colors.text, textAlign: 'center' },
  btn: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 24 },
  btnText: { color: colors.accentText, fontWeight: '700' },
  banner: {
    position: 'absolute',
    left: 8,
    right: 8,
    top: 40,
    backgroundColor: colors.danger,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  bannerTitle: { color: colors.onDark, fontWeight: '700' },
  close: { color: colors.onDark, fontWeight: '700', textDecorationLine: 'underline' },
}));
