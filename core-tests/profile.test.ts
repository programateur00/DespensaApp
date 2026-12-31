import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeTargets, EMPTY_PROFILE, isComplete, parseProfile } from '../src/core/profile';
import type { Profile } from '../src/core/profile';
import { createProfileStore, InMemorySettingStorage } from '../src/core/settings';

const man: Profile = { sex: 'male', age: 27, heightCm: 175, weightKg: 75, activity: 'moderate', goal: 'lose' };

test('adelgazar: calorías = mantenimiento −500…−300, proteína alta, hidratos lo que sobra', () => {
  const c = computeTargets(man)!;
  assert.equal(c.bmr, 1714); // 10·75 + 6,25·175 − 5·27 + 5
  assert.equal(c.tdee, 2656); // × 1,55
  assert.deepEqual(c.targets, {
    kcal: { min: 2160, max: 2360 },
    protein: { min: 135, max: 165 }, // 1,8–2,2 g/kg
    fat: { min: 60, max: 75 }, // 0,8–1 g/kg
    carbs: { min: 230, max: 295 },
  });
  assert.equal(c.raisedToFloor, false);
});

test('mantener y ganar músculo desplazan la franja de calorías', () => {
  assert.deepEqual(computeTargets({ ...man, goal: 'maintain' })!.targets.kcal, { min: 2560, max: 2760 });
  const gain = computeTargets({ ...man, goal: 'gain' })!.targets;
  assert.deepEqual(gain.kcal, { min: 2860, max: 2960 });
  assert.deepEqual(gain.protein, { min: 120, max: 150 });
  assert.deepEqual(gain.carbs, { min: 390, max: 495 });
});

test('el sexo cambia el basal: mujer con los mismos datos come menos', () => {
  const f = computeTargets({ ...man, sex: 'female' })!;
  assert.equal(f.bmr, 1548); // −161 en vez de +5
  assert.ok(f.targets.kcal.max < computeTargets(man)!.targets.kcal.max);
});

test('nunca baja del metabolismo basal ni del mínimo de seguridad: sube la franja y avisa', () => {
  const small: Profile = { sex: 'female', age: 30, heightCm: 160, weightKg: 45, activity: 'sedentary', goal: 'lose' };
  const c = computeTargets(small)!;
  assert.equal(c.raisedToFloor, true);
  assert.deepEqual(c.targets.kcal, { min: 1200, max: 1400 });
});

test('sin datos completos o fuera de rango no calcula nada', () => {
  assert.equal(computeTargets(EMPTY_PROFILE), null);
  assert.equal(computeTargets({ ...man, sex: null }), null);
  assert.equal(computeTargets({ ...man, weightKg: 20 }), null);
  assert.equal(computeTargets({ ...man, age: 12 }), null);
  assert.equal(isComplete(man), true);
});

test('parseProfile: lee lo guardado y rechaza lo roto', () => {
  assert.deepEqual(parseProfile(JSON.stringify(man)), man);
  assert.deepEqual(parseProfile(JSON.stringify(EMPTY_PROFILE)), EMPTY_PROFILE);
  assert.equal(parseProfile(null), null);
  assert.equal(parseProfile('no es json'), null);
  assert.equal(parseProfile(JSON.stringify({ ...man, sex: 'otro' })), null);
  assert.equal(parseProfile(JSON.stringify({ ...man, goal: 'x' })), null);
  assert.equal(parseProfile(JSON.stringify({ ...man, age: 'veinte' })), null);
});

test('createProfileStore: empieza vacío, guarda y recupera', async () => {
  const storage = new InMemorySettingStorage();
  const store = createProfileStore(storage);
  assert.deepEqual(store.getProfile(), EMPTY_PROFILE);
  let calls = 0;
  store.subscribe(() => calls++);
  store.setProfile(man);
  assert.deepEqual(store.getProfile(), man);
  assert.equal(calls, 1);

  const again = createProfileStore(storage);
  await again.load();
  assert.deepEqual(again.getProfile(), man);

  storage.value = '{"sex":"x"}'; // lo guardado roto se ignora
  const broken = createProfileStore(storage);
  await broken.load();
  assert.deepEqual(broken.getProfile(), EMPTY_PROFILE);
});
