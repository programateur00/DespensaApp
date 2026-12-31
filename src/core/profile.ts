/**
 * Perfil de la persona y objetivo diario estimado a partir de él.
 * El objetivo es un RANGO (umbral) de calorías y macros, no una cifra exacta: es una estimación orientativa.
 */
export type Sex = 'male' | 'female';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active';
export type Goal = 'lose' | 'maintain' | 'gain';

export interface Profile {
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  activity: Activity;
  goal: Goal;
}

export const EMPTY_PROFILE: Profile = { sex: null, age: null, heightCm: null, weightKg: null, activity: 'moderate', goal: 'maintain' };

export const ACTIVITY_FACTOR: Record<Activity, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
export const ACTIVITY_LABEL: Record<Activity, string> = { sedentary: 'Poca', light: 'Ligera', moderate: 'Moderada', active: 'Alta' };
export const ACTIVITY_HINT: Record<Activity, string> = {
  sedentary: 'Sin ejercicio, trabajo sentado.',
  light: 'Ejercicio ligero 1-3 días por semana.',
  moderate: 'Ejercicio 3-5 días por semana.',
  active: 'Ejercicio intenso 6-7 días por semana o trabajo físico.',
};
export const GOAL_LABEL: Record<Goal, string> = { lose: 'Adelgazar', maintain: 'Mantener', gain: 'Ganar músculo' };

export interface Range {
  min: number;
  max: number;
}
export interface MacroTargets {
  kcal: Range;
  protein: Range;
  fat: Range;
  carbs: Range;
}

/** Objetivo genérico mientras no haya perfil completo. */
export const DEFAULT_TARGETS: MacroTargets = {
  kcal: { min: 2000, max: 2200 },
  protein: { min: 110, max: 130 },
  fat: { min: 60, max: 75 },
  carbs: { min: 220, max: 260 },
};

export const LIMITS = { age: [14, 100], heightCm: [120, 230], weightKg: [30, 250] } as const;

const within = (n: number | null, [lo, hi]: readonly [number, number]) => n !== null && Number.isFinite(n) && n >= lo && n <= hi;

export type CompleteProfile = Profile & { sex: Sex; age: number; heightCm: number; weightKg: number };

/** ¿Hay datos suficientes (y razonables) para calcular el objetivo? */
export function isComplete(p: Profile): p is CompleteProfile {
  return p.sex !== null && within(p.age, LIMITS.age) && within(p.heightCm, LIMITS.heightCm) && within(p.weightKg, LIMITS.weightKg);
}

/** Lee un perfil guardado; devuelve null si el texto está roto. */
export function parseProfile(raw: string | null | undefined): Profile | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const num = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const sex = o.sex === null || o.sex === undefined ? null : o.sex === 'male' || o.sex === 'female' ? o.sex : undefined;
    const age = num(o.age);
    const heightCm = num(o.heightCm);
    const weightKg = num(o.weightKg);
    const activity = typeof o.activity === 'string' && o.activity in ACTIVITY_FACTOR ? (o.activity as Activity) : undefined;
    const goal = o.goal === 'lose' || o.goal === 'maintain' || o.goal === 'gain' ? o.goal : undefined;
    if (sex === undefined || age === undefined || heightCm === undefined || weightKg === undefined || !activity || !goal) return null;
    return { sex, age, heightCm, weightKg, activity, goal };
  } catch {
    return null;
  }
}

export interface Computed {
  /** Metabolismo basal (Mifflin-St Jeor), kcal. */
  bmr: number;
  /** Mantenimiento: basal por factor de actividad, kcal. */
  tdee: number;
  targets: MacroTargets;
  /** Se subió el mínimo para no bajar del metabolismo basal / mínimo de seguridad. */
  raisedToFloor: boolean;
}

/** Ajuste de calorías respecto al mantenimiento, como rango. */
const KCAL_DELTA: Record<Goal, [number, number]> = { lose: [-500, -300], maintain: [-100, 100], gain: [200, 300] };
/** Proteína en g por kg de peso. */
const PROTEIN_PER_KG: Record<Goal, [number, number]> = { lose: [1.8, 2.2], maintain: [1.4, 1.8], gain: [1.6, 2.0] };
/** Grasa en g por kg de peso. */
const FAT_PER_KG: [number, number] = [0.8, 1.0];

const r5 = (n: number) => Math.round(n / 5) * 5;
const r10 = (n: number) => Math.round(n / 10) * 10;

/** Objetivo diario (rangos) para un perfil completo; null si faltan datos. */
export function computeTargets(p: Profile): Computed | null {
  if (!isComplete(p)) return null;
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const tdee = bmr * ACTIVITY_FACTOR[p.activity];
  const [d0, d1] = KCAL_DELTA[p.goal];
  let kmin = tdee + d0;
  let kmax = tdee + d1;
  const floor = Math.max(bmr, p.sex === 'male' ? 1500 : 1200);
  let raisedToFloor = false;
  if (kmin < floor) {
    const shift = floor - kmin;
    kmin += shift;
    kmax += shift;
    raisedToFloor = true;
  }
  const kcal = { min: r10(kmin), max: r10(kmax) };
  const [pl, ph] = PROTEIN_PER_KG[p.goal];
  const protein = { min: r5(pl * p.weightKg), max: r5(ph * p.weightKg) };
  const fat = { min: r5(FAT_PER_KG[0] * p.weightKg), max: r5(FAT_PER_KG[1] * p.weightKg) };
  // Los hidratos son lo que sobra de las calorías una vez puestas proteína y grasa (valores centrales), con un margen estrecho.
  const centre = (kcal.min + kcal.max) / 2;
  const carbsCentre = Math.max(50, (centre - 4 * ((protein.min + protein.max) / 2) - 9 * ((fat.min + fat.max) / 2)) / 4);
  const carbs = { min: r5(carbsCentre * 0.88), max: r5(carbsCentre * 1.12) };
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), targets: { kcal, protein, fat, carbs }, raisedToFloor };
}
