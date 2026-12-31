import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Pressable, StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { Text } from './src/ui/text';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { createFoodLog } from './src/core/foodLog';
import { createOffClient } from './src/core/openfoodfacts';
import { createPantry } from './src/core/pantry';
import { computeTargets, DEFAULT_TARGETS, EMPTY_PROFILE, parseProfile } from './src/core/profile';
import { createRecipes } from './src/core/recipes';
import { createProfileStore, createUsePantry } from './src/core/settings';
import { createThemeMode, resolveScheme } from './src/core/themeMode';
import { OFF_USER_AGENT } from './src/config';
import { recognizeText } from './src/ocr';
import { voice } from './src/voice';
import { ComerScreen } from './src/screens/ComerScreen';
import { DespensaScreen } from './src/screens/DespensaScreen';
import { ProductosScreen } from './src/screens/ProductosScreen';
import { RecetasScreen } from './src/screens/RecetasScreen';
import { ScanScreen, Services } from './src/screens/ScanScreen';
import {
  asyncStorageFoodLog,
  asyncStorageProfile,
  asyncStoragePantry,
  asyncStorageProductStore,
  asyncStorageRecipes,
  asyncStorageTheme,
  asyncStorageUsePantry,
} from './src/storage';
import { CrashGuard } from './src/ui/CrashGuard';
import { Icon, IconName } from './src/ui/icons';
import { SettingsSheet } from './src/ui/SettingsSheet';
import { Chip } from './src/ui/kit';
import { applyScheme, colors, radius, space, type, themed } from './src/ui/theme';

const pantry = createPantry(asyncStoragePantry);
const foodLog = createFoodLog(asyncStorageFoodLog);
const recipesStore = createRecipes(asyncStorageRecipes);
const themeMode = createThemeMode(asyncStorageTheme);
const usePantryStore = createUsePantry(asyncStorageUsePantry);
const profileStore = createProfileStore(asyncStorageProfile);

const services: Services = {
  off: createOffClient({ userAgent: OFF_USER_AGENT }),
  store: asyncStorageProductStore,
  recognizeText,
  pantry,
};

type Tab = 'despensa' | 'comer' | 'recetas' | 'escanear' | 'productos';

export default function App() {
  // El modo de color se aplica antes de pintar nada: las hojas de estilo leen los colores al renderizar.
  const system = useColorScheme();
  const mode = useSyncExternalStore(themeMode.subscribe, themeMode.getMode);
  const scheme = resolveScheme(mode, system);
  applyScheme(scheme);

  const usePantry = useSyncExternalStore(usePantryStore.subscribe, usePantryStore.get);
  const profileRaw = useSyncExternalStore(profileStore.subscribe, profileStore.get);
  const profile = useMemo(() => parseProfile(profileRaw) ?? EMPTY_PROFILE, [profileRaw]);
  const computed = useMemo(() => computeTargets(profile), [profile]);
  const goals = computed?.targets ?? DEFAULT_TARGETS;
  const [tab, setTab] = useState<Tab>('despensa');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Sin despensa no existen la pestaña Despensa: se cae a Productos en vez de enseñar una pantalla que no toca.
  // Con despensa, el catálogo (Productos) vive dentro de la pestaña Despensa, tras un interruptor.
  const [pantryView, setPantryView] = useState<'despensa' | 'catalogo'>('despensa');
  const shownTab: Tab = !usePantry && tab === 'despensa' ? 'productos' : usePantry && tab === 'productos' ? 'despensa' : tab;
  const switcher = (
    <View style={styles.switcher} testID="pantry-switch">
      <Chip testID="view-despensa" label="Despensa" selected={pantryView === 'despensa'} onPress={() => setPantryView('despensa')} />
      <Chip testID="view-catalogo" label="Catálogo" selected={pantryView === 'catalogo'} onPress={() => setPantryView('catalogo')} />
      <View style={styles.switcherGap} />
      <Chip testID="btn-settings" label="Ajustes" onPress={() => setSettingsOpen(true)} />
    </View>
  );
  // La cámara (y su permiso) solo se monta la primera vez que se abre la pestaña Escanear;
  // después sigue montada para conservar la lista de escaneo, pero apagada fuera de esa pestaña.
  const [scanOpened, setScanOpened] = useState(false);
  // Comer también se queda montada: así no se pierde lo que estabas apuntando mientras vas a escanear algo.
  const [comerOpened, setComerOpened] = useState(false);

  useEffect(() => {
    pantry.load().catch(() => {}); // si falla, la despensa empieza vacía en vez de romper la app
    foodLog.load().catch(() => {});
    recipesStore.load().catch(() => {});
    themeMode.load().catch(() => {});
    usePantryStore.load().catch(() => {});
    profileStore.load().catch(() => {});
  }, []);

  function go(next: Tab) {
    if (next === 'escanear') setScanOpened(true);
    if (next === 'comer') setComerOpened(true);
    setTab(next);
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <CrashGuard>
        <SafeAreaView style={styles.safe}>
          <View style={styles.screen}>
            {shownTab === 'despensa' && pantryView === 'despensa' && (
              <DespensaScreen pantry={pantry} store={asyncStorageProductStore} onScan={() => go('escanear')} switcher={switcher} />
            )}
            {shownTab === 'despensa' && pantryView === 'catalogo' && (
              <ProductosScreen
                pantry={pantry}
                store={asyncStorageProductStore}
                usePantry={usePantry}
                onScan={() => go('escanear')}
                onSettings={() => setSettingsOpen(true)}
                switcher={switcher}
              />
            )}
            {shownTab === 'productos' && (
              <ProductosScreen
                pantry={pantry}
                store={asyncStorageProductStore}
                usePantry={usePantry}
                onScan={() => go('escanear')}
                onSettings={() => setSettingsOpen(true)}
              />
            )}
            {comerOpened && (
              <View style={[styles.screen, shownTab !== 'comer' && styles.hidden]}>
                <ComerScreen
                  pantry={pantry}
                  store={asyncStorageProductStore}
                  foodLog={foodLog}
                  active={shownTab === 'comer'}
                  usePantry={usePantry}
                  goals={goals}
                  personalGoals={computed !== null}
                  onProfile={() => setSettingsOpen(true)}
                  voice={voice}
                  recipes={recipesStore}
                  scanServices={services}
                  onGoScan={() => go('escanear')}
                />
              </View>
            )}
            {shownTab === 'recetas' && (
              <RecetasScreen recipes={recipesStore} pantry={pantry} store={asyncStorageProductStore} usePantry={usePantry} active />
            )}
            {scanOpened && (
              <View
                style={[styles.screen, shownTab !== 'escanear' && styles.hidden]}
              >
                <ScanScreen services={services} active={shownTab === 'escanear'} usePantry={usePantry} />
              </View>
            )}
          </View>

          <View style={styles.tabs}>
            {usePantry && <TabButton id="tab-despensa" label="Despensa" icon="pantry" selected={shownTab === 'despensa'} onPress={() => go('despensa')} />}
            <TabButton id="tab-comer" label="Comer" icon="eat" selected={shownTab === 'comer'} onPress={() => go('comer')} />
            <TabButton id="tab-recetas" label="Recetas" icon="recipe" selected={shownTab === 'recetas'} onPress={() => go('recetas')} />
            <TabButton id="tab-escanear" label="Escanear" icon="scan" selected={shownTab === 'escanear'} onPress={() => go('escanear')} />
            {!usePantry && <TabButton id="tab-productos" label="Productos" icon="products" selected={shownTab === 'productos'} onPress={() => go('productos')} />}
          </View>
          <SettingsSheet
            visible={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            themeMode={mode}
            onTheme={themeMode.set}
            usePantry={usePantry}
            onUsePantry={usePantryStore.set}
            profile={profile}
            onProfile={profileStore.setProfile}
            computed={computed}
          />
        </SafeAreaView>
      </CrashGuard>
    </SafeAreaProvider>
  );
}

function TabButton(props: { id: string; label: string; icon: IconName; selected: boolean; onPress: () => void }) {
  const color = props.selected ? colors.text : colors.muted;
  return (
    <Pressable testID={props.id} style={styles.tab} onPress={props.onPress} accessibilityRole="tab" accessibilityState={{ selected: props.selected }}>
      <View style={[styles.iconPill, props.selected && styles.iconPillOn]}>
        <Icon name={props.icon} color={props.selected ? colors.accentText : colors.muted} size={22} />
      </View>
      {/* Una sola línea y tamaño fijo: así "Despensa" nunca se parte en dos. */}
      <Text style={[styles.tabText, { color }]} numberOfLines={1}>
        {props.label}
      </Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  screen: { flex: 1 },
  hidden: { display: 'none' },
  tabs: {
    flexDirection: 'row',
    borderTopColor: colors.rule,
    borderTopWidth: 2,
    backgroundColor: colors.panel,
    paddingTop: 7,
    paddingBottom: 5,
  },
  switcherGap: { flex: 1 },
  switcher: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 2 },
  iconPill: { width: 58, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconPillOn: { backgroundColor: colors.accent },
  tabText: { ...type.section, fontSize: 15, lineHeight: 17 },
}));
