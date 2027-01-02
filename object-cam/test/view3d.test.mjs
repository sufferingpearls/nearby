import test from 'node:test';
import assert from 'node:assert/strict';
import { level, kindOf, onFloor, heading } from '../view3d.js';
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`);
test('아래로 30도 기울여 본 정면 2m는 1m 아래', () => {
  const p = level({ x: 0, y: 0, z: 2 }, -Math.PI / 6); near(p.y, -1); near(p.z, Math.sqrt(3));
});
test('모형 종류와 바닥', () => {
  assert.deepEqual(['person', 'bus', 'dog', 'cup', 'book'].map(kindOf), ['person', 'van', 'animal', 'cup', 'box']);
  assert.ok(onFloor('car') && !onFloor('cup'));
});
test('모형 방향', () => { // +z가 이쪽, +x가 오른쪽
  near(heading('car', { w: 1, h: 1 }, { x: 0, z: -3 }), 0); // 다가옴
  near(heading('car', { w: 1, h: 1 }, { x: 3, z: 0 }), Math.PI / 2);
  near(heading('car', { w: 3, h: 1 }, null), Math.PI / 2);
  near(heading('person', { w: 1, h: 3 }, null), 0);
});
