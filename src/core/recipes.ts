import { MatchContext, MealTotals, resolveFood, sumTotals, tokensOf, wordsMatch } from './foodMatch';
import type { Amount, ParsedFood } from './foodText';

/**
 * Recetas propias: «espaguetis carbonara» = 200 g de espaguetis + 100 g de panceta + … Se guardan una vez; luego basta
 * decir «150 g de espaguetis carbonara» y la app lo reparte en sus ingredientes, que se pueden corregir antes de registrar.
 */

export interface RecipeIngredient {
  name: string;
  /** Producto elegido al crear la receta (de la despensa, escaneado o valor medio). Si ya no existe, se busca por nombre. */
  productId: string | null;
  /** Gramos (o ml) del ingrediente en la receta, tal como se pesan: en crudo / en seco. */
  grams: number;
  /**
   * Si está, el ingrediente es OTRA receta (pesto, salsa de tomate casera…) y `grams` son gramos de ese plato ya hecho.
   * Se guarda la referencia, no una copia: si cambias la receta base, todas las que la usan quedan al día.
   */
  recipeId?: string;
}

export interface Recipe {
  id: string;
  name: string;
  ingredients: RecipeIngredient[];
  /** Lo que pesa el plato terminado. Sin él se usa la suma de los ingredientes. */
  yieldGrams: number | null;
  createdAt: number;
}

export type RecipeDraft = Omit<Recipe, 'id' | 'createdAt'>;

const round1 = (n: number) => Math.round(n * 10) / 10;

export const ingredientsTotal = (r: Pick<Recipe, 'ingredients'>): number => round1(r.ingredients.reduce((sum, i) => sum + i.grams, 0));

/** Peso del plato terminado: el que diste, o la suma de los ingredientes. */
export function recipeYield(r: Pick<Recipe, 'ingredients' | 'yieldGrams'>): number {
  return r.yieldGrams !== null && r.yieldGrams > 0 ? r.yieldGrams : ingredientsTotal(r);
}

/** Una ración razonable para empezar a deslizar: un cuarto del plato (mínimo 50 g, nunca más que el plato). */
export function defaultPortion(r: Pick<Recipe, 'ingredients' | 'yieldGrams'>): number {
  const total = recipeYield(r);
  return Math.min(total, Math.max(50, Math.round(total / 4 / 5) * 5));
}

/** ¿Lo dicho es esta receta? Mismas palabras (sin artículos), con plurales: «espaguetis a la carbonara» = «Espaguetis carbonara». */
export function findRecipe(query: string, recipes: readonly Recipe[]): Recipe | null {
  const q = tokensOf(query);
  if (q.length === 0) return null;
  for (const r of recipes) {
    const t = tokensOf(r.name);
    if (t.length === 0 || r.ingredients.length === 0) continue;
    if (t.every((w) => q.some((x) => wordsMatch(x, w))) && q.every((x) => t.some((w) => wordsMatch(x, w)))) return r;
  }
  return null;
}

/** Niveles de receta-dentro-de-receta que se siguen como máximo (una salvaguarda: los ciclos ya se impiden al guardar). */
const MAX_DEPTH = 12;

/** La receta a la que apunta un ingrediente, si es una receta y sigue existiendo. */
export function subRecipeOf(ing: RecipeIngredient, recipes: readonly Recipe[]): Recipe | null {
  return ing.recipeId ? (recipes.find((r) => r.id === ing.recipeId) ?? null) : null;
}

/** Ids de todas las recetas que `recipe` usa, directa o indirectamente (lasaña → boloñesa → salsa de tomate). */
export function recipeDependencies(recipe: Pick<Recipe, 'ingredients'>, recipes: readonly Recipe[]): Set<string> {
  const seen = new Set<string>();
  const walk = (r: Pick<Recipe, 'ingredients'>) => {
    for (const ing of r.ingredients) {
      if (!ing.recipeId || seen.has(ing.recipeId)) continue;
      seen.add(ing.recipeId);
      const sub = recipes.find((x) => x.id === ing.recipeId);
      if (sub) walk(sub);
    }
  };
  walk(recipe);
  return seen;
}

/**
 * ¿Se puede meter `candidate` como ingrediente de la receta `hostId`? No, si es ella misma o si `candidate` ya la usa
 * (directa o indirectamente): sería un bucle sin fin. Una receta nueva (hostId null) puede usar cualquiera.
 */
export function canUseAsIngredient(hostId: string | null, candidate: Recipe, recipes: readonly Recipe[]): boolean {
  if (hostId === null) return true;
  return candidate.id !== hostId && !recipeDependencies(candidate, recipes).has(hostId);
}

/** Recetas que llevan esta como ingrediente directo. */
export const recipesUsing = (id: string, recipes: readonly Recipe[]): Recipe[] =>
  recipes.filter((r) => r.id !== id && r.ingredients.some((i) => i.recipeId === id));

/**
 * Reparte una ración de la receta en sus ingredientes, ya a su cantidad. `amount`: gramos del plato («150 g de …»)
 * o unidades («una carbonara» = la receta entera). Los pesos son de crudo/seco, así que no se les aplica el factor de cocción.
 *
 * Con `recipes`, un ingrediente que es otra receta se reparte a su vez en los suyos, en proporción a los gramos que
 * lleva (40 g de un pesto de 200 g = la quinta parte de cada ingrediente del pesto), sin límite de niveles. El mismo
 * producto que llega por dos caminos se junta en una sola línea. Una receta nunca es stock: solo salen productos.
 */
export function expandRecipe(recipe: Recipe, amount: Amount, recipes: readonly Recipe[] = []): ParsedFood[] {
  const total = recipeYield(recipe);
  const fraction = amount.type === 'metric' ? (total > 0 ? amount.value / total : 0) : amount.count;
  if (!(fraction > 0)) return [];
  const out: ParsedFood[] = [];
  const grams: number[] = []; // sin redondear, para que juntar líneas no acumule error
  const byKey = new Map<string, number>();

  const walk = (r: Recipe, f: number, path: readonly string[]) => {
    for (const ing of r.ingredients) {
      const g = ing.grams * f;
      if (!(g > 0)) continue;
      const sub = subRecipeOf(ing, recipes);
      if (sub && !path.includes(sub.id) && path.length < MAX_DEPTH) {
        const subTotal = recipeYield(sub);
        if (subTotal > 0 && sub.ingredients.length > 0) {
          walk(sub, g / subTotal, [...path, sub.id]);
          continue;
        }
      }
      // Producto normal; o una receta que ya no existe / está vacía: sale como línea suelta para que se vea y se resuelva.
      const key = ing.recipeId && !sub ? `r:${ing.recipeId}` : ing.productId ? `p:${ing.productId}` : `n:${ing.name.trim().toLowerCase()}`;
      const at = byKey.get(key);
      if (at !== undefined) {
        grams[at]! += g;
        continue;
      }
      byKey.set(key, out.length);
      grams.push(g);
      out.push({
        raw: `${ing.name} (${recipe.name})`,
        query: ing.name,
        amount: { type: 'metric', value: 0, basis: 'any' },
        rawWeight: true,
        ...(ing.productId && !ing.recipeId ? { productId: ing.productId } : {}),
        fromRecipe: r.id === recipe.id ? recipe.name : `${recipe.name} › ${r.name}`,
      });
    }
  };
  walk(recipe, fraction, [recipe.id]);

  return out
    .map((line, i) => ({ ...line, amount: { type: 'metric' as const, value: round1(grams[i]!), basis: 'any' as const } }))
    .filter((line) => line.amount.value > 0);
}

/** Sustituye en una lista de comidas las que son una receta por sus ingredientes. Lo demás queda igual. */
export function expandRecipesIn(list: readonly ParsedFood[], recipes: readonly Recipe[]): ParsedFood[] {
  if (recipes.length === 0) return [...list];
  const out: ParsedFood[] = [];
  for (const p of list) {
    const recipe = findRecipe(p.query, recipes);
    const lines = recipe ? expandRecipe(recipe, p.amount, recipes) : [];
    if (lines.length) out.push(...lines);
    else out.push(p);
  }
  return out;
}

/** Macros de la receta entera (todos los ingredientes, también los de las recetas que lleva dentro) y cuántos aún no se pueden calcular. */
export function recipeTotals(recipe: Recipe, ctx: MatchContext, recipes: readonly Recipe[] = []): { totals: MealTotals; unresolved: number } {
  const done: MealTotals[] = [];
  let unresolved = 0;
  for (const line of expandRecipe(recipe, { type: 'metric', value: recipeYield(recipe), basis: 'g' }, recipes)) {
    const r = resolveFood(line, ctx);
    if (r.status === 'ready') done.push(r.macros);
    else unresolved++;
  }
  return { totals: sumTotals(done), unresolved };
}

export interface RecipeStorage {
  load(): Promise<Recipe[]>;
  save(recipes: Recipe[]): Promise<void>;
}

export class InMemoryRecipeStorage implements RecipeStorage {
  constructor(public recipes: Recipe[] = []) {}
  async load() {
    return this.recipes;
  }
  async save(recipes: Recipe[]) {
    this.recipes = recipes;
  }
}

function isValidRecipe(r: unknown): r is Recipe {
  const o = r as Partial<Recipe> | null;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && Array.isArray(o.ingredients);
}

/** Recetas guardadas. Mismo patrón que el diario: cambios al instante, guardado en cola y sin pisar la carga inicial. */
export function createRecipes(storage: RecipeStorage, now: () => number = Date.now) {
  let recipes: readonly Recipe[] = [];
  let loadPromise: Promise<void> | null = null;
  let loadFailed = false;
  let queue: Promise<unknown> = Promise.resolve();
  let seq = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function commit(next: readonly Recipe[]): Promise<void> {
    recipes = next;
    emit();
    const write = queue.then(beforeSave).then(() => storage.save([...recipes]));
    queue = write.catch(() => {});
    return write;
  }

  function load(): Promise<void> {
    loadPromise ??= (async () => {
      const stored = (await storage.load()).filter(isValidRecipe);
      const merged = [...recipes];
      for (const s of stored) if (!merged.some((m) => m.id === s.id)) merged.push(s);
      recipes = merged.sort((a, b) => a.createdAt - b.createdAt);
      emit();
      loadFailed = false;
    })().catch((error) => {
      loadPromise = null; // se podrá reintentar
      loadFailed = true;
      throw error;
    });
    return loadPromise;
  }

  /** Antes de escribir: se espera a la lectura y, si falló, se reintenta. Sin haber leído el disco no se escribe encima. */
  async function beforeSave(): Promise<void> {
    await loadPromise?.catch(() => {});
    if (loadFailed) await load();
  }

  /** `hostId`: la receta que se está guardando; se le quitan los ingredientes-receta que crearían un bucle. */
  const clean = (d: RecipeDraft, hostId: string | null): RecipeDraft => ({
    name: d.name.trim(),
    ingredients: d.ingredients
      .filter((i) => i.grams > 0)
      .filter((i) => {
        if (!i.recipeId) return true;
        const sub = recipes.find((r) => r.id === i.recipeId);
        return !!sub && canUseAsIngredient(hostId, sub, recipes);
      })
      .map((i) => ({ ...i, grams: round1(i.grams) })),
    yieldGrams: d.yieldGrams !== null && d.yieldGrams > 0 ? round1(d.yieldGrams) : null,
  });

  function add(draft: RecipeDraft): Recipe {
    const at = now();
    const created: Recipe = { ...clean(draft, null), id: `r${at.toString(36)}-${seq++}`, createdAt: at };
    commit([...recipes, created]).catch(() => {});
    return created;
  }

  function update(id: string, draft: RecipeDraft): Recipe | null {
    const found = recipes.find((r) => r.id === id);
    if (!found) return null;
    const next: Recipe = { ...found, ...clean(draft, id) };
    commit(recipes.map((r) => (r.id === id ? next : r))).catch(() => {});
    return next;
  }

  function remove(id: string): Recipe | null {
    const found = recipes.find((r) => r.id === id);
    if (!found) return null;
    // Las recetas que la llevaban dentro no se rompen: se quedan con sus ingredientes ya repartidos, en la misma proporción.
    const total = recipeYield(found);
    const next = recipes
      .filter((r) => r.id !== id)
      .map((r) => {
        if (!r.ingredients.some((i) => i.recipeId === id)) return r;
        const ingredients = r.ingredients.flatMap((i) =>
          i.recipeId !== id
            ? [i]
            : total > 0
              ? found.ingredients.map((x) => ({ ...x, grams: round1((x.grams * i.grams) / total) })).filter((x) => x.grams > 0)
              : [],
        );
        // el peso del plato no cambia aunque los ingredientes repartidos sumen otra cosa (p. ej. la salsa redujo al cocer)
        return { ...r, ingredients, yieldGrams: r.yieldGrams ?? ingredientsTotal(r) };
      });
    commit(next).catch(() => {});
    return found;
  }

  return {
    load,
    add,
    update,
    remove,
    flush: () => queue,
    getRecipes: () => recipes,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Recipes = ReturnType<typeof createRecipes>;
