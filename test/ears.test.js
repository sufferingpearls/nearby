const assert = require('node:assert'), { Ears, called } = require('../ears.js');
for (const [t, want] of [['내비야 여기 어디야', '여기 어디야'], ['네비야, 다른 길로 가자', '다른 길로 가자'], ['나비야', ''], ['헤이 내비야 왜 막혀', '왜 막혀'], ['오늘 점심 뭐 먹을까', null], ['내비가 이상해', null], ['그러니까 내비야 주유소 찾아 줘', '주유소 찾아 줘'], ['나비가 날아가', null]]) assert.equal(called(t), want, t);
let now = 0, jobs = [], log = [], busy = false, made = [];
const clock = { now: () => now, set: (f, ms) => { const j = { f, at: now + ms }; jobs.push(j); return j; }, clear: j => { jobs = jobs.filter(x => x !== j); } };
const run = ms => { const end = now + ms; for (;;) { const j = jobs.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!j) break; jobs = jobs.filter(x => x !== j); now = j.at; j.f(); } now = end; };
class R { start() { made.push(this); } abort() { this.gone = true; } }
const say = (r, t, isFinal = true) => r.onresult({ results: [Object.assign([{ transcript: t }], { isFinal })] }), last = () => made[made.length - 1];
const e = Ears({ Recognition: R, busy: () => busy, clock, onCommand: t => log.push(t), onCall: () => log.push('?'), onState: s => log.push('#' + s) });
e.start(); run(10); log = [];
say(last(), '우리끼리 하는 이야기'); assert.deepEqual(log, []); // 부르지 않은 말은 흘려듣는다
run(2000); last().onend(); run(400); assert.equal(made.length, 2); log = [];
say(last(), '내비야 여기 어디야'); assert.deepEqual(log, ['여기 어디야']); run(600); log = [];
say(last(), '내비야'); run(1500); last().onend(); run(400); say(last(), '다른 길로 가자'); assert.deepEqual(log.filter(x => x[0] !== '#'), ['?', '다른 길로 가자']); run(600); log = [];
say(last(), '내비야 왜 막혀', false); run(1400); assert.deepEqual(log, ['왜 막혀']); run(600); log = [];
busy = true; say(last(), '내비야 300미터 앞에서'); assert.deepEqual(log, []); busy = false; // 앱이 말하는 동안은 무시
const n = made.length; e.hold(); run(3000); assert.equal(made.length, n); e.free(); run(600); assert.equal(made.length, n + 1);
last().onerror({ error: 'not-allowed' }); last().onend(); assert.equal(e.on, false); assert(log.includes('#denied'));
e.start(); for (let i = 0; i < 8 && e.on; i++) { last().onend(); run(1100); } assert(log.includes('#broken'));
console.log('ok');
