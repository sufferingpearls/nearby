import assert from 'node:assert';
import { createRequire } from 'node:module';
import { parseCSV, compact } from '../tools/build-data.mjs';
import { convert } from '../tools/live.mjs';
const require = createRequire(import.meta.url), T = require('../trip-core.js'), C = require('../core.js');
const o = { lat: 37.5, lon: 127 }, at = (x, y) => ({ lat: o.lat + y / 111320, lon: o.lon + x / (111320 * Math.cos(o.lat * Math.PI / 180)) });
const ll = (x, y) => { const p = at(x, y); return [p.lon, p.lat]; };
// 북쪽 500m, 동쪽 300m
const route = C.toRoute({ code: 'Ok', routes: [{ duration: 600, geometry: { coordinates: [ll(0, 0), ll(0, 500), ll(300, 500)] }, legs: [{ steps: [
  { distance: 500, name: 'A길', maneuver: { type: 'depart' } },
  { distance: 20, name: 'B길', maneuver: { type: 'turn', modifier: 'right' }, intersections: [{ bearings: [0, 60, 90, 180, 270], entry: [true, true, true, false, true], in: 3, out: 2 }] },
  { distance: 280, name: '', maneuver: { type: 'turn', modifier: 'left' }, intersections: [{ bearings: [0, 90, 270], entry: [true, true, false], in: 2, out: 1 }] },
  { distance: 0, name: '', maneuver: { type: 'arrive' } }] }] }] });
const j = T.moves(route, 'walk');
assert.equal(j.length, 2); assert.equal(j[0].level, 2);
assert(/비슷한 방향/.test(j[0].text) && /5갈래/.test(j[0].text) && /20m 뒤/.test(j[0].text), j[0].text);
const node = (id, x, y, tags) => ({ type: 'node', id, ...at(x, y), tags }), way = (id, pts, tags) => ({ type: 'way', id, geometry: pts.map(p => at(...p)), tags });
const osm = T.fromOsm({ elements: [
  node(1, 3, 200, { traffic_calming: 'bump' }), node(2, 100, 200, { traffic_calming: 'bump' }),
  way(3, [[0, 50], [0, 150]], { highway: 'footway', surface: 'gravel' }),           // 경로와 겹침
  way(4, [[-50, 300], [50, 300]], { highway: 'residential', surface: 'gravel' }),    // 가로지르기만 함
  way(5, [[10, 400], [60, 400]], { highway: 'construction' }), way(6, [[0, 420], [3, 440]], { highway: 'steps' }),
] }, route, 'walk');
assert.deepEqual(osm.map(i => i.id).sort(), ['node1', 'way3', 'way5', 'way6']);
assert(Math.abs(osm.find(i => i.id === 'way3').along - 50) < 12 && /100m 구간|110m 구간|120m 구간/.test(osm.find(i => i.id === 'way3').text));
assert(T.hazardQuery(route, 'car', 0, 800).includes('speed_camera') && !T.hazardQuery(route, 'walk', 0, 800).includes('speed_camera'));
// 사고다발지: 2개 연도를 한 지점 이력으로, 먼 곳은 제외
const p = at(20, 250), q = at(900, 250);
const acc = T.accidents([[p.lat, p.lon, '보행어린이', 2023, '가', 3, 4, 0, 1], [p.lat, p.lon, '자전거', 2024, '가', 5, 5, 1, 2], [q.lat, q.lon, '자전거', 2024, '나', 9, 9, 0, 0]], route);
assert.equal(acc.length, 1);
assert(/2023~2024년/.test(acc[0].text) && /사고 8건, 사상자 9명, 사망 1명/.test(acc[0].text) && acc[0].level === 3);
assert.deepEqual(T.history(acc).years, [[2023, 3], [2024, 5]]);
const old = [[p.lat, p.lon, '자전거', 2012, '가', 5, 5, 1, 2]];
assert.equal(T.accidents(old, route, 2025)[0].level, 1); assert.equal(T.accidents([], route).length, 0);
assert(T.cells(route).includes(T.cellOf(37.5, 127)));
// 묶기, 순서, 접근 경고
const m = T.merge([...osm, { ...osm[0], id: 'x', along: osm[0].along + 30 }]);
assert.equal(m.find(i => i.id === 'node1').count, 2);
assert(T.ahead(m, 210, 30).some(i => i.id === 'node1')); assert(!T.ahead(m, 300).some(i => i.id === 'node1'));
assert.equal(T.key(m, 1)[0].title, '도로 공사 구간');
assert.deepEqual(T.weather({ temperature_2m: 0, precipitation: 1, snowfall: 0, weather_code: 61, visibility: 9000, wind_gusts_10m: 5, is_day: 1 }), ['비가 얼어 결빙될 수 있습니다']);
const e = T.events(convert({ header: { resultCode: 0 }, body: { items: [{ coordX: String(at(10, 100).lon), coordY: String(at(10, 100).lat), eventType: '공사', roadName: 'A길', message: '1차로 통제' }, { coordX: '128', coordY: '36' }] } }), route);
assert.equal(e.length, 1); assert(e[0].level === 3 && e[0].text === 'A길: 1차로 통제');
assert.throws(() => convert({ header: { resultCode: 11 } })); assert.deepEqual(convert({ header: { resultCode: 0 }, body: { totalCount: 0 } }), []); assert.throws(() => convert({}));
const csv = '\uFEFF사고지역관리번호,사고연도,사고유형구분,위치코드,사고다발지역시도시군구,사고지역위치명,사고건수,사상자수,사망자수,중상자수,경상자수,부상신고자수,위도,경도,폴리곤\r\n1,2024,보행어린이,5,전북 정읍시1,"전북특별자치도 정읍시 상동(한솔초등학교 부근)",3,3,0,0,3,0,35.560543,126.873488,"{ a: [1,2] }"\r\n2,2024,자전거,5,x,y,3,3,0,0,3,0,,,""\r\n';
const built = compact(parseCSV(csv));
assert.deepEqual(built.cells['71_253'], [[35.56054, 126.87349, '보행어린이', 2024, '한솔초등학교 부근', 3, 3, 0, 0]]);
assert.equal(built.meta.skipped, 1);
// 말로 하는 명령
const c = C.command('서울역에서 덕수궁까지 차로 브리핑해 줘');
assert.deepEqual([c.type, c.from, c.to, c.car, c.carplay, c.brief], ['trip', '서울역', '덕수궁', true, false, true]);
assert.deepEqual([C.command('여기서부터 서울역까지').type, C.command('여기서부터 서울역까지').from], ['trip', '']);
assert.deepEqual([C.command('여기서 덕수궁까지 브리핑해 줘').type, C.command('여기서 덕수궁까지').from], ['trip', '']);
assert.equal(C.command('앞에 위험한 곳 있어').type, 'ahead'); assert.equal(C.command('브리핑 시작').type, 'brief');
// P턴과 차로 변경
const path = [[0, 0], [0, 300], [100, 300], [100, 200], [-300, 200], [-300, 900]], step = (type, modifier, distance, name = '') => ({ maneuver: { type, modifier }, distance, name });
const car = C.toRoute({ code: 'Ok', routes: [{ duration: 200, geometry: { coordinates: path.map(p => ll(...p)) }, legs: [{ steps: [step('depart', '', 300), step('turn', 'right', 100), step('turn', 'right', 100), step('turn', 'right', 400, '가로'), step('turn', 'right', 700), step('arrive', '', 0)] }] }] });
const mv = T.moves(car, 'car');
assert.equal(mv[0].kind, 'P턴'); assert.equal(mv[0].level, 2); assert.equal(mv.filter(m => m.kind === 'P턴').length, 1);
const lane = C.toRoute({ code: 'Ok', routes: [{ duration: 200, geometry: { coordinates: path.map(p => ll(...p)) }, legs: [{ steps: [step('depart', '', 300), step('turn', 'right', 200), step('turn', 'left', 400, '나로'), step('merge', 'slight left', 600), step('off ramp', 'slight left', 200), step('arrive', '', 0)] }] }] });
const lv = T.moves(lane, 'car');
assert.equal(lv[1].title, '왼쪽 차로로 변경: 나로'); assert.equal(lv[3].kind, '차로 변경'); assert(lv[1].from < lv[1].along);
assert(!T.moves(lane, 'walk').some(m => m.kind === '차로 변경'));
assert.equal(T.troubles([{ ...at(5, 250), n: 2 }, { ...at(900, 250), n: 1 }], route).length, 1);
assert.equal(T.cameras([{ ...at(5, 100), name: 'a', url: 'https://x/a.m3u8' }, { ...at(5, 120), name: 'b', url: 'http://x' }, { ...at(900, 100), name: 'c', url: 'https://x' }], route).length, 1);
assert.equal((await import('../tools/live.mjs')).convertCctv({ response: { data: [{ coordx: '127.1', coordy: '37.5', cctvname: '[경부선] 서초', cctvurl: 'https://x/y.m3u8' }] } })[0].lon, 127.1);
// 구간별 날씨: 지나갈 시각의 예보를 고르고, 이어지는 같은 날씨는 한 번만
const hr = (snow, t) => ({ hourly: { time: [0, 3600, 7200], temperature_2m: [5, t, t], precipitation: [0, 0, 0], snowfall: [0, snow, snow], weather_code: [0, 0, 0], wind_gusts_10m: [0, 0, 0], visibility: [9e3, 9e3, 9e3], is_day: [1, 1, 1] } });
const ws = T.atPassing([{ along: 0, after: 0 }, { along: 100, after: 3500 }, { along: 200, after: 7000 }], [hr(1, 0), hr(1, -1), hr(1, -2)], 0), wi = T.weatherItems(ws, route);
assert.equal(ws[1].w.temperature_2m, -1); assert.equal(wi.length, 1); assert.equal(wi[0].title, '눈 예보 구간'); assert.equal(wi[0].level, 2);
assert.equal(T.forecastPoints({ ...route, total: 400000 }).length, 12);
// 제한속도: 나란히 겹친 길만, 가로지르는 길과 옆길은 무시, 값이 엇갈리면 모름
{
  const way = (tags, ...g) => ({ type: 'way', tags: { highway: 'primary', ...tags }, geometry: g.map(([x, y]) => at(x, y)) });
  const L = (...w) => T.limits({ elements: w }, route, 0, 200);
  assert.deepEqual(L(way({ maxspeed: '50' }, [0, 0], [0, 100]), way({ maxspeed: '30' }, [-50, 60], [50, 60]), way({ maxspeed: '80' }, [9, 0], [9, 200])), [{ from: 0, to: 100, kmh: 50 }]);
  assert.equal(L(way({ maxspeed: '50' }, [0, 0], [0, 200]), way({ maxspeed: '80' }, [1, 0], [1, 200])).length, 0);
  assert.equal(L(way({ maxspeed: '60', 'maxspeed:backward': '40' }, [0, 200], [0, 0]))[0].kmh, 40);
  assert.equal(L(way({ maxspeed: 'KR:urban' }, [0, 0], [0, 200])).length, 0);
  const st = {}, go = (v, l, t) => T.speeding(st, v, l, t);
  assert.deepEqual(go(50.4, 50, 1e6), { over: false, warn: false }); assert.deepEqual(go(52, 50, 1001000), { over: true, warn: false }); assert.equal(go(60, 50, 1002000).warn, false);
  assert.equal(go(60, 50, 1005000).warn, true); assert.equal(go(60, 50, 1010000).warn, false); assert.equal(go(60, 50, 1066000).warn, true);
  assert.equal(go(60, 30, 1067000).warn, false); assert.equal(go(60, 30, 1070000).warn, true); assert.deepEqual(go(null, 30, 1071000), { over: false, warn: false }); assert.equal(go(90, null, 1072000).over, false);
}
assert(T.sameRoad(route, route)); assert(!T.sameRoad(route, { ...route, pts: route.pts.map(p => ({ ...p, lon: p.lon + .01 })) }));
{ // 휴게소: 진행 방향(북쪽) 오른쪽만
  const row = (x, y, full, name) => { const p = at(x, y); return [p.lat, p.lon, full, name]; };
  assert.deepEqual(T.rests([row(80, 100, 1, '상행'), row(-80, 100, 1, '하행'), row(900, 100, 1, '먼 곳')], route).map(r => r.name), ['상행']);
}
assert.equal(T.approach(1000, 260, 0), 740); assert.equal(T.approach(1000, 260, 1), 1000); assert.equal(T.approach(100, 260, 0), 0); assert(T.approach(1000, 260, .5) > 870);
{ // 브리핑은 출발지 근처에 몰리지 않는다
  const near = Array.from({ length: 30 }, (_, k) => ({ level: 2, along: 1000 + k * 100 })), rest = [{ level: 2, along: 200000 }, { level: 2, along: 390000 }, { level: 3, along: 300000 }];
  const got = T.key([...near, ...rest], 5).map(i => i.along);
  for (const r of rest) assert(got.includes(r.along)); assert.equal(got.length, 5);
}
{ // 사진 고르기
  const P = (await import('node:module')).createRequire(import.meta.url)('../photos.js');
  const a = (from, d, by, page, street = true) => ({ from, d, by, page, street, year: '2020' });
  const got = P.choose([a('위키미디어', 10, 'A', 'File:1'), a('위키미디어', 12, 'A', 'File:2'), a('위키미디어', 90, 'B', 'File:3'), a('위키백과', 300, '', 'File:4', false), a('위키백과', 50, '', 'File:1', false)]);
  assert.deepEqual(got.map(p => p.page), ['File:1', 'File:3', 'File:4']);
  assert.deepEqual(P.choose([]), []);
  assert(P.fresh({ at: 0, list: [1] }, 50 * 86400000)); assert(!P.fresh({ at: 0, list: [] }, 8 * 86400000)); assert(!P.fresh(null, 0));
}
console.log('ok');
{ // 브리핑: 사고·공사, 출구, 이정표를 지나는 순서대로. 자리는 기억하기 쉬운 이름으로 말한다
  const route = { total: 12000, pts: [{ lat: 37, lon: 127 }, { lat: 37.108, lon: 127 }], cum: [0, 12000], steps: [], roads: [{ at: 0, name: '가로' }, { at: 4000, name: '반포대교' }, { at: 5200, name: '나로' }, { at: 9000, name: '남산1호터널' }] };
  const marks = T.marks(route), item = (id, along, more) => ({ id, along, last: along, level: 2, kind: '사고다발지', title: id, text: '', ...more });
  assert.deepEqual(marks.map(m => [m.name, m.kind]), [['반포대교', '다리'], ['남산1호터널', '터널']]);
  const exit = item('j1', 5000, { move: true, kind: '진출입' }), live = item('e1', 7000, { live: true, level: 3 }), many = Array.from({ length: 20 }, (_, i) => item('a' + i, 200 + i * 500));
  const got = T.briefing([...many, exit, live], marks, route);
  assert(got.length <= 8); for (const x of [exit, live]) assert(got.includes(x)); assert(got.some(i => i.landmark)); assert.deepEqual(got, [...got].sort((a, b) => a.along - b.along));
  const say = m => m + 'm';
  assert.equal(T.place(exit, marks, say), '반포대교에서'); assert.equal(T.place(item('z', 5230), marks, say), '반포대교를 지나자마자'); assert.equal(T.place(item('z', 6200), marks, say), '반포대교를 지나 1000m 뒤'); assert.equal(T.place({ along: 50 }, marks, say), '출발하자마자'); assert.equal(T.place(item('x', 9500), marks, say), '남산1호터널을 지나 500m 뒤');
  const cross = T.marks(route, { elements: [{ type: 'node', lat: 37.045, lon: 127, tags: { junction: 'yes', name: '삼각지사거리' } }] }).find(m => m.kind === '교차로'); assert.equal(T.place(item('y', cross.along + 20), [cross], say), '삼각지사거리에서');
}
