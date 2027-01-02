const assert = require('node:assert'), { Line, BREATH, TURN } = require('../voice.js');
// 가짜 시계와 가짜 목소리: 한 글자에 100밀리초
function rig() {
  let t = 0, id = 0, jobs = []; const log = [];
  const clock = { set: (f, ms) => { jobs.push({ id: ++id, at: t + ms, f }); return id; }, clear: x => { jobs = jobs.filter(j => j.id !== x); } };
  const synth = { speaking: false, mute: false, speak(u) { log.push([t, u.text]); if (synth.mute) return; synth.speaking = true; synth.u = u; clock.set(() => { if (synth.u === u) { synth.speaking = false; u.onend(); } }, u.text.length * 100); }, cancel() { const u = synth.u; synth.u = null; synth.speaking = false; u?.onerror?.(); } };
  const run = until => { for (;;) { jobs.sort((a, b) => a.at - b.at || a.id - b.id); if (!jobs.length || jobs[0].at > until) break; const j = jobs.shift(); t = j.at; j.f(); } t = until; };
  return { line: Line(synth, clock), log, run, synth };
}
const u = (...a) => a.map(text => ({ text, rate: 1 }));
{ const r = rig(); let done = 0; r.line.say(u('가나다', '라마'), { done: () => done++ }); r.line.say(u('바'), {}); r.run(9000);
  assert.deepEqual(r.log, [[0, '가나다'], [300 + BREATH, '라마'], [300 + BREATH + 200 + TURN, '바']]); assert.equal(done, 1); assert(!r.line.busy()); }
{ const r = rig(); r.line.say(u('첫문장', '둘째', '셋째')); r.run(100); r.line.say(u('좌회전'), { urgent: true }); r.run(9000);
  assert.deepEqual(r.log.map(x => x[1]), ['첫문장', '좌회전', '둘째', '셋째']); assert.equal(r.log[1][0], 300 + 250); }
{ const r = rig(); r.line.say(u('첫문장', '둘째')); r.run(400); r.line.say(u('좌회전'), { urgent: true }); r.run(600); assert.equal(r.log[1][1], '좌회전'); assert.equal(r.log[1][0], 550); } // 쉬는 중이면 덜 쉰다
{ const r = rig(); let done = 0; r.line.say(u('하나둘', '셋'), { done: () => done++ }); r.run(100); r.line.say(u('끊고'), { cut: true }); r.run(9000);
  assert.deepEqual(r.log.map(x => x[1]), ['하나둘', '끊고']); assert.equal(done, 1, '끊긴 말도 끝났다고 알린다'); }
{ const r = rig(); r.synth.mute = true; r.line.say(u('가', '나')); r.run(20000); assert.equal(r.log.length, 2, '끝 신호가 없어도 넘어간다'); assert(!r.line.busy()); }
{ const r = rig(); r.line.say(u('가나')); r.line.stop(); r.run(5000); assert.equal(r.log.length, 1); assert(!r.line.busy()); }
{ const r = rig(); r.synth.mute = true; r.synth.speaking = true; r.line.say(u('가', '나')); r.run(60000); assert.equal(r.log.length, 2, '말하는 중으로 굳어도 풀린다'); }
{ // 밀려서 늦은 말은 버리고 다음 말을 한다
  const spoke = [], synth = { speaking: false, speak: u => spoke.push(u), cancel() {} }, jobs = [], clock = { set: f => jobs.push(f), clear() {} }, line = Line(synth, clock);
  const a = { text: 'a' }, late = { text: 'late', by: Date.now() - 1 }, b = { text: 'b', by: Date.now() + 9000 };
  line.say([a]); line.say([late]); line.say([b]); a.onend(); jobs.pop()(); assert.deepEqual(spoke.map(u => u.text), ['a', 'b']);
}
console.log('ok');
