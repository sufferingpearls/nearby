const assert = require('node:assert'), { Judge, danger, words, summary, order } = require('../scout.js');
const k = (o = {}) => ({ id: 1, label: 'bicycle', name: '자전거', score: .8, x: 0, z: 3, vz: -1.3, cut: false, ...o });
// 길을 막는 것
assert.equal(danger(k(), 1.3), 'block');
assert.equal(danger(k({ z: 6 }), 1.3), null);
assert.equal(danger(k({ x: 1.2 }), 1.3), null); // 옆으로 비켜 있음
assert.equal(danger(k({ vz: 0 }), 0), null); // 멈춰 서 있음
assert.equal(danger(k({ z: 8, vz: -1.4 }), 0), null); // 걷는데 GPS 속도가 아직 0
assert.equal(danger(k({ vz: 1 }), 1.3), null); // 앞서 가며 멀어짐
assert.equal(danger(k({ label: 'person', z: 2 }), 1.3), null);
assert.equal(danger(k({ score: .42 }), 1.3), null);
// 다가오는 것: 내 걸음을 뺀 속도로 가른다
assert.equal(danger(k({ z: 12, vz: -5 }), 1.3), 'coming');
assert.equal(danger(k({ z: 12, vz: -1.5 }), 1.3), null);
assert.equal(danger(k({ z: 12, vz: -5, x: -4 }), 1.3), null); // 옆 차도로 지나감
assert.equal(danger(k({ z: 12, vz: -5 }), null), 'coming'); // 걷는 속도를 모를 때
assert.equal(danger(k({ z: 12, vz: null }), 1.3), null); // 속도를 아직 모름
// 말
assert.equal(words(k({ x: -1, z: 9 }), 'coming'), '왼쪽 앞에서 자전거가 다가옵니다.');
assert.equal(words(k({ name: '화분', z: 3.2 }), 'block'), '3미터 앞에 화분이 있습니다.');
assert.equal(words(k({ cut: true }), 'block'), '바로 앞에 자전거가 있습니다.');
// 되풀이하지 않고, 잠깐 보인 것은 넘긴다
const run = (f, n, j = Judge(), from = 0) => { const out = []; for (let i = 0; i < n; i++) { const h = j(f(i), from + i / 10, 1.3); if (h) out.push([+(from + i / 10).toFixed(1), h.text]); } return out; };
assert.deepEqual(run(() => [k()], 60), [[.4, '3미터 앞에 자전거가 있습니다.']]);
assert.deepEqual(run(i => i % 3 ? [] : [k()], 60), []);
assert.equal(run(i => [k({ id: 1 + Math.floor(i / 10) })], 100).length, 1); // 번호가 바뀌어도 15초 동안 한 번
{ const j = Judge(); run(() => [k()], 10, j); assert.match(run(() => [k({ z: 8, vz: -5 })], 30, j, 3)[0][1], /다가옵니다/); } // 서 있던 것이 움직이면 다시
assert.match(run(() => [k(), k({ id: 2, label: 'car', name: '자동차', z: 9, vz: -6 })], 20)[0][1], /자동차가 다가/); // 급한 것부터
// 묻고 답하기와 명령
assert.equal(summary([k(), k({ id: 2, name: '사람', z: 2 }), k({ id: 3, name: '사람', z: 5 })]), '카메라에 자전거 1, 사람 2 보입니다. 가장 가까운 것은 약 2미터 앞 사람입니다.');
assert.match(summary([]), /직접 살펴/);
for (const [t, want] of [['카메라 켜 줘', 'on'], ['앞 살펴 줘', 'on'], ['앞 살피기 시작', 'on'], ['카메라 꺼', 'off'], ['앞 살피기 그만', 'off'], ['앞에 뭐가 보여', 'what'], ['앞에 단속 카메라 있어', null], ['앞에 뭐 있어', null], ['CCTV 카메라 켜 줘', null], ['서울역까지 가자', null], ['앞에 사고 있어', null]]) assert.equal(order(t), want, t);
console.log('ok');
