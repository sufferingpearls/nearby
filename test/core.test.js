const assert = require('assert'), C = require('../core.js');
const o = { lat: 37.5663, lon: 126.9779 };
const n = (id, dLat, dLon, tags) => ({ type: 'node', id, lat: o.lat + dLat, lon: o.lon + dLon, tags });
assert(Math.abs(C.distance(o, { lat: o.lat + 0.001, lon: o.lon }) - 111) < 1);
assert.equal(C.direction(o, { lat: o.lat, lon: o.lon + .001 }), '동쪽');
assert.equal(C.direction(o, { lat: o.lat - .001, lon: o.lon }), '남쪽');
const ps = C.parse({ elements: [
  n(1, .001, 0, { amenity: 'cafe', name: '가까운카페' }), n(2, .002, 0, { amenity: 'cafe', name: '먼카페' }),
  n(3, .002, 0, { amenity: 'restaurant', name: '식당' }), n(4, .001, 0, { shop: 'convenience' }),
  n(5, 0, .001, { leisure: 'park', access: 'private', name: '사유지' }), n(6, 0, .001, { building: 'yes' }),
  { type: 'way', id: 7, center: { lat: o.lat, lon: o.lon + .0005 }, tags: { building: 'yes', name: '빌딩' } },
  n(8, .00101, 0, { amenity: 'cafe', name: '가까운카페' }), n(9, .009, 0, { leisure: 'park', name: '먼공원' }),
] });
assert.deepEqual(ps.map(p => p.id), ['node1', 'node2', 'node3', 'node4', 'way7', 'node9']);
const r = (hour, x = {}) => C.recommend(ps, o, { hour, ...x }).map(x => x.p.name);
assert.equal(r(12)[0], '식당');
assert.equal(r(15)[0], '가까운카페');
assert.equal(r(1)[0], '편의점');               // 자정을 넘는 시간대
assert(!r(15).includes('먼카페'));              // 종류별 하나
assert.deepEqual(r(15, { group: 'eat' }), ['가까운카페', '먼카페', '식당']);
assert(!r(9).includes('먼공원'));               // 반경 밖
assert(!r(15, { exclude: 'node1' }).includes('가까운카페'));
assert.equal(C.nearby(ps, o, 500)[0].p.name, '빌딩');
assert.equal(C.hoursText('Mo-Fr 09:00-18:00; PH off'), '월-금 09:00-18:00; 공휴일 휴무');
const g = C.ring(o, 100, .1).geometry, m = C.middle(g);
assert(g.coordinates[0].every(([lon, lat]) => Math.abs(C.distance(o, { lat, lon }) - 100) < 1));
assert(C.distance(o, m) < 1);
// 관심사: 시간대가 맞지 않아도 앞에 오고 이유가 남는다
const liked = C.recommend(ps, o, { hour: 12, likes: ['카페'] });
assert.deepEqual(liked.slice(0, 2).map(x => x.p.name), ['가까운카페', '먼카페']);
assert.deepEqual(liked[0].likes, ['카페']);
assert.equal(C.recommend(ps, o, { hour: 12, likes: ['빌딩'] })[0].p.name, '빌딩'); // 이름으로 찾기
const pt = (x, sub, name, cls) => ({ geometry: { type: 'Point', coordinates: [o.lon + x, o.lat] }, properties: { class: cls || sub, subclass: sub, name } });
const tp = C.fromTiles([pt(0, 'cafe', '가'), pt(.001, 'tennis', '나', 'pitch'), pt(.001, 'station', '역', 'railway'), pt(.001, 'pitch', '코트')]);
assert.deepEqual(tp.map(p => p.label), ['카페', '지하철역', '운동시설']);
const [court] = C.parse({ elements: [n(20, 0, 0, { leisure: 'pitch', sport: 'tennis;soccer' })] });
assert(C.match(court, '테니스') && !C.match(court, '농구'));
// 길 안내
const line = [[0, 0], [0, .001], [.001, .001]].map(([x, y]) => [o.lon + x, o.lat + y]);
const rt = C.toRoute({ code: 'Ok', routes: [{ geometry: { coordinates: line }, legs: [{ steps: [
  { distance: 111, name: '세종대로', maneuver: { type: 'depart' } }, { distance: 88, name: '', maneuver: { type: 'turn', modifier: 'right' } }, { distance: 0, name: '', maneuver: { type: 'arrive' } }] }] }] });
assert.deepEqual(rt.steps.map(s => s.text), ['세종대로 방향으로 출발하세요', '오른쪽으로 가세요', '목적지에 도착합니다']);
let g1 = C.progress(rt, { lat: o.lat + .0005, lon: o.lon + .0001 });
assert(g1.next === 1 && Math.abs(g1.along - 55) < 2 && Math.abs(g1.off - 9) < 1);
g1 = C.progress(rt, { lat: o.lat + .001, lon: o.lon + .0005 }, 110);
assert(g1.next === 2 && Math.abs(g1.left - 44) < 2);
assert(Math.abs(C.bearing(C.pointAt(rt, 120), C.pointAt(rt, 180)) - 90) < 1);
assert.throws(() => C.toRoute({ code: 'NoRoute' }));
// 말로 하는 명령
const cmd = t => { const c = C.command(t); return [c.type, c.q ?? c.name ?? c.n ?? c.flat, c.go ?? c.off].filter(x => x !== undefined).join(); };
for (const [t, want] of [['가까운 카페 안내해 줘', 'find,카페,true'], ['서울도서관으로 가자', 'find,서울도서관으로,true'], ['근처 약국 어디야?', 'find,약국,false'],
  ['커피 마시고 싶어', 'find,커피,false'], ['추천해 줘', 'recommend'], ['여기서 뭐 하지', 'recommend'], ['2번 안내해 줘', 'pick,1,true'], ['첫 번째', 'pick,0,false'],
  ['안내 시작', 'go'], ['안내 그만', 'stop'], ['여기 어디야', 'where'], ['3D로 보여줘', 'dim,false'], ['2D', 'dim,true'], ['관심사에 사진 추가해 줘', 'like,사진,false'], ['관심사에서 커피 빼 줘', 'like,커피,true'], ['길 미리 보여줘', 'preview']])
  assert.equal(cmd(t), want, t);
for (const t of ['덕수궁 차로 안내해 줘', '카플레이 덕수궁', '덕수궁 운전해서 가자']) {
  const c = C.command(t); assert(c.car && c.go && c.type === 'find' && c.q === '덕수궁', t + JSON.stringify(c));
}
assert.equal(C.command('카플레이로').type, 'go');
assert.equal(C.carLinks({ lat: 1, lon: 2, name: 'a,b' }).kakao, 'https://map.kakao.com/link/to/a%20b,1,2');
assert.equal(C.find(ps, o, '식당으로').name, '식당');
assert.equal(C.find(ps, o, '커피').name, '가까운카페');
assert.equal(C.find(ps, o, '수족관'), null);
// 도로표지 행선지와 출구, 직진 안내 생략
const sg = C.toRoute({ code: 'Ok', routes: [{ geometry: { coordinates: line }, legs: [{ steps: [
  { maneuver: { type: 'depart' }, distance: 10 }, { maneuver: { type: 'new name', modifier: 'straight' }, name: '가로', distance: 10 },
  { maneuver: { type: 'off ramp', modifier: 'slight right' }, destinations: '50: 인천, 원주', exits: '45B', distance: 10 }, { maneuver: { type: 'arrive' }, distance: 0 }] }] }] });
assert.equal(sg.steps.length, 3); assert.equal(sg.steps[1].at, 20); assert.equal(sg.steps[1].text, '인천·원주 방향, 45B번 출구로 빠지세요');
assert.equal(C.command('걸어서 서울역까지 안내해 줘').walk, true); assert(!C.command('서울역 안내해 줘').walk);
assert.equal(C.spoken('서울역까지 차로 3.0km입니다. 사고 이력이 있습니다(3건).'), '서울역까지 차로 3킬로미터예요. 사고 이력이 있어요, 3건.');
assert.equal(C.spoken('320미터 앞에 공사 구간입니다.'), '300미터 앞에 공사 구간이에요.');
assert.deepEqual(C.voices([{ name: 'Yuna (Compact)', lang: 'ko-KR', voiceURI: 'compact' }, { name: 'Google 한국의', lang: 'ko-KR', voiceURI: 'g' }, { name: 'SunHi Online (Natural)', lang: 'ko-KR', voiceURI: 'n' }, { name: 'X', lang: 'en-US', voiceURI: 'x' }]).map(v => v.voiceURI), ['n', 'g', 'compact']);
for (const [q, a] of [['지금 왜 막혀?', 'cause'], ['앞에 사고 났어?', 'traffic'], ['몇 차로로 가야 돼', 'lane'], ['얼마나 남았어', 'eta'], ['CCTV 보여줘', 'cctv'], ['다음 어디서 꺾어', 'next'], ['여기 사고 많은 곳이야?', 'history'], ['좌회전 언제 해', 'next']]) assert.equal(C.command(q).about, a, q);
for (const q of ['서울역까지 차로 가자', '가까운 카페 안내해 줘', '추천해 줘', '앞에 위험한 곳 있어', '안내 끝']) assert.notEqual(C.command(q).type, 'ask', q);
{
  const a = { lat: 37.5, lon: 127, acc: 8, t: 0 }, b = m => ({ lat: 37.5 + m / 111195, lon: 127, acc: 8, t: 1000 });
  assert.equal(C.speedOf(16.7, a, b(5)), 16.7); assert.equal(C.speedOf(.3, null, a), 0); assert.equal(C.speedOf(0, a, b(20)), 0);
  assert.equal(C.speedOf(null, null, a), null); assert(Math.abs(C.speedOf(null, a, b(20)) - 20) < .1); assert.equal(C.speedOf(-1, a, b(1)), 0);
  assert.equal(C.speedOf(null, a, { ...b(20), acc: 80 }), null); assert.equal(C.speedOf(null, a, b(500)), null);
}
for (const q of ['지금 속도 얼마야', '지금 몇 킬로야', '시속 몇이야']) assert.equal(C.command(q).about, 'speed', q);
assert.equal(C.command('몇 킬로 남았어').about, 'eta'); assert.equal(C.command('제한속도 얼마야').about, 'limit');
for (const [q, by] of [['소리 줄여 줘', -1], ['소리가 너무 큰데', -1], ['볼륨 키워', 1], ['소리 크게 해 줘', 1], ['목소리 작게', -1]]) assert.deepEqual(C.command(q), { type: 'volume', by }, q);
for (const q of ['브리핑 건너뛰기', '건너뛰어', '브리핑 없이', '바로 출발']) assert.equal(C.command(q).type, 'skip', q);
assert.equal(C.command('브리핑 해 줘').type, 'brief');
for (const [q, type] of [['경로 재설정', 'reroute'], ['경로 다시 찾아 줘', 'reroute'], ['다른 길로 가자', 'reroute'], ['여기 어디야', 'where'], ['지금 지나는 동네 이름이 뭐야', 'where'], ['이 동네는 뭐가 유명해', 'story'], ['저 건물 뭐야', 'story'], ['또 뭐 있어', 'story'], ['남산타워에 대해 알려줘', 'topic'], ['숭례문은 뭐야', 'topic'], ['거기로 가자', 'there'], ['근처 주유소 있어?', 'find'], ['화장실 어디야', 'find'], ['목적지를 대전역으로 바꿔 줘', 'trip'], ['이 근처 뭐 할만해', 'recommend'], ['2번', 'pick'], ['앞에 위험한 곳 있어', 'ahead'], ['서울역까지 가자', 'find'], ['여기서 남산까지 브리핑', 'trip']]) assert.equal(C.command(q).type, type, q);
assert.equal(C.command('목적지를 대전역으로 바꿔 줘').to, '대전역'); assert.equal(C.command('숭례문은 뭐야').name, '숭례문'); assert.equal(C.command('다른 길로 가자').other, true);
const H = require('../here.js'), here = { lat: 37.5, lon: 127 };
assert.equal(H.side(here, { lat: 37.5, lon: 127.01 }, 0), '오른쪽'); assert.equal(H.side(here, { lat: 37.5, lon: 127.01 }, 180), '왼쪽'); assert.equal(H.side(here, { lat: 37.51, lon: 127 }, 0), '앞쪽'); assert.equal(H.side(here, here, null), '');
assert.equal(H.brief('숭례문(崇禮門, 영어: Sungnyemun (Gate))은 조선의 수도였던 한양의 4대문 중의 하나이다. 1398년에 세웠다. 세 번째 문장이다.'), '숭례문은 조선의 수도였던 한양의 4대문 중의 하나이다. 1398년에 세웠다.');
assert.equal(H.facility('기름 넣을 데 있어'), '주유소');
for (const [q, type, name] of [['집으로 가자', 'base', '집'], ['집', 'base', '집'], ['회사', 'base', '회사'], ['퇴근하자', 'base', '집'], ['여기를 집으로 등록해 줘', 'mark', '집'], ['지금 위치 회사로 저장', 'mark', '회사']]) assert.deepEqual(C.command(q), { type, name }, q);
for (const q of ['휴게소 어디야', '졸려', '쉴 곳 있어?']) assert.equal(C.command(q).about, 'rest', q);
assert.equal(C.command('안성휴게소까지 가자').type, 'find');
{
  const st = {}; let due = 0, t = 1e9;
  for (let i = 0; i <= 7300; i++, t += 1000) due += C.driving(st, true, t); assert.equal(due, 1);
  for (let i = 0; i < 1800; i++, t += 1000) due += C.driving(st, true, t); assert.equal(due, 2);
  for (let i = 0; i < 700; i++, t += 1000) C.driving(st, false, t); assert.equal(st.sum, 0); assert.equal(C.driving(st, true, t + 9e6), false);
}
{ // 공유 링크
  const C = require('../core.js'), to = { lat: 37.4979, lon: 127.0276, name: '강남역, 2번 & 출구' }, from = { lat: 37.55, lon: 126.97, name: '서울역' };
  assert.deepEqual(C.openTrip(C.packTrip({ to, from, mode: 'walk' })), { to, from, mode: 'walk' });
  assert.deepEqual(C.openTrip(C.packTrip({ to, mode: 'car' })), { to, from: null, mode: 'car' });
  for (const bad of ['', '#', '#to=abc', '#to=10,10,x', '#to=37.5,127,', '#to=37.5,127,가&from=x']) assert.equal(C.openTrip(bad), null, bad);
  assert.equal(C.openTrip('#to=37.5,127,' + '가'.repeat(99)).to.name.length, 40);
  for (const s of ['경로 공유해 줘', '이 길 친구한테 보내줘', '공유해 줘']) assert.equal(C.command(s).type, 'share', s);
}
{ // 지금 도로 이름
  const C = require('../core.js'), r = { roads: [{ at: 0, name: '청파로' }, { at: 1000, name: '' }, { at: 1100, name: '한강대로' }] };
  assert.deepEqual([0, 999, 1050, 1100, 9999].map(d => C.roadAt(r, d)), ['청파로', '청파로', '', '한강대로', '한강대로']);
}
{ // 지나는 동네
  const C = require('../core.js');
  assert.equal(C.townOf({ quarter: '한강로1가', suburb: '한강로동', borough: '용산구', city: '서울특별시' }), '용산구 한강로동');
  assert.equal(C.townOf({ village: '문주리', city: '충주시', province: '충청북도' }), '충주시 문주리');
  assert.equal(C.townOf(undefined), ''); assert.equal(C.townOf({ city: '세종특별자치시' }), '세종특별자치시');
}
{ // 종류인가 이름인가
  const C = require('../core.js');
  for (const q of ['맛집', '카페', '조용한 카페']) assert(C.isKind(q), q);
  for (const q of ['강남역', '부산', '성심당 본점', '롯데월드타워', '서울 중구 세종대로 110']) assert(!C.isKind(q), q);
}
for (const s of ['전체 경로 보여줘', '전체경로보기', '길 전체 보여 줘']) assert.equal(require('../core.js').command(s).type, 'whole', s);
{ // 목적지 후보
  const C = require('../core.js'), at = { lat: 37.5547, lon: 126.969 };
  const r = (name, lat, lon, category, type, rest) => ({ name, lat: String(lat), lon: String(lon), category, type, display_name: [name, ...rest.split(',')].join(', ') + ', 대한민국' });
  const gn = [[37.4942, 127.0296], [37.5002, 127.0268], [37.4975, 127.0268]].map(([a, b]) => r('강남역', a, b, 'highway', 'bus_stop', '강남대로,역삼1동,강남구,서울특별시,06241'));
  assert.equal(C.picks([...gn, r('강남역 일대 공사', 37.5, 126.99, 'landuse', 'construction', '반포동,서초구,서울특별시')], '강남역', at).length, 1, '정류장은 한 곳');
  const mk = C.picks([r('중앙시장', 36.3283, 127.4344, 'highway', 'bus_stop', '원동,중앙동,동구,대전광역시'), r('중앙시장', 37.567, 127.0196, 'building', 'roof', '퇴계로83길,황학동,중구,서울특별시,04576'), r('중앙시장', 35.8442, 129.2062, 'amenity', 'marketplace', '화랑로,노서동,성건동,경주시,경상북도'), r('중앙시장', 35.8439, 129.2069, 'highway', 'bus_stop', '금성로,노서동,성건동,경주시,경상북도')], '중앙시장', at);
  assert.deepEqual(mk.map(p => p.area), ['서울특별시 중구 황학동', '경상북도 경주시 성건동', '대전광역시 동구 중앙동']);
  assert.equal(mk[0].road, '퇴계로83길'); assert.equal(mk[1].kind, '시장');
  assert.equal(C.picks([r('부산광역시', 35.18, 129.07, 'boundary', 'administrative', ''), r('부산식당', 37.5, 127, 'amenity', 'restaurant', '중구,서울특별시')], '부산', at)[0].name, '부산광역시');
  const ad = C.picks([r('서울특별시청', 37.5667, 126.9784, 'amenity', 'townhall', '110,세종대로,중구,서울특별시'), r('서울도서관', 37.5663, 126.9778, 'amenity', 'library', '110,세종대로,중구,서울특별시')], '서울 중구 세종대로 110', at);
  assert.equal(ad.length, 1); assert.equal(ad[0].name, '서울 중구 세종대로 110');
  const seen = C.picks([r('중앙시장', 35.8442, 129.2062, 'amenity', 'marketplace', '성건동,경주시,경상북도')], '중앙시장', at, [{ name: '중앙시장 · 성건동', lat: 35.8442, lon: 129.2063 }]);
  assert.equal(seen.length, 1); assert(seen[0].past && seen[0].area.includes('경주시'));
  assert.equal(C.looser('스타벅스 강남점'), '스타벅스 강남'); assert.equal(C.looser('성심당 본점'), '성심당'); assert.equal(C.looser('강남역'), '');
}
{ // 해: 서울의 2027년 1월 2일은 07:47에 뜨고 17:25에 진다. 정오 무렵 높이 약 29도, 남쪽.
  const { sun } = require('../core.js'), p = { lat: 37.5663, lon: 126.9779 }, at = t => sun(p, Date.parse(`2027-01-02T${t}:00+09:00`));
  assert(Math.abs(at('07:47').alt + .8) < .8 && Math.abs(at('17:25').alt + .8) < .8);
  assert(Math.abs(at('12:36').alt - 29.5) < 1 && Math.abs(at('12:36').dir - 180) < 2);
  assert(at('00:30').alt < -60 && at('09:00').dir < 150 && at('16:00').dir > 215);
  assert(Math.abs(sun(p, Date.parse('2027-06-21T12:35:00+09:00')).alt - 75.9) < 1);
}
console.log('ok');

// 갈림길: 빠지는 길은 이어질 도로 이름과 미리 옮길 차로까지, 방향이 어긋나면 도로가 놓인 순서를 따른다
{
  const X = (type, modifier, name, d, bearings, out, lanes) => ({ distance: d, name, maneuver: { type, modifier }, intersections: [{ bearings, entry: bearings.map(b => b !== 180), in: bearings.indexOf(180), out, lanes }] });
  const mk = list => C.toRoute({ code: 'Ok', routes: [{ geometry: { coordinates: [[127, 37], [127, 37.1]] }, legs: [{ steps: [...list, { distance: 0, name: '', maneuver: { type: 'arrive' } }] }] }] }).steps;
  const main = { distance: 3000, name: '과천대로', maneuver: { type: 'depart' } };
  let s = mk([main, X('off ramp', 'slight right', '', 300, [0, 12, 180], 1, [{ valid: false }, { valid: false }, { valid: true }]), X('merge', 'slight left', '경수대로', 2000, [0, 180], 0)]);
  assert.equal(s[1].say, '경수대로 방향, 오른쪽 길로 빠지세요.'); assert.equal(s[1].early, '앞에서 오른쪽으로 빠지니, 오른쪽 끝 차로를 타세요.');
  assert.equal(s[2].say, '경수대로 방향, 왼쪽 본선에 합류하세요.');
  s = mk([main, X('fork', 'slight right', '과천대로', 300, [0, 15, 180], 0), X('fork', 'slight left', '과천대로', 2000, [15, 180, 345], 2)]);
  assert.equal(s[1].say, '과천대로 그대로, 직진하세요.'); assert.match(s[1].early, /빠지지 말고 직진/); assert.equal(s[1].then, '이어서 300미터 뒤 왼쪽입니다.'); assert.equal(s[2].say, '과천대로 그대로, 왼쪽 길로 가세요.');
  s = mk([main, X('fork', 'slight right', '가길', 900, [0, 20, 180, 340], 0)]); assert.equal(s[1].say, '가길 방향, 가운데 길로 가세요.');
}
