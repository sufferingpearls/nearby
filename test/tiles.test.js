const assert = require('node:assert'), T = require('../tiles.js'), { parks } = require('../here.js');
// 작은 타일을 손으로 만들어 읽어 본다
const num = n => { const o = []; do { o.push(n % 128 + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; }, len = (k, b) => [...num(k * 8 + 2), ...num(b.length), ...b], txt = s => [...Buffer.from(s)], zag = n => n < 0 ? -n * 2 - 1 : n * 2;
const feat = (tags, x, y) => len(2, [...len(2, tags.flatMap(num)), 24, 1, ...len(4, [9, zag(x), zag(y)].flatMap(num))]);
const layer = name => len(3, [...len(1, txt(name)), ...feat([0, 0, 1, 1], 2048, 1024), ...feat([0, 2], -5, 4096), ...['subclass', 'name:ko'].flatMap(k => len(3, txt(k))), ...['parking', '가 공영주차장', 'fuel'].flatMap(v => len(4, len(1, txt(v)))), 40, ...num(4096)]);
const tile = Uint8Array.from([...layer('poi'), ...layer('other')]).buffer, got = T.points(tile, 13970, 6344);
assert.equal(got.length, 2); assert.deepEqual([got[0].name, got[0].kind, got[1].kind], ['가 공영주차장', 'parking', 'fuel']);
const [x, y] = T.tileOf(got[0].lat, got[0].lon); assert(Math.abs(x - 13970.5) < 1e-6 && Math.abs(y - 6344.25) < 1e-6);
assert.throws(() => T.points(tile.slice(0, 40), 0, 0));
// 이름 있는 공영을 먼저, 전용은 빼고, 같은 자리는 한 번만
const p = (name, d, n) => ({ name, d, lat: 37 + n / 1000, lon: 127 }), list = parks([p('', 100, 1), p('', 110, 1.1), p('직원 전용 주차장', 20, 2), p('나 공영주차장', 400, 4), p('다빌딩', 300, 6)]);
assert.deepEqual(list.map(x => x.name), ['나 공영주차장', '', '다빌딩 주차장'].map((n, i) => n || list[i].name)); assert.equal(list.length, 3); assert.match(list[1].name, /주차장/);
(async () => {
  const urls = [], near = await T.near('t/{z}/{x}/{y}', got[0], 700, 'parking', async u => { urls.push(u); if (/13971/.test(u)) throw new Error('x'); return tile; });
  assert(near.length >= 1 && near[0].d < 1); await assert.rejects(T.near('{x}', got[0], 300, 'parking', async () => { throw new Error('막힘'); }), /막힘/); // 못 받은 것과 없는 것은 다르다
  console.log('ok');
})();
