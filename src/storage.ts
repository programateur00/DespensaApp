import AsyncStorage from '@react-native-async-storage/async-storage';
import type { DismissedStorage } from './core/dismissed';
import type { FoodLogEntry, FoodLogStorage } from './core/foodLog';
import type { PantryItem, PantryStorage } from './core/pantry';
import type { Recipe, RecipeStorage } from './core/recipes';
import type { ProductStore } from './core/store';
import type { SettingStorage } from './core/settings';
import type { ThemeStorage } from './core/themeMode';
import type { Product } from './core/types';

const KEY = (id: string) => `product:${id}`;

/** Productos aprendidos (escaneados o dados de alta desde la tabla), guardados en el móvil. */
export const asyncStorageProductStore: ProductStore = {
  async getByBarcode(barcode) {
    const raw = await AsyncStorage.getItem(KEY(barcode));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Product;
    } catch {
      return null; // dato corrupto: se vuelve a consultar como si no existiera
    }
  },
  async put(product) {
    await AsyncStorage.setItem(KEY(product.id), JSON.stringify(product));
  },
  async remove(id) {
    await AsyncStorage.removeItem(KEY(id));
  },
  async list() {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('product:'));
    if (keys.length === 0) return [];
    const raw = await AsyncStorage.getMany(keys);
    const out: Product[] = [];
    for (const v of Object.values(raw)) {
      if (!v) continue;
      try {
        out.push(JSON.parse(v) as Product);
      } catch {
        // dato corrupto: se salta
      }
    }
    return out;
  },
};

const PANTRY_KEY = 'pantry:v1';

/** La despensa entera se guarda como una lista en el móvil. */
export const asyncStoragePantry: PantryStorage = {
  async load() {
    const raw = await AsyncStorage.getItem(PANTRY_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      // Formato anterior (solo productos escaneados): {id, product, quantity, addedAt} sin nombre ni unidad.
      // Una entrada suelta rota (null, un número…) se salta; antes hacía fallar la lectura y se perdía la despensa entera.
      return parsed.filter((i: any) => !!i && typeof i === 'object').map((i: any) => ({ ...i, name: i.name ?? i.product?.name ?? 'Producto', unit: i.unit ?? 'unidad' })) as PantryItem[];
    } catch {
      return []; // dato corrupto: se empieza vacía en vez de romper la app
    }
  },
  async save(items) {
    await AsyncStorage.setItem(PANTRY_KEY, JSON.stringify(items));
  },
};

/** Una lista de ids guardada en una clave del móvil. */
function idList(key: string): DismissedStorage {
  return {
    async load() {
      const raw = await AsyncStorage.getItem(key);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
      } catch {
        return [];
      }
    },
    async save(ids) {
      await AsyncStorage.setItem(key, JSON.stringify(ids));
    },
  };
}

/** Tickets que el usuario ha descartado, para que no vuelvan a aparecer. */
export const asyncStorageDismissedTickets = idList('tickets:dismissed:v1');

/** Tickets ya añadidos a la despensa, aunque sus líneas se hayan gastado. */
export const asyncStorageAddedTickets = idList('tickets:added:v1');

const FOOD_LOG_KEY = 'foodlog:v1';

/** El diario de comidas, guardado en el móvil. */
export const asyncStorageFoodLog: FoodLogStorage = {
  async load() {
    const raw = await AsyncStorage.getItem(FOOD_LOG_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as FoodLogEntry[]) : [];
    } catch {
      return [];
    }
  },
  async save(entries) {
    await AsyncStorage.setItem(FOOD_LOG_KEY, JSON.stringify(entries));
  },
};

const RECIPES_KEY = 'recipes:v1';

/** Tus recetas, guardadas en el móvil. */
export const asyncStorageRecipes: RecipeStorage = {
  async load() {
    const raw = await AsyncStorage.getItem(RECIPES_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as Recipe[]) : [];
    } catch {
      return [];
    }
  },
  async save(recipes) {
    await AsyncStorage.setItem(RECIPES_KEY, JSON.stringify(recipes));
  },
};

/** Modo de color elegido (Auto, Claro, Oscuro). */
export const asyncStorageTheme: ThemeStorage = {
  load: () => AsyncStorage.getItem('theme:v1'),
  save: (mode) => AsyncStorage.setItem('theme:v1', mode),
};

/** ¿Usar despensa? ("1" sí, "0" solo escanear). */
export const asyncStorageUsePantry: SettingStorage = {
  load: () => AsyncStorage.getItem('usepantry:v1'),
  save: (raw) => AsyncStorage.setItem('usepantry:v1', raw),
};

/** Perfil de la persona (JSON): de él sale el objetivo diario. */
export const asyncStorageProfile: SettingStorage = {
  load: () => AsyncStorage.getItem('profile:v1'),
  save: (raw) => AsyncStorage.setItem('profile:v1', raw),
};
