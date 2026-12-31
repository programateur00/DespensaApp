/**
 * Los tickets de Lidl en Cataluña vienen en catalán y abreviados ("PACK LLET SEMI", "FORMATGE BURGOS"), pero lo
 * que dices o escribes suele ir en castellano ("leche", "queso"). Para casar uno con otro, cada palabra se lleva
 * a una forma común (la castellana) antes de comparar. Solo palabras de comida; todo en minúsculas y sin tildes.
 */

const CA_TO_ES: Record<string, string> = {
  // lácteos y huevos
  llet: 'leche', formatge: 'queso', formatg: 'queso', iogurt: 'yogur', mantega: 'mantequilla', ou: 'huevo', ous: 'huevo',
  // pan, pasta, cereales
  pa: 'pan', arros: 'arroz', macarro: 'macarron', macarrons: 'macarron', spaghetti: 'espagueti', espaguetis: 'espagueti', farina: 'harina',
  galeta: 'galleta', galetes: 'galleta', canyella: 'canela',
  // carne y pescado
  pollastre: 'pollo', porc: 'cerdo', vedella: 'ternera', xai: 'cordero', peix: 'pescado', tonyina: 'atun', salmo: 'salmon', gambes: 'gamba', pit: 'pechuga',
  burger: 'hamburguesa', carn: 'carne', meat: 'carne', embotit: 'embutido', pernil: 'jamon', botifarra: 'butifarra',
  // verduras y fruta
  tomaquet: 'tomate', fregit: 'frito', mongetes: 'judia', mongeta: 'judia', pastanaga: 'zanahoria', pebrot: 'pimiento', enciam: 'lechuga',
  ceba: 'cebolla', all: 'ajo', patata: 'patata', patates: 'patata', poma: 'manzana', platan: 'platano', taronja: 'naranja', llimona: 'limon',
  maduixa: 'fresa', maduixes: 'fresa', nabiu: 'arandano', nabius: 'arandano', raim: 'uva', pesol: 'guisante', pesols: 'guisante', cigro: 'garbanzo',
  pimento: 'pimiento', vermell: 'rojo', vermella: 'rojo', verd: 'verde', verda: 'verde', groc: 'amarillo', groga: 'amarillo', cogombre: 'pepino',
  broquil: 'brocoli', xampinyo: 'champinon', xampinyons: 'champinon', presec: 'melocoton', albercoc: 'albaricoque', cirera: 'cereza',
  pruna: 'ciruela', sindria: 'sandia', pinya: 'pina', alvocat: 'aguacate', melo: 'melon', magrana: 'granada', figa: 'higo', api: 'apio',
  porro: 'puerro', esparrec: 'esparrago', esparrecs: 'esparrago', remolatxa: 'remolacha', bledes: 'acelga', rucola: 'rucula',
  canonges: 'canonigo', coliflor: 'coliflor', albergines: 'berenjena', carbassons: 'calabacin', anacards: 'anacardo', festuc: 'pistacho',
  festucs: 'pistacho', avellanes: 'avellana', lluc: 'merluza', indiot: 'pavo', clementina: 'mandarina',
  llenties: 'lenteja', bolets: 'seta', espinacs: 'espinaca', alberginia: 'berenjena', carbasso: 'calabacin', carbassa: 'calabaza',
  // frutos secos, dulces y bebidas
  nou: 'nuez', nous: 'nuez', nueces: 'nuez', ametlla: 'almendra', ametlles: 'almendra', cacauet: 'cacahuete', cacauets: 'cacahuete', xocolata: 'chocolate',
  xoco: 'chocolate', cacau: 'chocolate', cacao: 'chocolate', // "croissants de chocolate" ≈ "croissants amb cacau"
  sucre: 'azucar', mel: 'miel', aigua: 'agua', suc: 'zumo', cervesa: 'cerveza', vi: 'vino', batut: 'batido',
  oli: 'aceite', vinagre: 'vinagre', sal: 'sal',
  // adjetivos de las etiquetas
  blanc: 'blanco', negre: 'negro', llarg: 'largo', crosta: 'corteza', ratllada: 'rallado', ratllat: 'rallado', ratllats: 'rallado', tendre: 'tierno',
  tendres: 'tierno', integral: 'integral', sencer: 'entero', sencera: 'entero', semi: 'semidesnatado', desnatada: 'desnatado', natural: 'natural',
  salat: 'salado', fumat: 'ahumado', congelat: 'congelado', cuit: 'cocido',
};

// "gira-sol" se parte en dos al limpiar el texto; se une antes.
const PHRASES: [RegExp, string][] = [
  [/\bgira[-\s]sol\b/g, 'girasol'],
  [/\bjudias?\s+verdes?\b/g, 'judia tierno'], // "mongetes tendres" en el ticket
  [/\bceba\s+tendra\b/g, 'cebolleta'],
];

/** Textos como "oli de gira-sol" → "oli de girasol", antes de separar en palabras. */
export function joinPhrases(text: string): string {
  return PHRASES.reduce((t, [re, to]) => t.replace(re, to), text);
}

/** La forma común de una palabra: las catalanas pasan a castellano; el resto se queda igual. */
export function canonicalToken(token: string): string {
  const direct = CA_TO_ES[token];
  if (direct) return direct;
  // Plurales catalanes sencillos: "formatges" → "formatge"
  if (token.length > 4 && token.endsWith('s')) {
    const singular = CA_TO_ES[token.slice(0, -1)];
    if (singular) return singular;
  }
  if (token.length > 5 && token.endsWith('es')) {
    const singular = CA_TO_ES[token.slice(0, -2)];
    if (singular) return singular;
  }
  return token;
}
