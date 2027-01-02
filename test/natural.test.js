const assert = require('node:assert'), { aloud, trim } = require('../natural.js');
for (const [a, b] of [['300미터 앞에서, 왼쪽 길', '삼백미터 앞에서, 왼쪽 길'], ['1.2킬로미터, 약 12분', '일 점 이킬로미터, 약 십이분'], ['주의할 곳이 4곳', '주의할 곳이 네 곳'], ['20곳과 21곳', '스무 곳과 스물한 곳'], ['오전 5:43', '오전 다섯 시 사십삼 분'], ['1번', '일번'], ['약 4시간 54분', '약 네 시간 오십사분'], ['도로 CCTV, 서초IC', '도로 씨씨티비, 서초아이씨'], ['지금 시속 80킬로미터', '지금 시속 팔십킬로미터'], ['10000', '만'], ['105', '백오'], ['국도 1호선', '국도 일호선']]) assert.equal(aloud(a), b);
const quiet = n => Array(n).fill(0), cut = trim(Int16Array.from([...quiet(500), ...Array(300).fill(9000), ...quiet(900)]), 1000);
assert.equal(cut.length, 60 + 300 + 119); assert.equal(cut[60], 9000); assert.equal(trim(new Int16Array(50), 1000).length, 50);
console.log('ok');
