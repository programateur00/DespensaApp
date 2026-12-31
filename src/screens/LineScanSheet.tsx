import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, StyleSheet, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import { useBarcodeScannerOutput } from 'react-native-vision-camera-barcode-scanner';
import type { Barcode, TargetBarcodeFormat } from 'react-native-vision-camera-barcode-scanner';
import { LabelReadResult, manualLabelResult, readNutritionLabel, RecognizeText } from '../core/labelReader';
import { createLineScan } from '../core/lineScan';
import type { OffClient } from '../core/openfoodfacts';
import { registerProductFromLabel } from '../core/resolver';
import type { ProductStore } from '../core/store';
import type { Product } from '../core/types';
import { ConfirmedLabel, ConfirmLabelCard } from '../ui/ConfirmLabelCard';
import { Icon } from '../ui/icons';
import { Button, Chip } from '../ui/kit';
import { Text, TextInput } from '../ui/text';
import { colors, radius, space, type, themed } from '../ui/theme';

export interface LineScanServices {
  off: OffClient;
  store: ProductStore;
  recognizeText: RecognizeText;
}

export type LineScanMode = 'code' | 'table';

// Constante a nivel de módulo: la cámara recrea la salida si esta lista cambia de referencia.
const BARCODE_FORMATS: TargetBarcodeFormat[] = ['ean-13', 'ean-8', 'upc-a'];

const REASON_TEXT = {
  not_found: 'Ese código no está en OpenFoodFacts: hazle foto a la tabla nutricional.',
  incomplete: 'A ese código le faltan datos nutricionales: hazle foto a la tabla.',
  lookup_failed: 'No se pudo consultar OpenFoodFacts: hazle foto a la tabla o prueba otra vez.',
} as const;

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

interface TableContext {
  barcode?: string;
  partial?: Product;
}

interface PendingLabel {
  label: LabelReadResult;
  initial: { name: string; brand: string; packageSize: number | null };
}

/**
 * Escanea UN producto para una línea de Comer a la que le faltan datos, sin salir de Comer:
 * código de barras (OpenFoodFacts) o foto de la tabla nutricional (OCR del móvil). Lo que se consigue se guarda
 * para siempre y se entrega con `onProduct`. Se monta solo mientras está abierta: así la cámara solo está encendida entonces.
 */
export function LineScanSheet(props: {
  /** Lo que dijo el usuario ("yogur griego"): rotula la pantalla y precarga el nombre de la ficha. */
  query: string;
  initialMode: LineScanMode;
  services: LineScanServices;
  onClose: () => void;
  onProduct: (product: Product) => void;
}) {
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  // Una ventana a pantalla completa (Android moderno) llega hasta debajo de la barra de estado y la de navegación.
  const insets = useSafeAreaInsets();

  const askedRef = useRef(false);
  useEffect(() => {
    if (hasPermission || !canRequestPermission || askedRef.current) return;
    askedRef.current = true;
    Promise.resolve()
      .then(() => requestPermission())
      .catch(() => {});
  }, [hasPermission, canRequestPermission, requestPermission]);

  return (
    <Modal visible animationType="slide" onRequestClose={props.onClose}>
      <View style={[s.root, { paddingBottom: insets.bottom }]} testID="line-scan">
        <View style={[s.top, { paddingTop: insets.top + space.md }]}>
          <View style={s.topText}>
            <Text style={s.title} numberOfLines={1}>
              Escanear
            </Text>
            <Text style={s.subtitle} numberOfLines={1} testID="line-scan-query">{`«${props.query}»`}</Text>
          </View>
          <Pressable testID="line-scan-close" onPress={props.onClose} hitSlop={12} accessibilityLabel="Cerrar">
            <Icon name="close" color={colors.text} size={26} />
          </Pressable>
        </View>

        {hasPermission ? (
          <Body {...props} />
        ) : (
          <View style={s.gate} testID="line-scan-permission">
            <Text style={s.gateTitle}>Necesito la cámara</Text>
            <Text style={s.gateText}>Para leer el código de barras o la tabla nutricional del producto.</Text>
            <Button
              testID="line-scan-permission-btn"
              label={canRequestPermission ? 'Dar permiso de cámara' : 'Abrir ajustes del móvil'}
              onPress={() => (canRequestPermission ? requestPermission() : Linking.openSettings())}
            />
          </View>
        )}
      </View>
    </Modal>
  );
}

function Body({ query, initialMode, services, onProduct }: React.ComponentProps<typeof LineScanSheet>) {
  const lineScan = useMemo(() => createLineScan({ store: services.store, off: services.off }), [services.store, services.off]);

  const [mode, setMode] = useState<LineScanMode>(initialMode);
  const [table, setTable] = useState<TableContext>({});
  const [pending, setPending] = useState<PendingLabel | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [cameraState, setCameraState] = useState<{ status: 'starting' | 'ready' | 'error'; error?: string }>({ status: 'starting' });
  const [cameraKey, setCameraKey] = useState(0);

  const modeRef = useRef(mode);
  const doneRef = useRef(false);
  modeRef.current = mode;

  const finish = useCallback(
    (product: Product) => {
      if (doneRef.current) return;
      doneRef.current = true;
      Vibration.vibrate(40);
      onProduct(product);
    },
    [onProduct],
  );

  const handleCode = useCallback(
    async (raw: string): Promise<'ok' | 'invalid' | 'duplicate'> => {
      const ev = await lineScan.handleCode(raw);
      if (ev.type === 'ignored') return ev.reason;
      if (ev.type === 'resolved') {
        finish(ev.product);
        return 'ok';
      }
      // OpenFoodFacts no lo tiene (o está incompleto): se sigue con la tabla, recordando el código y lo que sí trae.
      setTable({ barcode: ev.barcode, partial: ev.partial });
      setMode('table');
      setMessage(REASON_TEXT[ev.reason]);
      return 'ok';
    },
    [lineScan, finish],
  );

  const onBarcodeScanned = useCallback(
    (barcodes: Barcode[]) => {
      if (modeRef.current !== 'code' || doneRef.current) return;
      for (const b of barcodes) {
        if (b.rawValue) handleCode(b.rawValue).catch(() => {});
      }
    },
    [handleCode],
  );
  const onScannerError = useCallback((e: Error) => setMessage(`Error del lector de códigos: ${e.message}`), []);
  const onPreviewStarted = useCallback(() => setCameraState({ status: 'ready' }), []);
  const onCameraError = useCallback(
    (e: unknown) => setCameraState({ status: 'error', error: e instanceof Error ? e.message : String(e) }),
    [],
  );

  const scannerOutput = useBarcodeScannerOutput({ barcodeFormats: BARCODE_FORMATS, onBarcodeScanned, onError: onScannerError });
  const photoOutput = usePhotoOutput();
  const outputs = useMemo(() => [scannerOutput, photoOutput], [scannerOutput, photoOutput]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message]);

  async function submitTyped() {
    const code = typed.trim();
    if (!code) return;
    const r = await handleCode(code);
    if (r === 'invalid') setMessage('Código no válido: revisa los dígitos (EAN-13, EAN-8 o UPC)');
    else if (r === 'duplicate') setMessage('Ese código ya se está buscando');
  }

  function chooseMode(next: LineScanMode) {
    if (next === mode) return;
    if (next === 'code') {
      lineScan.reset();
      setTable({});
    }
    setMessage(null);
    setMode(next);
  }

  function openConfirm(label: LabelReadResult) {
    setPending({
      label,
      initial: {
        name: table.partial?.name ?? capitalize(query),
        brand: table.partial?.brand ?? '',
        packageSize: table.partial?.packageSize ?? null,
      },
    });
  }

  async function takePhoto() {
    if (busy) return;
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
      openConfirm(label);
    } catch {
      setMessage('No se pudo hacer la foto. Inténtalo de nuevo o escribe los valores a mano.');
    } finally {
      setBusy(false);
    }
  }

  async function saveLabel(value: ConfirmedLabel) {
    if (!pending) return;
    try {
      const product = await registerProductFromLabel(
        {
          barcode: table.barcode,
          name: value.name,
          brand: value.brand,
          packageSize: value.packageSize,
          label: pending.label,
          confirmedMacros: value.confirmedMacros,
          basis: value.basis,
        },
        services.store,
      );
      finish(product);
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    }
  }

  if (pending) {
    return <ConfirmLabelCard label={pending.label} initial={pending.initial} onSave={saveLabel} onCancel={() => setPending(null)} />;
  }

  return (
    <View style={s.body}>
      <View style={s.modes}>
        <Chip testID="mode-code" label="Código de barras" selected={mode === 'code'} onPress={() => chooseMode('code')} />
        <Chip testID="mode-table" label="Foto de la tabla" selected={mode === 'table'} onPress={() => chooseMode('table')} />
      </View>

      <View style={s.cameraArea}>
        <Camera
          key={cameraKey}
          style={StyleSheet.absoluteFill}
          device="back"
          isActive
          outputs={outputs}
          resizeMode="cover"
          onPreviewStarted={onPreviewStarted}
          onError={onCameraError}
        />

        {cameraState.status === 'starting' && (
          <View style={s.notice} pointerEvents="none" testID="line-scan-starting">
            <ActivityIndicator color={colors.onDark} />
            <Text style={s.noticeText}>Iniciando la cámara…</Text>
          </View>
        )}
        {cameraState.status === 'error' && (
          <View style={s.notice} testID="line-scan-camera-error">
            <Text style={s.noticeText}>{`No se pudo abrir la cámara.\n${cameraState.error ?? ''}`}</Text>
            <Button
              label="Reintentar cámara"
              onPress={() => {
                setCameraState({ status: 'starting' });
                setCameraKey((k) => k + 1);
              }}
            />
          </View>
        )}

        {mode === 'code' ? (
          <View style={s.overlay} pointerEvents="none">
            <Text style={s.hint}>Apunta al código de barras</Text>
          </View>
        ) : (
          <View style={s.overlay} pointerEvents="box-none">
            <Text style={s.hint}>Encuadra la tabla nutricional (valores por 100 g) y pulsa el botón</Text>
            <View style={s.frame} pointerEvents="none" />
            <View style={s.shutterRow}>
              <Pressable testID="line-scan-type" style={s.ghost} onPress={() => openConfirm(manualLabelResult())}>
                <Text style={s.ghostText}>Teclear</Text>
              </Pressable>
              <Pressable testID="line-scan-shutter" style={s.shutter} onPress={takePhoto} disabled={busy} accessibilityLabel="Hacer foto">
                {busy ? <ActivityIndicator color={colors.accentText} /> : <View style={s.shutterInner} />}
              </Pressable>
              <View style={s.ghostSpacer} />
            </View>
          </View>
        )}

        {message !== null && (
          <View style={s.toast} pointerEvents="none" testID="line-scan-toast">
            <Text style={s.toastText}>{message}</Text>
          </View>
        )}
      </View>

      {mode === 'code' ? (
        <View style={s.typedRow}>
          <TextInput
            testID="input-linecode"
            style={s.typedInput}
            value={typed}
            onChangeText={setTyped}
            placeholder="O teclea el código de barras"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            maxLength={14}
            onSubmitEditing={submitTyped}
            returnKeyType="search"
          />
          <Button testID="btn-linecode" label="Buscar" onPress={submitTyped} style={s.typedBtn} />
        </View>
      ) : (
        <Text style={s.tableNote} testID="line-scan-table-note">
          {table.barcode ? `Código ${table.barcode}: se guardará con esta tabla.` : 'Sin código: se guardará como producto sin código de barras.'}
        </Text>
      )}
    </View>
  );
}

const DARK_PILL = 'rgba(16,27,59,0.74)';

const s = themed(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    top: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
    topText: { flex: 1, minWidth: 0 },
    title: { ...type.largeTitle, color: colors.text },
    subtitle: { ...type.body, color: colors.textSecondary },
    body: { flex: 1 },
    modes: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
    cameraArea: { flex: 1, backgroundColor: '#000' },
    overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'space-between', alignItems: 'center', padding: space.lg },
    hint: { ...type.small, color: colors.onDark, backgroundColor: DARK_PILL, paddingHorizontal: space.md, paddingVertical: 8, borderRadius: radius.pill, overflow: 'hidden', textAlign: 'center' },
    frame: { width: '84%', height: '40%', borderColor: colors.accent, borderWidth: 3, borderRadius: radius.sm },
    shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
    shutter: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    shutterInner: { width: 58, height: 58, borderRadius: 29, borderColor: colors.accentText, borderWidth: 3 },
    ghost: { width: 96, backgroundColor: DARK_PILL, borderRadius: radius.md, paddingVertical: 14, alignItems: 'center' },
    ghostText: { ...type.section, color: colors.onDark },
    ghostSpacer: { width: 96 },
    toast: { position: 'absolute', top: 56, left: space.lg, right: space.lg, alignSelf: 'center', backgroundColor: colors.accent, paddingHorizontal: space.lg, paddingVertical: 9, borderRadius: radius.md },
    toastText: { ...type.small, color: colors.accentText, fontWeight: '700', textAlign: 'center' },
    notice: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay, padding: space.xl, gap: space.md },
    noticeText: { ...type.body, color: colors.onDark, textAlign: 'center' },
    typedRow: { flexDirection: 'row', gap: space.sm, padding: space.md, alignItems: 'center' },
    typedInput: { flex: 1, minWidth: 0, backgroundColor: colors.card, color: colors.text, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 10, fontSize: 16, borderWidth: 1.5, borderColor: colors.rule },
    typedBtn: { flexShrink: 0, minWidth: 96 },
    tableNote: { ...type.small, color: colors.textSecondary, padding: space.md, textAlign: 'center' },
    gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md },
    gateTitle: { ...type.title, color: colors.text, textAlign: 'center' },
    gateText: { ...type.body, color: colors.muted, textAlign: 'center' },
  }),
);
