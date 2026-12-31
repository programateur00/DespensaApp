import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSnap, snapAfterDrag, snapHeights } from '../src/core/drawerSnap';

const hs = snapHeights(800, 150); // peek 150, half 480, full 800

test('alturas: compacta fija, media ≈ 60 %, completa = contenedor', () => {
  assert.deepEqual(hs, { peek: 150, half: 480, full: 800 });
});

test('alturas: con un contenedor pequeño la media nunca pasa de la completa ni baja de peek + 120', () => {
  const small = snapHeights(300, 150);
  assert.equal(small.peek, 150);
  assert.equal(small.half, 270);
  assert.equal(small.full, 300);
  const tiny = snapHeights(100, 150); // el contenedor aún no se midió
  assert.deepEqual(tiny, { peek: 150, half: 150, full: 150 });
});

test('soltar despacio: va a la posición más cercana', () => {
  assert.equal(snapAfterDrag(200, 0, hs), 'peek');
  assert.equal(snapAfterDrag(400, 0.1, hs), 'half');
  assert.equal(snapAfterDrag(700, -0.2, hs), 'full');
});

test('gesto rápido: salta a la siguiente en esa dirección, aunque estés cerca de la de partida', () => {
  assert.equal(snapAfterDrag(170, -1.2, hs), 'half'); // casi sin mover, pero con un buen empujón hacia arriba
  assert.equal(snapAfterDrag(470, -1.2, hs), 'full'); // en half y rápido hacia arriba
  assert.equal(snapAfterDrag(460, 1.2, hs), 'peek'); // en half y rápido hacia abajo
  assert.equal(snapAfterDrag(790, 1.2, hs), 'half');
});

test('gesto rápido en el extremo: se queda donde está', () => {
  assert.equal(snapAfterDrag(800, -2, hs), 'full');
  assert.equal(snapAfterDrag(150, 2, hs), 'peek');
});

test('el asa recorre compacto → medio → completo → compacto', () => {
  assert.equal(nextSnap('peek'), 'half');
  assert.equal(nextSnap('half'), 'full');
  assert.equal(nextSnap('full'), 'peek');
});
