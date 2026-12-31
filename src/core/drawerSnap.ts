export type DrawerSnap = 'peek' | 'half' | 'full';
export const SNAP_ORDER: DrawerSnap[] = ['peek', 'half', 'full'];

/** Alturas de cada posición del cajón para un contenedor de altura `total` (la compacta es fija). */
export function snapHeights(total: number, peek: number): Record<DrawerSnap, number> {
  const full = Math.max(total, peek);
  const half = Math.min(full, Math.max(peek + 120, Math.round(total * 0.6)));
  return { peek, half, full };
}

/**
 * A qué posición va el cajón al soltarlo tras arrastrarlo: la más cercana, o —si el gesto fue rápido (|vy| > 0,6 px/ms)—
 * la siguiente en esa dirección. `vy` es negativa al subir.
 */
export function snapAfterDrag(current: number, vy: number, heights: Record<DrawerSnap, number>): DrawerSnap {
  const hs = SNAP_ORDER.map((s) => heights[s]);
  let idx = 0;
  let best = Infinity;
  hs.forEach((v, i) => {
    const d = Math.abs(v - current);
    if (d < best) {
      best = d;
      idx = i;
    }
  });
  if (vy < -0.6) {
    const i = hs.findIndex((v) => v > current + 24);
    idx = i === -1 ? SNAP_ORDER.length - 1 : i;
  } else if (vy > 0.6) {
    let i = -1;
    hs.forEach((v, k) => {
      if (v < current - 24) i = k;
    });
    idx = i === -1 ? 0 : i;
  }
  return SNAP_ORDER[idx]!;
}

/** El botón del asa recorre las posiciones: compacto → medio → completo → compacto. */
export const nextSnap = (s: DrawerSnap): DrawerSnap => (s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek');
