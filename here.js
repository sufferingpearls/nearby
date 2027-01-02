// 지금 지나는 곳에 대한 질문: 어디인지, 무엇이 있는지(위키백과), 가까운 시설(OpenStreetMap). 받은 자료에 없으면 모른다고 한다.
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
  const T = typeof module !== 'undefined' ? require('./trip-core.js') : root.TripCore;
  const WIKI = 'https://ko.wikipedia.org/w/api.php';
  const FACILITY = {
    주유소: [/주유소|기름/, '["amenity"="fuel"]', 5000], 충전소: [/충전소|전기차\s?충전/, '["amenity"="charging_station"]', 5000], 화장실: [/화장실/, '["amenity"="toilets"]', 3000],
    주차장: [/주차장/, '["amenity"="parking"]["access"!="private"]', 1500], 휴게소: [/휴게소|쉼터|쉴\s?곳/, '["highway"~"^(services|rest_area)$"]', 40000], 편의점: [/편의점/, '["shop"="convenience"]', 2000],
    약국: [/약국/, '["amenity"="pharmacy"]', 3000], 병원: [/병원|응급실/, '["amenity"="hospital"]', 8000], 카페: [/카페|커피/, '["amenity"="cafe"]', 2000],
  };
  const facility = text => Object.keys(FACILITY).find(k => FACILITY[k][0].test(text)) || null;
  // 가는 방향을 기준으로 어느 쪽인지. 방향을 모르면 빈 글.
  function side(me, p, dir) {
    if (!Number.isFinite(dir)) return '';
    const t = (C.bearing(me, p) - dir + 540) % 360 - 180;
    return Math.abs(t) < 30 ? '앞쪽' : Math.abs(t) > 150 ? '뒤쪽' : t > 0 ? '오른쪽' : '왼쪽';
  }
  // 첫 문장은 한자·외국어 괄호가 길어 걷어 내고, 귀로 듣기 좋게 두 문장까지만.
  function brief(text) {
    let t = String(text || ''), old;
    do { old = t; t = t.replace(/\s*[(\[][^()\[\]]*[)\]]/g, ''); } while (t !== old);
    t = t.replace(/\s+/g, ' ').trim();
    const s = t.match(/.+?[다요]\.(?=\s|$)/g) || [];
    return ((s[0] || '') + (s[1] && (s[0] + s[1]).length < 150 ? s[1] : '')).trim().slice(0, 220);
  }
  const pages = json => Object.values(json.query?.pages || {}).map(p => ({ id: p.pageid, name: String(p.title || '').replace(/\s*\([^)]*\)$/, ''), text: brief(p.extract), lat: p.coordinates?.[0]?.lat, lon: p.coordinates?.[0]?.lon, order: p.index || 0 })).filter(p => p.text);
  function sights(json, me, told) {
    return pages(json).filter(p => Number.isFinite(p.lat) && !told.has(p.id)).map(p => ({ ...p, d: C.distance(me, p) })).sort((a, b) => a.d - b.d);
  }
  // 경로를 가는 중이면 앞으로 지날 길가(300m 안)를 먼저, 없으면 가장 가까운 곳.
  function pickSpot(json, me, route, along) {
    const list = (json.elements || []).map(e => ({ name: e.tags?.name || e.tags?.brand || '', lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon })).filter(p => Number.isFinite(p.lat)).map(p => ({ ...p, d: C.distance(me, p), on: route ? T.nearest(route, p, 300) : null }));
    const ahead = list.filter(p => p.on && p.on.along > along + 50).sort((a, b) => a.on.along - b.on.along)[0];
    if (ahead) return { ...ahead, ahead: ahead.on.along - along };
    return list.sort((a, b) => a.d - b.d)[0] || null;
  }

  // 전국주차장정보표준데이터 한 줄(tools/build-parking.py)을 읽기 쉽게. at은 도착할 때.
  function parkInfo([lat, lon, name, slots, fee, bm, bw, am, aw, day, days, hours], at = new Date()) {
    let hour = null, cost = '';
    if (!fee) cost = '무료';
    else if (bw || aw) {
      if (bm >= 60 || (am && aw)) hour = bw + (bm < 60 ? Math.ceil((60 - bm) / am) * aw : 0);
      if (hour && day) hour = Math.min(hour, day);
      if (hour > 15000) hour = null; // 잘못 적힌 요금으로 본다
      else if (!hour && bw && bm && bw <= 15000) cost = `처음 ${bm}분 ${bw.toLocaleString('ko-KR')}원`;
    }
    if (hour) cost = `1시간 약 ${hour.toLocaleString('ko-KR')}원`;
    if (fee === 2 && cost) cost += '(일부 무료)';
    const d = at.getDay(), k = d === 0 ? 2 : d === 6 ? 1 : 0, h = hours[k], now = at.getHours() * 60 + at.getMinutes(), min = t => +t.slice(0, 2) * 60 + +t.slice(2, 4);
    let shut = !(days & [1, 2, 4][k]), when = shut ? '도착하는 요일은 운영일 아님' : h === '24' ? '24시간' : '';
    if (!shut && h.length === 8) { const a = min(h), b = min(h.slice(4)); shut = b > a ? now < a || now >= b : now < a && now >= b; when = `${h.slice(0, 2)}:${h.slice(2, 4)}~${h.slice(4, 6)}:${h.slice(6)}${shut ? ' (도착할 때 운영 시간 아님)' : ''}`; }
    return { name, lat, lon, slots, free: !fee, hour, cost: cost || '유료(요금 미등록)', shut, when };
  }
  // 목적지 가까이 차를 댈 곳. 요금과 운영 시간이 등록된 곳, 이름 있는 공영 주차장을 먼저, 남의 전용 주차장은 뺀다.
  function parks(list, n = 3, goal = null) {
    const open = /공영|환승|공용|노상|유료|주차타워|주차빌딩/, closed = /전용|직원|거주자|주거지|월정|입주|교직원|관계자|아파트|화물|버스/, out = [];
    const name = p => !p.name ? `${goal ? ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(C.bearing(goal, p) / 45) % 8] + '쪽 ' : ''}주차장(이름 없음)` : /주차/.test(p.name) ? p.name : p.name + ' 주차장';
    const cost = p => p.d + (p.cost ? (p.shut ? 500 : -300) - (p.free ? 100 : 0) : -(open.test(p.name) ? 250 : 0) - (p.name ? 150 : 0));
    for (const p of list.filter(p => !closed.test(p.name)).map(p => ({ p, c: cost(p) })).sort((a, b) => a.c - b.c).map(x => x.p)) {
      if (out.length >= n) break;
      if (!out.some(o => C.distance(o, p) < 50 || p.name && o.raw === p.name)) out.push({ ...p, name: name(p), raw: p.name, walk: Math.max(1, Math.round(p.d * 1.3 / 67)) });
    }
    return out;
  }

  function HereUI({ tiles, tell, getJSON, overpass, loadAddress, meters, state }) {
    let told = new Set(), spot = null, seq = 0;
    const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); return w + (c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a : b); };
    // 늦게 온 답이 새 질문을 덮지 않게 한다.
    async function run(work, fail) {
      const id = ++seq, signal = new AbortController().signal, { me } = state();
      if (!me) return tell('아직 현재 위치를 몰라 답할 수 없습니다. ‘내 위치’를 먼저 눌러 주세요.');
      let text;
      try { text = await work(signal, state()); } catch { text = fail; }
      if (id === seq) tell(text, !!state().live);
    }
    const where = () => run(async (signal, { me }) => {
      const a = await loadAddress(me, signal);
      return [a.area, a.road].some(Boolean) ? `지금 지나는 곳은 ${[a.area, a.road.replace(/ \d+(-\d+)?$/, '')].filter(Boolean).join(', ')}입니다.` : '이곳의 주소 정보가 없습니다.';
    }, '주소 서버에 연결하지 못했습니다.');
    const story = () => run(async (signal, { me, dir }) => {
      const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'geosearch', ggscoord: `${me.lat.toFixed(4)}|${me.lon.toFixed(4)}`, ggsradius: 2000, ggslimit: 20, prop: 'extracts|coordinates', exintro: 1, explaintext: 1, exlimit: 20, colimit: 20 });
      const json = await getJSON(WIKI + '?' + q, {}, 10000, signal), p = sights(json, me, told)[0];
      if (!p) return told.size ? '이 근처에 더 소개할 곳이 없습니다.' : '이 근처에 대한 설명 자료를 찾지 못했습니다.';
      told.add(p.id);
      spot = { name: p.name, lat: p.lat, lon: p.lon };
      const s = side(me, p, dir);
      return `${s ? s + ' ' : ''}${meters(p.d)} 거리에 ${josa(p.name, '이', '가')} 있습니다. ${p.text} 위키백과 내용입니다.`;
    }, '위키백과에 연결하지 못했습니다.');
    const topic = name => run(async signal => {
      const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: name, gsrlimit: 3, prop: 'extracts|coordinates', exintro: 1, explaintext: 1, exlimit: 3 });
      const p = pages(await getJSON(WIKI + '?' + q, {}, 10000, signal)).sort((a, b) => a.order - b.order)[0];
      if (!p) return `‘${name}’에 대한 설명을 찾지 못했습니다.`;
      if (Number.isFinite(p.lat)) spot = { name: p.name, lat: p.lat, lon: p.lon };
      return `${p.name}. ${p.text} 위키백과 내용입니다.`;
    }, '위키백과에 연결하지 못했습니다.');
    const find = kind => run(async (signal, { me, dir, route, along }) => {
      const [, tag, far] = FACILITY[kind], sub = tag.match(/="(\w+)"/)?.[1];
      const ask = overpass(`[out:json][timeout:15];nwr${tag}(around:${far},${me.lat.toFixed(4)},${me.lon.toFixed(4)});out center tags 200;`, signal, 15000);
      // 검색 서버가 3초 안에 답하지 않으면 지도 타일에 있는 것(2km 안)으로 먼저 답한다. 타일에도 없으면 서버를 마저 기다린다.
      const near = sub && tiles && new Promise(r => setTimeout(r, 3000)).then(() => tiles(me, Math.min(far, 2000), sub)).then(list => list.length ? { elements: list.map(q => ({ lat: q.lat, lon: q.lon, tags: { name: q.name } })) } : ask, () => ask);
      const json = await (near ? Promise.race([ask.catch(() => near), near]) : ask);
      const p = pickSpot(json, me, route, along);
      if (!p) return `${meters(far)} 안에서 ${josa(kind, '을', '를')} 찾지 못했습니다.`;
      spot = { name: p.name || kind, lat: p.lat, lon: p.lon };
      const s = p.ahead ? '' : side(me, p, dir);
      return `${p.ahead ? `가는 길 ${meters(p.ahead)} 앞` : `${s ? s + ' ' : ''}직선으로 ${meters(p.d)} 거리`}에 ${p.name ? `${p.name.includes(kind) ? '' : kind + ' '}${josa(p.name, '이', '가')}` : josa(kind, '이', '가')} 있습니다. 가려면 ‘거기로 가자’라고 말하세요.`;
    }, `${kind} 자료를 받지 못했습니다. 잠시 후 다시 물어봐 주세요.`);
    return { where, story, topic, find, spot: () => spot };
  }
  const api = { parks, parkInfo, HereUI, facility, side, brief, sights, pickSpot };
  if (typeof module !== 'undefined') module.exports = api; else Object.assign(root, { Here: api });
})(this);
