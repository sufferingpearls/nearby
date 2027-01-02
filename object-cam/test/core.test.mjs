// node --test object-cam/test/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, Tracker, focalPx, locate } from '../core.js';

const frame = { w: 1280, h: 720 }, f = focalPx(1280, 720, 66);
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const project = (label, { x, y = 0, z }, noise = 0, aspect = 0.4) => {
  const h = (f * CLASSES[label][1]) / z * (1 + noise * rnd()), w = h * aspect;
  return { label, score: 0.8, box: { x: 640 + (f * x) / z - w / 2, y: 360 - (f * y) / z - h / 2, w, h } };
};
const run = (at, { n = 45, noise = 0, moving } = {}) => {
  const k = new Tracker(); let out;
  for (let i = 0; i < n; i++) out = k.update(at(i / 15, noise).filter(Boolean), i / 15, frame, f, moving);
  return out;
};

test('80개 분류', () => assert.equal(Object.keys(CLASSES).length, 80));
test('거리와 방향', () => {
  const p = locate('person', project('person', { x: 2, z: 5 }).box, frame, f);
  assert.ok(Math.abs(p.z - 5) < 1e-9 && Math.abs(p.x - 2) < 1e-9);
  assert.ok(Math.abs(p.bearing - 21.8) < 0.1);
});
test('옆으로 걷는 사람 5km/h (오차 3%)', () => {
  const [k] = run((t, e) => [project('person', { x: -2 + 1.39 * t, z: 6 }, e)], { noise: 0.03 });
  assert.equal(k.id, 1); assert.ok(Math.abs(k.vel.vx * 3.6 - 5) < 1, String(k.vel.vx * 3.6));
});
test('다가오는 차 30km/h', () => {
  const [k] = run((t, e) => [project('car', { x: 1, z: 40 - 8.33 * t }, e, 1.2)], { noise: 0.01 });
  assert.ok(k.vel.vz < 0 && Math.abs(k.vel.speed * 3.6 - 30) < 4, String(k.vel.speed * 3.6));
});
test('서 있는 사람은 대부분 정지', () => {
  const k = new Tracker(); let zero = 0, all = 0;
  for (let i = 0; i < 600; i++) {
    const [o] = k.update([project('person', { x: 0, z: 5 }, 0.03)], i / 15, frame, f);
    if (o?.vel) { all++; if (!o.vel.speed) zero++; }
  }
  assert.ok(zero / all > 0.95, `${zero}/${all}`);
});
test('엇갈려 지나가도 번호 유지', () => {
  const k = new Tracker(); let out, first;
  for (let i = 0; i < 60; i++) {
    const t = i / 15;
    out = k.update([project('person', { x: -2 + t, z: 6 }), project('person', { x: 2 - t, z: 6.5 })], t, frame, f);
    if (i === 5) first = Object.fromEntries(out.map((o) => [o.id, Math.sign(o.pos.x)]));
  }
  assert.equal(out.length, 2);
  for (const o of out) assert.equal(Math.sign(o.pos.x), -first[o.id]);
});
test('0.3초 가려져도 같은 번호', () => {
  const [k] = run((t) => [t > 1 && t < 1.3 ? null : project('person', { x: t - 1, z: 6 })]);
  assert.equal(k.id, 1);
});
test('잘리거나 휴대전화가 돌 때는 속도 없음', () => {
  assert.equal(run(() => [project('person', { x: 0, z: 1 })])[0].vel, null);
  assert.equal(run((t) => [project('person', { x: t, z: 6 })], { moving: true })[0].vel, null);
});
test('초당 2회만 인식해도 번호와 속도가 나온다', () => {
  const k = new Tracker(); let out;
  for (let i = 0; i < 14; i++) {
    const t = i / 2;
    out = k.update(i === 9 ? [] : [project('person', { x: -2 + 0.6 * t, z: 6 })], t, frame, f);
  }
  assert.equal(out[0].id, 1); assert.ok(Math.abs(out[0].vel.speed - 0.6) < 0.05);
});
test('천천히 옆으로 움직여도 잡힌다 (0.2m/s)', () => {
  const [k] = run((t, e) => [project('dog', { x: -0.3 + 0.2 * t, z: 1.7 }, e, 0.7)], { noise: 0.02 });
  assert.ok(Math.abs(k.vel.vx - 0.2) < 0.06 && k.vel.vz === 0, JSON.stringify(k.vel));
});
