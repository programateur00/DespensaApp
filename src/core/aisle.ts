/* eslint-disable no-bitwise -- conversión de colores hexadecimales */
import { normalizeText, STOPWORDS } from './foodText';

/**
 * Pasillos del súper: cada producto cae en uno. Sirve para agrupar la despensa y dar color a cada cosa.
 * Se deduce del nombre (y de las categorías de OpenFoodFacts si las hay) y se puede corregir a mano en la ficha.
 */
export type AisleId = 'lacteos' | 'fruta' | 'carne' | 'pan' | 'bebidas' | 'dulces' | 'despensa' | 'hogar' | 'otros';

export interface AisleMeta {
  id: AisleId;
  label: string;
  color: string;
  /** Fondo suave para etiquetas. */
  soft: string;
}

export const AISLES: Record<AisleId, AisleMeta> = {
  lacteos: { id: 'lacteos', label: 'Lácteos y huevos', color: '#3B6CF2', soft: 'rgba(59,108,242,0.12)' },
  fruta: { id: 'fruta', label: 'Fruta y verdura', color: '#18965A', soft: 'rgba(24,150,90,0.12)' },
  carne: { id: 'carne', label: 'Carne y pescado', color: '#E8436E', soft: 'rgba(232,67,110,0.12)' },
  pan: { id: 'pan', label: 'Pan y cereales', color: '#C98400', soft: 'rgba(201,132,0,0.14)' },
  bebidas: { id: 'bebidas', label: 'Bebidas', color: '#0E93A8', soft: 'rgba(14,147,168,0.12)' },
  dulces: { id: 'dulces', label: 'Dulces y snacks', color: '#7C45E8', soft: 'rgba(124,69,232,0.12)' },
  despensa: { id: 'despensa', label: 'Despensa', color: '#5B6475', soft: 'rgba(91,100,117,0.13)' },
  hogar: { id: 'hogar', label: 'Hogar', color: '#9A6A3A', soft: 'rgba(154,106,58,0.14)' },
  otros: { id: 'otros', label: 'Otros', color: '#8A90A0', soft: 'rgba(138,144,160,0.15)' },
};

const DARK: Record<AisleId, string> = {
  lacteos: '#7399FF',
  fruta: '#3DD68C',
  carne: '#FF7094',
  pan: '#EBA91F',
  bebidas: '#2FC6DB',
  dulces: '#A883FF',
  despensa: '#A3ABC0',
  hogar: '#CFA070',
  otros: '#A2A8BA',
};
const LIGHT: Record<AisleId, { color: string; soft: string }> = Object.fromEntries(
  (Object.keys(AISLES) as AisleId[]).map((id) => [id, { color: AISLES[id].color, soft: AISLES[id].soft }]),
) as Record<AisleId, { color: string; soft: string }>;

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Cambia los colores de los pasillos según el modo (en oscuro, más claros para que se lean). */
export function setAisleScheme(scheme: 'light' | 'dark') {
  for (const id of Object.keys(AISLES) as AisleId[]) {
    if (scheme === 'dark') {
      AISLES[id].color = DARK[id];
      AISLES[id].soft = rgba(DARK[id], 0.18);
    } else {
      AISLES[id].color = LIGHT[id].color;
      AISLES[id].soft = LIGHT[id].soft;
    }
  }
}

/** Orden en que se recorren los pasillos. */
export const AISLE_ORDER: AisleId[] = ['fruta', 'carne', 'lacteos', 'pan', 'despensa', 'dulces', 'bebidas', 'hogar', 'otros'];

const WORDS: Record<Exclude<AisleId, 'otros'>, string[]> = {
  lacteos: [
    'llet', 'formatge', 'formatges', 'iogurt', 'iogurts', 'ous', 'ou', 'mantega', 'nata', 'mató', 'requesó', 'nates', 'gelatina',
    'leche', 'yogur', 'yogures', 'yoghurt', 'queso', 'quesos', 'mantequilla', 'nata', 'kefir', 'huevo', 'huevos', 'requeson',
    'mozzarella', 'cuajada', 'flan', 'natillas', 'skyr', 'burgos', 'parmesano', 'feta', 'margarina', 'lacteo', 'lacteos',
    'milk', 'cheese', 'yogurt', 'butter', 'cream', 'eggs', 'dairy', 'dairies',
  ],
  fruta: [
    'mongetes', 'tomàquet', 'tomàquets', 'ceba', 'cebes', 'all', 'alls', 'pastanaga', 'pastanagues', 'enciam', 'fruita', 'verdura', 'verdures', 'poma', 'pomes', 'plàtan', 'plàtans', 'taronja', 'taronges', 'llimona', 'raïm', 'maduixa', 'maduixes', 'nabiu', 'nabius', 'albergínia', 'carbassó', 'pebrot', 'pebrots', 'bròquil', 'xampinyons', 'espinacs', 'cogombre', 'alvocat', 'meló', 'síndria', 'préssec',
    'manzana', 'platano', 'banana', 'naranja', 'mandarina', 'limon', 'pera', 'uva', 'uvas', 'fresa', 'fresas', 'melon', 'sandia',
    'melocoton', 'kiwi', 'piña', 'aguacate', 'tomate', 'tomates', 'lechuga', 'cebolla', 'cebollas', 'ajo', 'ajos', 'patata',
    'patatas', 'zanahoria', 'zanahorias', 'pimiento', 'pimientos', 'pepino', 'calabacin', 'berenjena', 'brocoli', 'coliflor',
    'espinaca', 'espinacas', 'champiñon', 'champiñones', 'setas', 'ensalada', 'verdura', 'verduras', 'fruta', 'frutas', 'puerro',
    'judias', 'guisantes', 'maiz', 'rucula', 'canonigos', 'frutos', 'arandanos', 'frambuesas', 'cereza', 'cerezas', 'ciruela',
    'higos', 'granada', 'mango', 'coco', 'apio', 'remolacha', 'calabaza', 'boniato', 'esparragos', 'alcachofa', 'fruits',
    'vegetables', 'fruit', 'vegetable', 'potatoes', 'tomatoes', 'salad',
  ],
  carne: [
    'pollastre', 'vedella', 'porc', 'pernil', 'botifarra', 'salsitxes', 'salsitxa', 'hamburguesa', 'hamburgueses', 'peix', 'tonyina', 'salmó', 'lluç', 'bacallà', 'gambes', 'llagostins', 'calamars', 'sardines', 'musclos', 'pop', 'pit', 'cuixa', 'cuixes', 'burger', 'meat', 'gall', 'embotit', 'xoriço',
    'pollo', 'pavo', 'ternera', 'cerdo', 'cordero', 'jamon', 'chorizo', 'salchicha', 'salchichas', 'lomo', 'bacon', 'panceta',
    'hamburguesa', 'hamburguesas', 'carne', 'carnes', 'filete', 'filetes', 'pechuga', 'muslo', 'muslos', 'albondigas', 'fiambre',
    'salchichon', 'mortadela', 'morcilla', 'pescado', 'pescados', 'salmon', 'atun', 'merluza', 'bacalao', 'gambas', 'langostinos',
    'calamar', 'calamares', 'sardinas', 'anchoas', 'mejillones', 'pulpo', 'marisco', 'sepia', 'lubina', 'dorada', 'trucha',
    'surimi', 'caballa', 'meat', 'fish', 'chicken', 'beef', 'pork', 'ham', 'sausage', 'seafood', 'tuna',
  ],
  pan: [
    'pa', 'pans', 'croissants', 'croissant', 'galeta', 'cereals', 'civada', 'farina', 'torrades', 'brioix', 'brioixos', 'ensaïmada', 'magdalenes', 'coca', 'rebosteria',
    'pan', 'panes', 'baguette', 'tostadas', 'tostada', 'bollo', 'bollos', 'croissant', 'croissants', 'cereales', 'cereal', 'avena',
    'muesli', 'granola', 'harina', 'tortitas', 'wrap', 'wraps', 'tortilla', 'bizcocho', 'magdalenas', 'magdalena', 'panecillo',
    'panecillos', 'biscotes', 'cracker', 'crackers', 'copos', 'bread', 'cereals', 'oats', 'bakery',
  ],
  bebidas: [
    'aigua', 'aigües', 'suc', 'sucs', 'cervesa', 'cerveses', 'vi', 'vins', 'refresc', 'refrescs', 'cafè', 'cafés', 'infusió', 'tònica', 'begudes', 'beguda',
    'agua', 'zumo', 'zumos', 'refresco', 'refrescos', 'cola', 'cerveza', 'cervezas', 'vino', 'vinos', 'bebida', 'bebidas',
    'tonica', 'gaseosa', 'cafe', 'te', 'infusion', 'infusiones', 'sidra', 'cava', 'licor', 'whisky', 'ginebra', 'vodka', 'ron',
    'isotonica', 'energetica', 'batido', 'horchata', 'water', 'juice', 'beer', 'wine', 'soda', 'beverage', 'beverages', 'drinks',
  ],
  dulces: [
    'xocolata', 'xocolates', 'galetes', 'caramels', 'xiclets', 'gelat', 'gelats', 'cornet', 'cornets', 'bombons', 'torró', 'mel', 'melmelada', 'pastís', 'pastissos', 'tortell', 'llaminadures', 'crispetes', 'crispetes',
    'chocolate', 'chocolates', 'galletas', 'galleta', 'caramelos', 'chicles', 'helado', 'helados', 'bombones', 'turron', 'snack',
    'snacks', 'patatas fritas', 'gominolas', 'chuches', 'palomitas', 'nachos', 'cacao', 'barrita', 'barritas', 'mermelada',
    'miel', 'nutella', 'crema de cacao', 'donuts', 'pastel', 'pasteles', 'tarta', 'tartas', 'polvorones', 'sobaos', 'cookies',
    'chocolate', 'candy', 'biscuits', 'snacks', 'sweets', 'chips', 'ice cream',
  ],
  despensa: [
    'arròs', 'pasta', 'espaguetis', 'spaghetti', 'macarró', 'macarrons', 'fideus', 'llenties', 'cigrons', 'mongeta seca', 'llegums', 'oli', 'vinagre', 'sucre', 'sal', 'conserva', 'conserves', 'salsa', 'salses', 'brou', 'sopa', 'puré', 'espècies', 'maionesa', 'ketchup', 'mostassa', 'fruits secs', 'ametlles', 'nous', 'cacauets', 'olives', 'pizza', 'congelat', 'congelats', 'quinoa', 'cuscús', 'llevat',
    'arroz', 'pasta', 'espaguetis', 'macarrones', 'fideos', 'lentejas', 'garbanzos', 'alubias', 'legumbres', 'aceite', 'vinagre',
    'sal', 'azucar', 'conserva', 'conservas', 'salsa', 'salsas', 'tomate frito', 'caldo', 'sopa', 'pure', 'especias', 'pimenton',
    'mayonesa', 'ketchup', 'mostaza', 'frutos secos', 'almendras', 'nueces', 'cacahuetes', 'pistachos', 'aceitunas', 'encurtidos',
    'pizza', 'congelado', 'congelados', 'quinoa', 'cuscus', 'levadura', 'rice', 'oil', 'sauce', 'beans', 'pasta', 'canned',
  ],
  hogar: [
    'paper', 'cuina', 'higiènic', 'detergent', 'suavitzant', 'lleixiu', 'rentaplats', 'tovallons', 'bosses', 'netejador', 'sabó', 'xampú', 'desodorant', 'dentifrici', 'compreses', 'mocadors', 'bolquers', 'tovalloletes', 'esponja', 'baieta', 'pilas', 'bombeta',
    'detergente', 'suavizante', 'lejia', 'fregasuelos', 'lavavajillas', 'papel', 'servilletas', 'bolsas', 'limpiador', 'limpiacristales',
    'jabon', 'gel', 'champu', 'acondicionador', 'desodorante', 'dentifrico', 'pasta de dientes', 'cepillo', 'compresas', 'panuelos',
    'panales', 'toallitas', 'esponja', 'estropajo', 'bayeta', 'insecticida', 'ambientador', 'pilas', 'bombilla', 'cuchillas',
  ],
};

// Frases que mandan sobre cualquier palabra suelta ("tomate frito" no es verdura, "pan rallado" no es pan).
const PHRASES: [string, AisleId][] = [
  ['paper cuina', 'hogar'],
  ['paper higienic', 'hogar'],
  ['oli de gira sol', 'despensa'],
  ['oli de oliva', 'despensa'],
  ['pit de pollastre', 'carne'],
  ['pit sencer', 'carne'],
  ['burger meat', 'carne'],
  ['tomaquet fregit', 'despensa'],
  ['pa ratllat', 'despensa'],
  ['patates fregides', 'dulces'],
  ['xocolata amb llet', 'dulces'],
  ['pasta de dents', 'hogar'],
  ['en conserva', 'despensa'],
  ['tomate frito', 'despensa'],
  ['pan rallado', 'despensa'],
  ['patatas fritas', 'dulces'],
  ['papas fritas', 'dulces'],
  ['leche de coco', 'despensa'],
  ['crema de cacao', 'dulces'],
  ['chocolate con leche', 'dulces'],
  ['pasta de dientes', 'hogar'],
  ['papel higienico', 'hogar'],
  ['papel de cocina', 'hogar'],
  ['en lata', 'despensa'],
  ['en conserva', 'despensa'],
  ['frutos secos', 'despensa'],
  ['caldo de pollo', 'despensa'],
  ['aceite de oliva', 'despensa'],
  ['agua de coco', 'bebidas'],
  ['bebida vegetal', 'bebidas'],
  ['galletas', 'dulces'],
  ['tarta de queso', 'dulces'],
];

const PRIORITY: Exclude<AisleId, 'otros'>[] = ['dulces', 'lacteos', 'carne', 'fruta', 'pan', 'bebidas', 'despensa', 'hogar'];

const singleWords = new Map<string, Exclude<AisleId, 'otros'>[]>();
for (const id of PRIORITY) {
  for (const w of WORDS[id]) {
    if (w.includes(' ')) continue;
    const key = normalizeText(w);
    const list = singleWords.get(key) ?? [];
    if (!list.includes(id)) list.push(id);
    singleWords.set(key, list);
  }
}

const stem = (w: string) => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

function scoreText(text: string, weightFirst: number, weightRest: number, scores: Map<AisleId, number>) {
  const norm = normalizeText(text);
  if (!norm) return;
  const tokens = norm.split(' ').filter((t) => t && !STOPWORDS.has(t));
  tokens.forEach((t, i) => {
    const hits = singleWords.get(t) ?? singleWords.get(stem(t)) ?? [];
    const w = i === 0 ? weightFirst : weightRest;
    for (const id of hits) scores.set(id, (scores.get(id) ?? 0) + w);
  });
}

function categoryTexts(categories?: string | string[] | null): string[] {
  if (!categories) return [];
  const list = Array.isArray(categories) ? categories : categories.split(',');
  return list.map((c) => c.trim().replace(/^[a-z]{2}:/i, '').replace(/-/g, ' ')).filter(Boolean);
}

/** Pasillo de un producto según su nombre y, si se conocen, las categorías de OpenFoodFacts. */
export function aisleOf(name: string, categories?: string | string[] | null): AisleId {
  const norm = normalizeText(name);
  for (const [phrase, id] of PHRASES) if (norm.includes(phrase)) return id;

  const scores = new Map<AisleId, number>();
  scoreText(name, 3, 1.5, scores);
  const cats = categoryTexts(categories);
  cats.forEach((c, i) => {
    // La última categoría es la más concreta.
    const w = i === cats.length - 1 ? 1.4 : 0.6;
    scoreText(c, w, w, scores);
  });

  let best: AisleId = 'otros';
  let bestScore = 0;
  for (const id of PRIORITY) {
    const s = scores.get(id) ?? 0;
    if (s > bestScore) {
      best = id;
      bestScore = s;
    }
  }
  return best;
}
