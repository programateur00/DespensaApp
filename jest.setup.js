// Módulos nativos simulados. Los tests controlan la cámara a través de globalThis.
jest.mock('react-native-vision-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    Camera: props => {
      globalThis.__cameraProps = props;
      return React.createElement(View, { testID: 'camera', isActive: props.isActive });
    },
    usePhotoOutput: () => ({ capturePhotoToFile: (...a) => globalThis.__capture(...a) }),
    useCameraPermission: () => globalThis.__permission,
  };
});

jest.mock('react-native-vision-camera-barcode-scanner', () => ({
  useBarcodeScannerOutput: p => {
    // Los tests disparan lecturas como [{ value, type }]; el lector real entrega Barcode con rawValue.
    globalThis.__scanHandler = objs => p.onBarcodeScanned(objs.map(o => ({ rawValue: o.value, format: o.type })));
    globalThis.__scannerError = p.onError;
    return { kind: 'barcode-output' };
  },
}));

jest.mock('@react-native-async-storage/async-storage', () => {
  const map = new Map();
  return {
    __esModule: true,
    default: {
      getItem: async k => (map.has(k) ? map.get(k) : null),
      setItem: async (k, v) => {
        map.set(k, v);
      },
      removeItem: async k => {
        map.delete(k);
      },
      getAllKeys: async () => [...map.keys()],
      getMany: async keys => Object.fromEntries(keys.map(k => [k, map.has(k) ? map.get(k) : null])),
    },
  };
});

jest.mock('@react-native-ml-kit/text-recognition', () => ({
  __esModule: true,
  default: { recognize: async () => ({ text: '' }) },
}));

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
