import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Animated, FlatList, Linking, Modal, Pressable, StyleSheet, Vibration, View } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { Camera, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import { useBarcodeScannerOutput } from 'react-native-vision-camera-barcode-scanner';
import type { Barcode, TargetBarcodeFormat } from 'react-native-vision-camera-barcode-scanner';
import { normalizeBarcode } from '../core/barcode';
import { LabelReadResult, manualLabelResult, readNutritionLabel, RecognizeText } from '../core/labelReader';
import type { OffClient } from '../core/openfoodfacts';
import type { Pantry } from '../core/pantry';
import { LinkPlan, linkCandidates, planPantryLinks, unlinkedLines } from '../core/pantryLink';
import { registerProductFromLabel } from '../core/resolver';
import { createScanSession, ScanItem } from '../core/scanSession';
import type { Product } from '../core/types';
import type { ProductStore } from '../core/store';
import { ConfirmedLabel, ConfirmLabelCard } from '../ui/ConfirmLabelCard';
import { animateLayout } from '../ui/motion';
import { ProductCard } from '../ui/ProductCard';
import { Icon } from '../ui/icons';
import { Avatar, Button, Chip, Sheet } from '../ui/kit';
import { ProductSheet } from '../ui/ProductSheet';
import { colors, radius, space, type, themed } from '../ui/theme';

export interface Services {
  off: OffClient;
  store: ProductStore;
  recognizeText: RecognizeText;
  pantry: Pantry;
}

// Constante a nivel de módulo: la cámara recrea la salida si esta lista cambia de referencia.
// (El lector `useObjectOutput` de Vision Camera es solo de iOS; en Android el lector es el de ML Kit.)
const BARCODE_FORMATS: TargetBarcodeFormat[] = ['ean-13', 'ean-8', 'upc-a'];

const REASON_TEXT = {
  not_found: 'No está en OpenFoodFacts',
  incomplete: 'Faltan datos nutricionales',
  lookup_failed: 'No se pudo consultar OpenFoodFacts',
} as const;

interface PendingLabel {
  itemId: number | null;
  label: LabelReadResult;
  initial: { name: string; brand: string; packageSize: number | null };
}

/**
 * Pide el permiso de cámara nada más entrar (si el sistema aún deja pedirlo) y, una vez concedido,
 * monta el escáner. Si se rechazó antes, el botón lleva a los ajustes del móvil.
 * `active` = false apaga la cámara sin perder la lista (p. ej. mientras se mira la despensa).
 */
export function ScanScreen({ services, active = true, usePantry = true }: { services: Services; active?: boolean; usePantry?: boolean }) {
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();

  const askedRef = useRef(false);
  useEffect(() => {
    if (hasPermission || !canRequestPermission || askedRef.current) return;
    askedRef.current = true;
    // Si falla (p. ej. la actividad aún no está lista) queda el botón para pedirlo a mano.
    Promise.resolve()
      .then(() => requestPermission())
      .catch(() => {});
  }, [hasPermission, canRequestPermission, requestPermission]);

  if (!hasPermission) {
    return (
      <View style={styles.center} testID="permission-gate">
        <Text style={styles.title}>Necesito la cámara</Text>
        <Text style={styles.muted}>Para escanear los códigos de barras y las tablas nutricionales de tus productos.</Text>
        <Pressable
          testID="btn-permission"
          style={[styles.btn, styles.btnPrimary, styles.gateBtn]}
          onPress={() => (canRequestPermission ? requestPermission() : Linking.openSettings())}
        >
          <Text style={styles.btnPrimaryText}>
            {canRequestPermission ? 'Dar permiso de cámara' : 'Abrir ajustes del móvil'}
          </Text>
        </Pressable>
      </View>
    );
  }
  return <Scanner services={services} active={active} usePantry={usePantry} />;
}

/** Tiempo sin ver un código recién quitado para que la cámara vuelva a leerlo. */
const RESCAN_GAP_MS = 2000;

function Scanner({ services, active, usePantry }: { services: Services; active: boolean; usePantry: boolean }) {
  const session = useMemo(
    () => createScanSession({ store: services.store, off: services.off }),
    [services.store, services.off],
  );
  const items = useSyncExternalStore(session.subscribe, session.getItems);

  const [scanning, setScanning] = useState(true);
  const [labelTarget, setLabelTarget] = useState<{ itemId: number | null } | null>(null);
  const [pending, setPending] = useState<PendingLabel | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<number | null>(null);
  // Estado real de la cámara: sin esto, un fallo nativo solo se vería como una pantalla negra.
  const [cameraState, setCameraState] = useState<{ status: 'starting' | 'ready' | 'error'; error?: string }>({
    status: 'starting',
  });
  const [cameraKey, setCameraKey] = useState(0);
  // Lo escaneado siempre queda guardado en el catálogo; "Añadir a la despensa" es un paso aparte (y enlaza con el ticket).
  const toPantry = usePantry;
  const pantryItems = useSyncExternalStore(services.pantry.subscribe, services.pantry.getItems);
  // Lo que el usuario eligió a mano: producto → id de la línea del ticket, o 'new' (añadir como nuevo).
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [chooseFor, setChooseFor] = useState<string | null>(null); // id del producto
  const [showLines, setShowLines] = useState(false);
  // Dos desplegables independientes: la cámara y la lista. Siempre hay al menos uno abierto y el abierto ocupa el sitio del otro.
  const [camOpen, setCamOpen] = useState(true);
  const [listOpen, setListOpen] = useState(false);

  // Lo que quitas de la lista no se vuelve a leer mientras la cámara lo siga enfocando; basta apartarlo un momento.
  // (Teclear el código no pasa por aquí, ni «Añadir a la despensa»: ahí sí se puede escanear otra unidad al momento.)
  const muted = useRef(new Map<string, number>()); // código → última vez que la cámara lo vio
  const mute = (...removed: (ScanItem | null)[]) => {
    for (const item of removed) if (item) muted.current.set(item.barcode, Date.now());
  };

  // Refs para que el callback de la cámara sea estable y vea siempre el estado actual.
  const scanningRef = useRef(scanning);
  const labelTargetRef = useRef(labelTarget);
  scanningRef.current = scanning;
  labelTargetRef.current = labelTarget;

  const onBarcodeScanned = useCallback(
    (barcodes: Barcode[]) => {
      if (!scanningRef.current || labelTargetRef.current) return;
      for (const b of barcodes) {
        const value = b.rawValue;
        if (!value) continue;
        const code = normalizeBarcode(value) ?? value;
        const seenAt = muted.current.get(code);
        if (seenAt !== undefined) {
          if (Date.now() - seenAt < RESCAN_GAP_MS) {
            muted.current.set(code, Date.now());
            continue;
          }
          muted.current.delete(code);
        }
        animateLayout();
        session
          .handleCode(value)
          .then((ev) => {
            if (ev.type === 'added') Vibration.vibrate(40);
          })
          .catch(() => {});
      }
    },
    [session],
  );
  const onScannerError = useCallback((e: Error) => setMessage(`Error del lector de códigos: ${e.message}`), []);

  // Estables: la cámara es React.memo y no debe redibujarse por callbacks nuevos.
  const onPreviewStarted = useCallback(() => setCameraState({ status: 'ready' }), []);
  const onCameraError = useCallback(
    (e: unknown) => setCameraState({ status: 'error', error: e instanceof Error ? e.message : String(e) }),
    [],
  );

  const scannerOutput = useBarcodeScannerOutput({
    barcodeFormats: BARCODE_FORMATS,
    onBarcodeScanned,
    onError: onScannerError,
  });
  const photoOutput = usePhotoOutput();
  const outputs = useMemo(() => [scannerOutput, photoOutput], [scannerOutput, photoOutput]);

  // Código tecleado a mano: sirve para códigos dañados y para probar OpenFoodFacts sin la cámara.
  const [typedCode, setTypedCode] = useState('');
  async function submitTypedCode() {
    const code = typedCode.trim();
    if (!code) return;
    const ev = await session.handleCode(code);
    if (ev.type === 'added') {
      setTypedCode('');
      Vibration.vibrate(40);
    } else if (ev.reason === 'duplicate') {
      setMessage('Ese código ya está en la lista');
    } else {
      setMessage('Código no válido: revisa los dígitos (EAN-13, EAN-8 o UPC)');
    }
  }

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  function openConfirm(itemId: number | null, label: LabelReadResult) {
    const item = itemId === null ? null : (session.getItems().find((i) => i.id === itemId) ?? null);
    const partial = item && item.outcome.status === 'needs_label' ? item.outcome.partial : undefined;
    setPending({
      itemId,
      label,
      initial: {
        name: partial?.name ?? '',
        brand: partial?.brand ?? '',
        packageSize: partial?.packageSize ?? null,
      },
    });
    setLabelTarget(null);
  }

  async function takeLabelPhoto() {
    if (!labelTarget || busy) return;
    const labelFor = labelTarget;
    setBusy(true);
    try {
      const { filePath } = await photoOutput.capturePhotoToFile({}, {});
      const uri = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
      let label: LabelReadResult;
      try {
        label = await readNutritionLabel({ imageUri: uri }, { recognizeText: services.recognizeText });
      } catch {
        label = manualLabelResult(); // no se pudo leer: que lo teclee
      }
      openConfirm(labelFor.itemId, label);
    } catch {
      setMessage('No se pudo hacer la foto. Inténtalo de nuevo o escribe los valores a mano.');
    } finally {
      setBusy(false);
    }
  }

  async function saveLabel(value: ConfirmedLabel) {
    if (!pending) return;
    const item = pending.itemId === null ? null : (session.getItems().find((i) => i.id === pending.itemId) ?? null);
    try {
      const product = await registerProductFromLabel(
        {
          barcode: item?.barcode,
          name: value.name,
          brand: value.brand,
          packageSize: value.packageSize,
          label: pending.label,
          confirmedMacros: value.confirmedMacros,
          basis: value.basis,
        },
        services.store,
      );
      if (item) session.markResolved(item.id, product);
      else session.addManual(product);
      setPending(null);
      setMessage(`Guardado: ${product.name}`);
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  }

  const sheetItem = items.find((i) => i.id === sheetId);
  const sheetProduct = sheetItem && sheetItem.outcome.status === 'resolved' ? sheetItem.outcome.product : null;
  const inLabelMode = labelTarget !== null;
  // En modo "foto de la tabla" la cámara va a pantalla completa aunque el desplegable esté cerrado.
  const camVisible = camOpen || inLabelMode;
  const cameraActive = active && scanning && pending === null && camVisible;
  const resolvedItems = items.filter((i): i is ScanItem & { outcome: { status: 'resolved'; product: Product } } => i.outcome.status === 'resolved');
  const resolvedCount = resolvedItems.length;
  const plans = useMemo(
    () => (toPantry ? planPantryLinks(resolvedItems.map((i) => i.outcome.product), pantryItems, choices) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolvedItems se recalcula con items
    [toPantry, items, pantryItems, choices],
  );
  const planOf = (productId: string): LinkPlan | undefined => {
    const idx = resolvedItems.findIndex((i) => i.outcome.product.id === productId);
    return idx >= 0 ? plans[idx] : undefined;
  };
  const missingLines = toPantry ? unlinkedLines(pantryItems) : [];

  function addToPantry() {
    const toAdd: Product[] = [];
    let linked = 0;
    let waiting = 0;
    resolvedItems.forEach((it, idx) => {
      const plan = plans[idx];
      if (!plan) return;
      if (plan.kind === 'choose') {
        waiting++;
        return;
      }
      if (plan.kind === 'link') {
        services.pantry.setProduct(plan.item.id, it.outcome.product);
        linked++;
      } else {
        toAdd.push(it.outcome.product);
      }
      session.remove(it.id);
    });
    if (toAdd.length > 0) {
      services.pantry.add(toAdd).catch(() => {
        Alert.alert('No se pudo guardar la despensa', 'Los productos se ven en la despensa, pero no se han guardado en el móvil.');
      });
    }
    setChoices({});
    const parts: string[] = [];
    if (linked > 0) parts.push(`${linked} enlazado${linked === 1 ? '' : 's'} con el ticket`);
    if (toAdd.length > 0) parts.push(`${toAdd.length} nuevo${toAdd.length === 1 ? '' : 's'} en la despensa`);
    if (waiting > 0) parts.push(`elige la línea del ticket de ${waiting}`);
    if (parts.length > 0) setMessage(parts.join(', '));
  }

  const last = items.length > 0 ? items[items.length - 1]! : null;
  const lastOutcome = last?.outcome;
  const lastTitle =
    lastOutcome?.status === 'resolved' ? lastOutcome.product.name : (lastOutcome?.partial?.name ?? (last ? `Código ${last.barcode}` : ''));
  const lastPlan = lastOutcome?.status === 'resolved' ? planOf(lastOutcome.product.id) : undefined;
  const lastSub =
    lastOutcome?.status !== 'resolved'
      ? last
        ? REASON_TEXT[(lastOutcome as { reason: keyof typeof REASON_TEXT }).reason]
        : ''
      : lastPlan?.kind === 'link'
        ? `Se enlaza con «${lastPlan.item.name}» del ticket`
        : lastPlan?.kind === 'choose'
          ? `Elige la línea del ticket (${lastPlan.options.length})`
          : lastPlan?.kind === 'new'
            ? 'Se añadirá como producto nuevo'
            : `${lastOutcome.product.macros100g.kcal ?? '—'} kcal/100 ${lastOutcome.product.basis}`;

  // Al volver a montar la cámara (se desmonta al cerrar el desplegable) vuelve a mostrar "Iniciando…" hasta que hay imagen.
  useEffect(() => {
    if (camVisible) setCameraState((c) => (c.status === 'starting' ? c : { status: 'starting' }));
  }, [camVisible]);

  function toggleCamera() {
    animateLayout();
    if (camOpen) setListOpen(true);
    setCamOpen(!camOpen);
  }
  function toggleList() {
    animateLayout();
    if (listOpen) setCamOpen(true);
    setListOpen(!listOpen);
  }

  const camFlex = inLabelMode ? 1 : camOpen ? (listOpen ? 2 : 1) : 0;
  const listFlex = listOpen ? (camOpen ? 3 : 1) : 0;
  const scanCount = `${items.length} escaneado${items.length === 1 ? '' : 's'}`;

  function retryCamera() {
    setCameraState({ status: 'starting' });
    setCameraKey((k) => k + 1);
  }

  return (
    <View style={styles.root}>
      {/* Desplegable 1: cámara */}
      <View style={[styles.section, { flex: camFlex }]} testID="camera-area">
        {!inLabelMode && (
          <Pressable
            testID="btn-camera-toggle"
            style={styles.secHead}
            onPress={toggleCamera}
            accessibilityRole="button"
            accessibilityLabel={camOpen ? 'Cerrar la cámara' : 'Abrir la cámara'}
            accessibilityState={{ expanded: camOpen }}
          >
            <Icon name="scan" color={colors.text} size={22} />
            <View style={styles.secHeadText}>
              <Text style={styles.secTitle}>Cámara</Text>
              <Text style={styles.secSub} numberOfLines={1}>
                {camOpen ? (scanning ? 'Escaneando' : 'En pausa') : 'Cerrada · toca para abrirla'}
              </Text>
            </View>
            {camOpen && scanning && (
              <Pressable testID="btn-finish" hitSlop={8} style={styles.pauseChip} onPress={() => setScanning(false)}>
                <Text style={styles.pauseChipText}>Pausar</Text>
              </Pressable>
            )}
            <Icon name={camOpen ? 'chevron-up' : 'chevron-down'} color={colors.text} size={20} />
          </Pressable>
        )}

        {camVisible && (
          <View style={styles.cameraBody}>
            <Camera
              key={cameraKey}
              style={StyleSheet.absoluteFill}
              device="back"
              isActive={cameraActive}
              outputs={outputs}
              resizeMode="cover"
              onPreviewStarted={onPreviewStarted}
              onError={onCameraError}
            />

            {cameraActive && cameraState.status === 'starting' && (
              <View style={styles.cameraNotice} pointerEvents="none" testID="camera-starting">
                <ActivityIndicator color={colors.onDark} />
                <Text style={styles.cameraNoticeText}>Iniciando la cámara…</Text>
              </View>
            )}
            {cameraState.status === 'error' && (
              <View style={styles.cameraNotice} testID="camera-error">
                <Text style={styles.cameraNoticeText}>{`No se pudo abrir la cámara.\n${cameraState.error ?? ''}`}</Text>
                <Pressable testID="btn-camera-retry" style={[styles.btn, styles.btnPrimary, styles.noticeBtn]} onPress={retryCamera}>
                  <Text style={styles.btnPrimaryText}>Reintentar cámara</Text>
                </Pressable>
              </View>
            )}

            {inLabelMode ? (
              <View style={styles.overlay} pointerEvents="box-none">
                <Text style={styles.overlayHint}>Encuadra la tabla nutricional (valores por 100 g) y pulsa el botón</Text>
                <View style={styles.frame} pointerEvents="none" />
                <View style={styles.shutterRow}>
                  <Pressable testID="label-cancel" style={[styles.btn, styles.btnGhost]} onPress={() => setLabelTarget(null)}>
                    <Text style={styles.btnGhostText}>Cancelar</Text>
                  </Pressable>
                  <Pressable testID="shutter" style={styles.shutter} onPress={takeLabelPhoto} disabled={busy}>
                    {busy ? <ActivityIndicator color={colors.accentText} /> : <View style={styles.shutterInner} />}
                  </Pressable>
                  <Pressable
                    testID="label-type"
                    style={[styles.btn, styles.btnGhost]}
                    onPress={() => openConfirm(labelTarget.itemId, manualLabelResult())}
                  >
                    <Text style={styles.btnGhostText}>Teclear</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.overlay} pointerEvents="box-none">
                <Text style={styles.overlayHint}>
                  {scanning ? `Apunta al código de barras. Llevas ${scanCount}` : 'Escaneo en pausa'}
                </Text>
                {!scanning && (
                  <Pressable testID="btn-resume" style={[styles.btn, styles.btnPrimary]} onPress={() => setScanning(true)}>
                    <Text style={styles.btnPrimaryText}>Seguir escaneando</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}
      </View>

      {/* Desplegable 2: lista (cerrada enseña el último producto y los accesos rápidos) */}
      {!inLabelMode && (
        <View style={[styles.section, styles.listSection, { flex: listFlex }]} testID="scan-panel">
          <Pressable
            testID="btn-list-toggle"
            style={styles.secHead}
            onPress={toggleList}
            accessibilityRole="button"
            accessibilityLabel={listOpen ? 'Cerrar la lista' : `Abrir la lista (${items.length})`}
            accessibilityState={{ expanded: listOpen }}
          >
            <CountBadge count={items.length} />
            <View style={styles.secHeadText} testID="peek-summary">
              {listOpen || !last ? (
                <>
                  <Text style={styles.secTitle} numberOfLines={1}>{last || listOpen ? 'Lista' : 'Apunta al código de barras'}</Text>
                  <Text style={styles.secSub} numberOfLines={1}>
                    {last ? scanCount : 'Cada producto que escanees se guarda en el catálogo.'}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.rowTitle} numberOfLines={1}>{lastTitle}</Text>
                  <Text style={styles.rowSub} numberOfLines={1}>{lastSub}</Text>
                </>
              )}
            </View>
            <Icon name={listOpen ? 'chevron-down' : 'chevron-up'} color={colors.text} size={20} />
          </Pressable>

          {!listOpen && (
            <View style={styles.quickRow}>
              {toPantry && last ? (
                <Pressable
                  testID="peek-add"
                  style={[styles.btn, styles.btnPrimary, styles.peekBtn, resolvedCount === 0 && styles.linkDisabled]}
                  onPress={addToPantry}
                  disabled={resolvedCount === 0}
                >
                  <Text style={[styles.btnPrimaryText, styles.batchText]}>{`Añadir ${resolvedCount} a la despensa`}</Text>
                </Pressable>
              ) : null}
              <Pressable
                testID="peek-nocode"
                style={[styles.btn, styles.peekGhost, styles.peekBtn]}
                onPress={() => {
                  setCamOpen(true);
                  setLabelTarget({ itemId: null });
                }}
              >
                <Text style={[styles.peekGhostText, styles.batchText]}>Producto sin código</Text>
              </Pressable>
            </View>
          )}

          {listOpen && (
            <View style={styles.listBody}>
              <View style={styles.panelHeader}>
                <Pressable testID="btn-undo" onPress={() => mute(session.undoLast())} disabled={items.length === 0}>
                  <Text style={[styles.link, items.length === 0 && styles.linkDisabled]}>Deshacer último</Text>
                </Pressable>
                <Pressable
                  testID="btn-nocode"
                  onPress={() => {
                    setCamOpen(true);
                    setLabelTarget({ itemId: null });
                  }}
                >
                  <Text style={styles.link}>Producto sin código</Text>
                </Pressable>
              </View>

        <FlatList
          data={[...items].reverse()}
          keyExtractor={(i) => String(i.id)}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              {toPantry && missingLines.length > 0 && (
                <Pressable testID="missing-banner" style={styles.banner} onPress={() => {
                    animateLayout();
                    setShowLines((v) => !v);
                  }}>
                  <View style={styles.bannerHead}>
                    <Text style={styles.bannerText}>
                      {`${missingLines.length} línea${missingLines.length === 1 ? '' : 's'} del ticket sin macros`}
                    </Text>
                    <Text style={styles.bannerLink}>{showLines ? 'Ocultar' : 'Ver cuáles'}</Text>
                  </View>
                  {showLines && (
                    <View testID="missing-lines" style={styles.bannerLines}>
                      {missingLines.slice(0, 30).map((l) => (
                        <Text key={l.id} style={styles.bannerLine} numberOfLines={1}>{`• ${l.name}`}</Text>
                      ))}
                    </View>
                  )}
                </Pressable>
              )}
              <View style={styles.typedRow}>
                <TextInput
                  testID="input-code"
                  style={styles.typedInput}
                  value={typedCode}
                  onChangeText={setTypedCode}
                  placeholder="O teclea el código de barras"
                  placeholderTextColor={colors.muted}
                  keyboardType="number-pad"
                  maxLength={14}
                  onSubmitEditing={submitTypedCode}
                  returnKeyType="search"
                />
                <Pressable testID="btn-search-code" style={[styles.btn, styles.btnPrimary, styles.typedBtn]} onPress={submitTypedCode}>
                  <Text style={styles.btnPrimaryText}>Buscar</Text>
                </Pressable>
              </View>

              {items.length > 0 && (
                <Text style={styles.savedHint} testID="scan-saved-hint">
                  {toPantry
                    ? 'Ya está guardado en el catálogo. «Añadir a la despensa» lo enlaza con su línea del ticket.'
                    : 'Ya queda guardado en Productos, listo para registrar lo que comes.'}
                </Text>
              )}
            </View>
          }
          ListEmptyComponent={<Text style={styles.empty}>Todavía no has escaneado nada.</Text>}
          renderItem={({ item }) => {
            const product = item.outcome.status === 'resolved' ? item.outcome.product : null;
            return (
              <ItemRow
                item={item}
                expanded={expandedId === item.id}
                plan={product ? planOf(product.id) : undefined}
                chosenNew={!!product && choices[product.id] === 'new'}
                onToggle={() => {
                  animateLayout();
                  setExpandedId(expandedId === item.id ? null : item.id);
                }}
                onPhoto={() => {
                  setCamOpen(true);
                  setScanning(true);
                  setLabelTarget({ itemId: item.id });
                }}
                onType={() => openConfirm(item.id, manualLabelResult())}
                onRetry={() => session.retry(item.id)}
                onRemove={() => mute(session.remove(item.id))}
                onSheet={() => setSheetId(item.id)}
                onChoose={() => product && setChooseFor(product.id)}
              />
            );
          }}
        />

          {items.length > 0 && (
            <View style={styles.batchRow}>
              {toPantry && (
                <Pressable
                  testID="btn-add-pantry"
                  style={[styles.btn, styles.btnPrimary, styles.batchBtn, resolvedCount === 0 && styles.linkDisabled]}
                  onPress={addToPantry}
                  disabled={resolvedCount === 0}
                >
                  <Text style={[styles.btnPrimaryText, styles.batchText]}>{`Añadir ${resolvedCount} a la despensa`}</Text>
                </Pressable>
              )}
              <Pressable testID="btn-clear-list" style={[styles.btn, styles.btnDanger, styles.batchBtn]} onPress={() => mute(...session.clear())}>
                <Text style={[styles.btnDangerText, styles.batchText]}>Vaciar lista</Text>
              </Pressable>
            </View>
          )}
            </View>
          )}
        </View>
      )}

      {message !== null && (
        <View style={styles.toast} pointerEvents="none" testID="toast">
          <Text style={styles.toastText}>{message}</Text>
        </View>
      )}

      <Sheet visible={chooseFor !== null} onClose={() => setChooseFor(null)}>
        <Text style={styles.chooseTitle}>¿Con qué línea del ticket se enlaza?</Text>
        <Text style={styles.chooseSub}>{resolvedItems.find((i) => i.outcome.product.id === chooseFor)?.outcome.product.name ?? ''}</Text>
        {(() => {
          const plan = chooseFor ? planOf(chooseFor) : undefined;
          const current = chooseFor ? choices[chooseFor] : undefined;
          const prod = resolvedItems.find((i) => i.outcome.product.id === chooseFor)?.outcome.product;
          const options =
            plan?.kind === 'choose'
              ? plan.options
              : prod
                ? linkCandidates(prod, unlinkedLines(pantryItems))
                : [];
          const pick = (value: string) => {
            if (chooseFor) setChoices((c) => ({ ...c, [chooseFor]: value }));
            setChooseFor(null);
          };
          return (
            <>
              {options.map((o) => (
                <Pressable key={o.id} testID={`choose-${o.id}`} style={[styles.chooseRow, current === o.id && styles.chooseRowOn]} onPress={() => pick(o.id)}>
                  <Text style={styles.rowTitle}>{o.name}</Text>
                  <Text style={styles.rowSub}>{`${o.quantity} ${o.unit}`}</Text>
                </Pressable>
              ))}
              <Pressable testID="choose-new" style={[styles.chooseRow, current === 'new' && styles.chooseRowOn]} onPress={() => pick('new')}>
                <Text style={styles.rowTitle}>Añadir como producto nuevo</Text>
                <Text style={styles.rowSub}>No es ninguna de esas líneas</Text>
              </Pressable>
            </>
          );
        })()}
      </Sheet>

      <ProductSheet
        visible={sheetId !== null}
        product={sheetProduct}
        fallbackName={sheetProduct?.name ?? ''}
        onClose={() => setSheetId(null)}
        onSave={(updated) => {
          const it = items.find((i) => i.id === sheetId);
          if (it && it.outcome.status === 'resolved') {
            session.markResolved(it.id, updated);
            services.store.put(updated).catch(() => {}); // queda aprendido con los datos buenos
          }
          setSheetId(null);
        }}
      />

      <Modal visible={pending !== null} animationType="slide" onRequestClose={() => setPending(null)}>
        {pending && (
          <ConfirmLabelCard
            label={pending.label}
            initial={pending.initial}
            onSave={saveLabel}
            onCancel={() => setPending(null)}
          />
        )}
      </Modal>
    </View>
  );
}

/** Círculo con el número de escaneados: da un saltito cada vez que entra uno nuevo. */
function CountBadge({ count }: { count: number }) {
  const scale = useRef(new Animated.Value(1)).current;
  const prev = useRef(count);
  useEffect(() => {
    if (count > prev.current) {
      scale.setValue(1.5);
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, damping: 8, stiffness: 220 }).start();
    }
    prev.current = count;
  }, [count, scale]);
  return (
    <Animated.View style={[styles.countBadge, { transform: [{ scale }] }]} testID="count-badge">
      <Text style={styles.countText}>{String(count)}</Text>
    </Animated.View>
  );
}

function ItemRow(props: {
  item: ScanItem;
  expanded: boolean;
  plan?: LinkPlan;
  chosenNew?: boolean;
  onChoose: () => void;
  onToggle: () => void;
  onPhoto: () => void;
  onType: () => void;
  onRetry: () => void;
  onRemove: () => void;
  onSheet: () => void;
}) {
  const { item, expanded } = props;
  const o = item.outcome;

  if (o.status === 'resolved') {
    const p = o.product;
    return (
      <Pressable testID={`scan-item-${item.barcode}`} style={styles.row} onPress={props.onToggle}>
        <View style={styles.rowHead}>
          <Avatar name={p.name} size={40} />
          <View style={styles.rowHeadText}>
            <Text style={styles.rowTitle} numberOfLines={2}>{p.name}</Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {p.brand ? `${p.brand}, ` : ''}
              {p.macros100g.kcal === null ? '—' : p.macros100g.kcal} kcal/100 {p.basis}
            </Text>
            {props.plan?.kind === 'link' && (
              <Text style={styles.planOk} testID={`plan-${item.id}`} numberOfLines={2}>{`Se enlaza con «${props.plan.item.name}» del ticket`}</Text>
            )}
            {props.plan?.kind === 'new' && (
              <Text style={styles.planNew} testID={`plan-${item.id}`}>Se añadirá como producto nuevo</Text>
            )}
          </View>
          <Pressable testID={`btn-remove-${item.id}`} hitSlop={10} onPress={props.onRemove} accessibilityLabel="Quitar de la lista">
            <Icon name="close" color={colors.muted} size={20} />
          </Pressable>
        </View>
        {props.plan && props.plan.kind !== 'new' && (
          <View style={styles.rowActions}>
            <Chip
              testID={`btn-choose-${item.id}`}
              tone={props.plan.kind === 'choose' ? 'warn' : 'neutral'}
              label={props.plan.kind === 'choose' ? `Elegir línea del ticket (${props.plan.options.length})` : 'Cambiar línea'}
              onPress={props.onChoose}
            />
          </View>
        )}
        {props.plan?.kind === 'new' && props.chosenNew && (
          <View style={styles.rowActions}>
            <Chip testID={`btn-choose-${item.id}`} label="Elegir línea del ticket" onPress={props.onChoose} />
          </View>
        )}
        {expanded && (
          <>
            <ProductCard product={p} />
            <Button testID={`btn-sheet-${item.id}`} label="Ver y editar ficha" variant="secondary" small onPress={props.onSheet} style={styles.sheetBtn} />
          </>
        )}
      </Pressable>
    );
  }

  return (
    <View testID={`scan-item-${item.barcode}`} style={styles.row}>
      <View style={styles.rowHead}>
        <Avatar name={o.partial?.name ?? item.barcode} size={40} />
        <View style={styles.rowHeadText}>
          <Text style={styles.rowTitle} numberOfLines={2}>{o.partial?.name ?? `Código ${item.barcode}`}</Text>
          <Text style={styles.rowSub}>{REASON_TEXT[o.reason]}</Text>
        </View>
        <Pressable testID={`btn-remove-${item.id}`} hitSlop={10} onPress={props.onRemove} accessibilityLabel="Quitar de la lista">
          <Icon name="close" color={colors.muted} size={20} />
        </Pressable>
      </View>
      <View style={styles.rowActions}>
        <Pressable testID={`btn-photo-${item.id}`} style={[styles.chip, styles.chipPrimary]} onPress={props.onPhoto}>
          <Text style={styles.chipPrimaryText}>Foto de la tabla</Text>
        </Pressable>
        <Pressable testID={`btn-type-${item.id}`} style={styles.chip} onPress={props.onType}>
          <Text style={styles.chipText}>Teclear</Text>
        </Pressable>
        {o.reason === 'lookup_failed' && (
          <Pressable testID={`btn-retry-${item.id}`} style={styles.chip} onPress={props.onRetry}>
            <Text style={styles.chipText}>Reintentar</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const DARK_PILL = 'rgba(16,27,59,0.74)';

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  title: { ...type.title, color: colors.text, marginBottom: space.sm, textAlign: 'center' },
  muted: { ...type.body, color: colors.muted, textAlign: 'center' },
  gateBtn: { marginTop: space.xl, alignSelf: 'stretch', flex: 0 },
  section: { overflow: 'hidden' },
  listSection: { backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.border },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: 8, backgroundColor: colors.panel },
  secHeadText: { flex: 1, gap: 1 },
  secTitle: { ...type.section, color: colors.text },
  secSub: { ...type.small, color: colors.muted },
  pauseChip: { borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: space.md, paddingVertical: 6 },
  pauseChipText: { ...type.small, color: colors.text, fontWeight: '700' },
  cameraBody: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  listBody: { flex: 1 },
  quickRow: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.md },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'space-between', alignItems: 'center', padding: space.lg },
  overlayHint: {
    ...type.small,
    color: colors.onDark,
    backgroundColor: DARK_PILL,
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    overflow: 'hidden',
    textAlign: 'center',
  },
  frame: { width: '84%', height: '40%', borderColor: colors.accent, borderWidth: 3, borderRadius: radius.sm },
  shutterRow: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  shutter: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 58, height: 58, borderRadius: 29, borderColor: colors.accentText, borderWidth: 3 },
  toast: { position: 'absolute', top: 56, alignSelf: 'center', backgroundColor: colors.accent, paddingHorizontal: space.lg, paddingVertical: 9, borderRadius: radius.pill },
  toastText: { ...type.section, color: colors.accentText },
  banner: { marginHorizontal: space.md, marginBottom: space.sm, paddingHorizontal: space.md, paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 4 },
  bannerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  bannerText: { ...type.small, color: colors.text, flex: 1 },
  bannerLink: { ...type.small, color: colors.textSecondary, textDecorationLine: 'underline' },
  bannerLines: { marginTop: 4, gap: 2 },
  bannerLine: { ...type.small, color: colors.muted },
  planOk: { ...type.small, color: colors.textSecondary },
  planNew: { ...type.small, color: colors.muted },
  chooseTitle: { ...type.title, color: colors.text, marginBottom: 2 },
  chooseSub: { ...type.small, color: colors.muted, marginBottom: space.md },
  chooseRow: { padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, marginBottom: space.sm, gap: 2 },
  chooseRowOn: { borderColor: colors.accent },
  peekBtn: { paddingVertical: 10 },
  peekGhost: { backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.border },
  peekGhostText: { ...type.section, color: colors.text },
  countBadge: { minWidth: 40, height: 40, borderRadius: 20, paddingHorizontal: 8, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  countText: { ...type.title, color: colors.accentText },
  panelHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.md },
  link: { ...type.section, fontSize: 17, color: colors.text, textDecorationLine: 'underline', textDecorationColor: colors.accent },
  linkDisabled: { opacity: 0.35 },
  savedHint: { ...type.small, color: colors.textSecondary, paddingHorizontal: space.lg, paddingBottom: space.sm },
  empty: { ...type.body, color: colors.muted, textAlign: 'center', padding: space.xl },
  row: { marginHorizontal: space.md, marginBottom: space.sm, backgroundColor: colors.card, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.border },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowHeadText: { flex: 1, gap: 2 },
  rowTitle: { ...type.bodyStrong, color: colors.text },
  rowSub: { ...type.small, color: colors.muted },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  sheetBtn: { marginTop: space.sm },
  chip: { borderColor: colors.border, borderWidth: 1.5, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 8, backgroundColor: colors.card },
  chipText: { ...type.small, color: colors.text, fontWeight: '600' },
  chipPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipPrimaryText: { ...type.small, color: colors.accentText, fontWeight: '700' },
  cameraNotice: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay, padding: space.xl, gap: space.md },
  cameraNoticeText: { ...type.body, color: colors.onDark, textAlign: 'center' },
  noticeBtn: { flex: 0, alignSelf: 'stretch' },
  typedRow: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md, paddingBottom: space.sm },
  typedInput: { flex: 1, minWidth: 0, backgroundColor: colors.card, color: colors.text, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 10, fontSize: 16, borderWidth: 1.5, borderColor: colors.rule },
  typedBtn: { flex: 0, flexShrink: 0, minWidth: 96, paddingVertical: 12 },
  batchRow: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.sm, borderTopWidth: 1, borderTopColor: colors.border },
  batchText: { fontSize: 16 },
  batchBtn: { flex: 1, paddingVertical: 10 },
  btnDanger: { backgroundColor: colors.dangerSoft },
  btnDangerText: { ...type.section, color: colors.danger },
  removeX: { color: colors.muted, fontSize: 18, paddingHorizontal: 4 },
  btn: { flex: 1, borderRadius: radius.md, paddingVertical: 14, paddingHorizontal: space.lg, alignItems: 'center' },
  btnGhost: { backgroundColor: DARK_PILL, flex: 0 },
  btnGhostText: { ...type.section, color: colors.onDark },
  btnPrimary: { backgroundColor: colors.accent },
  btnPrimaryText: { ...type.section, fontSize: 18, color: colors.accentText },
}));
