// 경로 브리핑 화면: 자료 모으기, 3D로 미리 둘러보기, 이동 중 접근 경고, 사진, 통계
function TripUI({ $, el, map, tell, mention, itsKey, speech, quiet, getJSON, overpass, meters, mins, cover, onTour, onDraw, prefs }) {
  const T = TripCore, CHUNK = 10000, FIRST = 30000;
  const LIVE = 'https://raw.githubusercontent.com/sufferingpearls/nearby/live/';
  const FOCUS = { '차로 변경': /차로 변경|진출입|합류/, '유턴·P턴': /유턴|P턴/, 사고다발지: /사고다발지/, '학교 주변': /학교|어린이/, 방지턱: /방지턱|노면|비포장/, 공사: /공사/, '단속 카메라': /단속/ };
  const levels = new Set([3, 2]); // 목록에 보일 등급
  let cur = null, tour = null, photos = new Map(), photoQueue = Promise.resolve();

  const safe = (name, job) => { const c = cur; c.state[name] = '확인 중'; draw(); return job.then(s => { c.state[name] = s; }, e => { if (e?.name !== 'AbortError') c.state[name] = e?.note || '불러오지 못함'; }).then(() => { if (cur === c) draw(); }); };
  const add = (c, items) => { if (cur === c) {
    // 내가 골라 둔 종류는 참고라도 주의로 올려 말로 알린다.
    const mine = prefs().focus;
    c.items = T.merge([...c.raw = [...c.raw, ...items]].map(i => mine.some(f => FOCUS[f]?.test(i.kind + i.title)) ? { ...i, mine: true, level: Math.max(2, i.level) } : i));
  } };

  function load(nav, along = 0) {
    clear();
    const { route, mode } = nav, signal = nav.ctrl.signal, c = cur = { nav, route, mode, raw: [], items: [], state: {}, said: new Set(), open: new Set(), upto: 0, limits: [], rests: [], cams: [], weather: null, lastSaid: 0 };
    add(c, T.moves(route, mode));
    add(c, T.troubles(prefs().trouble, route));
    $('brief').hidden = false;
    c.marks = T.marks(route);
    if (mode === 'car') overpass(T.markQuery(route), signal).then(j => { c.marks = T.marks(route, j); }).catch(() => {}); // 사거리·나들목 이름은 덤이다. 없어도 브리핑은 된다
    c.ready = Promise.all([
      safe('길 위 시설', hazards(c, along).then(async s => {
        // 브리핑을 위해 앞 30km까지는 이어서 받는다. 중간에 막히면 받은 데까지만 쓴다.
        while (cur === c && c.upto < Math.min(c.route.total, along + FIRST)) { try { s = await hazards(c, c.upto); } catch { break; } }
        return s;
      })),
      safe('사고다발지 이력', history(c, signal)),
      safe('실시간 공사·사고', live(c, signal)),
      safe('도로 CCTV', cctv(c, signal)),
      safe('구간별 날씨', weather(c, signal)),
      ...(mode === 'car' ? [safe('휴게소', rests(c, signal))] : []),
    ]);
    c.photos = c.ready.then(() => gather(c));
    draw();
    return c.ready;
  }
  // 긴 경로는 10km씩 나눠 받는다. 이동하면 다음 구간을 이어 받는다.
  async function hazards(c, from) {
    const to = Math.min(c.route.total, from + CHUNK);
    c.upto = to;
    c.nextTry = Infinity;
    let j;
    try { j = await overpass(T.hazardQuery(c.route, c.mode, from, to), c.nav.ctrl.signal); } catch (e) { c.upto = from; c.nextTry = Date.now() + 60000; throw e; } // 이동 중이면 1분 뒤 같은 구간을 다시 받는다
    c.nextTry = 0;
    if (c.mode === 'car') c.limits.push(...T.limits(j, c.route, from, to));
    const known = Math.round(c.limits.reduce((n, x) => n + x.to - x.from + 20, 0) / to * 100);
    add(c, T.fromOsm(j, c.route, c.mode).filter(i => !c.raw.some(r => r.id === i.id)));
    return `${c.raw.filter(i => i.source === 'OpenStreetMap').length}건${to < c.route.total ? ` (앞 ${T.len(to)}까지)` : ''}${c.mode === 'car' ? `, 제한속도는 ${Math.min(100, known)}% 확인` : ''}`;
  }
  const missing = note => Object.assign(new Error(note), { note });
  async function history(c, signal) {
    const meta = await fetch('data/meta.json', { signal });
    if (meta.status === 404) throw missing('자료 연결 전');
    const info = await meta.json(), rows = [];
    for (const cell of T.cells(c.route).filter(x => info.cells.includes(x))) rows.push(...await getJSON(`data/${cell}.json`, {}, 15000, signal));
    const found = T.accidents(rows, c.route, info.years[info.years.length - 1]);
    c.years = info.years;
    add(c, found);
    return `${found.length}곳 (${info.years[0]}~${info.years[info.years.length - 1]}년 자료)`;
  }
  // 인증키를 이 휴대폰에 넣어 두었으면 교통정보센터에 직접 묻는다(경로를 감싸는 네모 범위만 보낸다). 키는 다른 곳으로 보내지 않는다.
  async function its(path, route, more, signal) {
    const lat = route.pts.map(p => p.lat), lon = route.pts.map(p => p.lon), low = a => a.reduce((x, y) => Math.min(x, y)), high = a => a.reduce((x, y) => Math.max(x, y));
    const box = { minX: low(lon) - .01, maxX: high(lon) + .01, minY: low(lat) - .01, maxY: high(lat) + .01 }; for (const k in box) box[k] = box[k].toFixed(2);
    return getJSON(`https://openapi.its.go.kr:9443/${path}?` + new URLSearchParams({ apiKey: itsKey(), ...more, ...box, getType: 'json' }), { referrerPolicy: 'no-referrer' }, 20000, signal);
  }
  const askIts = async (route, signal) => T.convert(await its('eventInfo', route, { type: 'all', eventType: 'all' }, signal));
  async function live(c, signal) {
    c.liveAt = Date.now();
    if (itsKey()) {
      const found = T.events(await askIts(c.route, signal), c.route);
      c.age = 0; c.raw = c.raw.filter(i => !i.live); add(c, found);
      return `${found.length}건 (방금 받은 자료)`;
    }
    const r = await fetch(LIVE + 'events.json', { signal, cache: 'no-cache' });
    if (r.status === 404) throw missing('자료 연결 전');
    const j = await r.json(), age = Math.round((Date.now() - Date.parse(j.updated)) / 60000);
    if (!(age < 90)) throw missing('갱신이 멈춰 쓰지 않음');
    const found = T.events(j.events, c.route);
    c.age = Math.max(0, age);
    c.raw = c.raw.filter(i => !i.live); // 다시 받으면 끝난 일은 지운다
    add(c, found);
    return `${found.length}건 (${Math.max(0, age)}분 전 자료)`;
  }
  async function rests(c, signal) {
    c.rests = T.rests((await getJSON('data/rest.json', {}, 15000, signal)).rows, c.route);
    onDraw();
    return `${c.rests.length}곳`;
  }
  const restAhead = along => (cur?.rests || []).filter(r => r.along > along + 300);
  // 휴게소를 고르고 싶을 만큼만 짧게 말한다.
  function restText(along) {
    const list = restAhead(along), full = list.find(r => r.full), first = list[0], say = r => `${meters(r.along - along)} 앞에 ${r.name}`;
    if (!first) return '';
    return first === full || !full ? `${say(first)}입니다.${list[1] ? ` 그다음은 ${say(list[1])}입니다.` : ''}` : `${say(first)}, ${say(full)}입니다.`;
  }
  async function cctv(c, signal) {
    if (itsKey()) {
      const all = await Promise.allSettled(['ex', 'its'].map(type => its('cctvInfo', c.route, { type, cctvType: 4 }, signal).then(T.convertCctv))), got = all.filter(a => a.status === 'fulfilled');
      if (!got.length) throw all[0].reason;
      c.cams = T.cameras(got.flatMap(a => a.value), c.route);
      return `${c.cams.length}곳`;
    }
    const r = await fetch(LIVE + 'cctv.json', { signal, cache: 'no-cache' });
    if (r.status === 404) throw missing('자료 연결 전');
    c.cams = T.cameras((await r.json()).cameras, c.route);
    return `${c.cams.length}곳`;
  }
  async function weather(c, signal) {
    const along = c.nav.live ? c.nav.along : 0, points = T.forecastPoints(c.route, along);
    const q = new URLSearchParams({ latitude: points.map(p => p.lat.toFixed(2)).join(), longitude: points.map(p => p.lon.toFixed(2)).join(), hourly: 'temperature_2m,precipitation,snowfall,weather_code,wind_gusts_10m,visibility,is_day', forecast_days: 2, timeformat: 'unixtime', timezone: 'GMT' });
    const spots = T.atPassing(points, [].concat(await getJSON('https://api.open-meteo.com/v1/forecast?' + q, {}, 15000, signal)), Date.now() / 1000);
    if (!spots.length) throw missing('불러오지 못함');
    c.spots = spots;
    c.weather = { ...spots[0].w, warn: T.weather(spots[0].w) };
    c.raw = c.raw.filter(i => !i.weather);
    add(c, T.weatherItems(spots, c.route));
    const t = spots.map(s => Math.round(s.w.temperature_2m));
    return `${Math.min(...t)}~${Math.max(...t)}도, ${spots.length}개 구간 예보`;
  }

  // ── 사진: 위키미디어 공용의 위치 기록 사진. 행사·인물 사진은 거른다 ──
  const wait = ms => new Promise(r => setTimeout(r, Math.max(0, ms))), box = Photos.store();
  let photoFree = 0, photoRest = 6000; // photoFree 뒤에 다음 사진을 찾는다. 사진 서버에 몰아서 묻지 않고, 거절당하면 점점 길게 쉰다.
  async function ask(host, q) {
    await wait(photoFree - Date.now());
    photoFree = Date.now() + 1000;
    try {
      const j = await getJSON(`https://${host}/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'geosearch', ...q }), { again: true }, 12000, new AbortController().signal);
      if (j.error) throw new Error('붐빔 429 ' + j.error.code); // 붐비면 200으로 오류를 보내기도 한다. '사진 없음'으로 저장하면 안 된다.
      photoRest = 6000;
      return j;
    } catch (e) { photoFree = Date.now() + photoRest; photoRest = Math.min(60000, photoRest * 2); throw e; } // 거절이 브라우저에는 연결 실패로 보이기도 해서 이유를 가리지 않고 쉰다
  }
  const spotKey = i => i.lat.toFixed(4) + ',' + i.lon.toFixed(4);
  // 지점 하나의 사진 목록(최대 3장). 저장해 둔 것이 있으면 인터넷에 묻지 않는다.
  function photo(i) {
    const k = spotKey(i);
    if (!photos.has(k)) {
      photos.set(k, (async () => {
        const saved = await box.get(k);
        if (Photos.fresh(saved, Date.now())) return saved.list;
        const job = photoQueue = photoQueue.catch(() => {}).then(async () => {
          const text = h => new DOMParser().parseFromString(h || '', 'text/html').body.textContent.trim(), at = `${i.lat.toFixed(5)}|${i.lon.toFixed(5)}`;
          const near = await ask('commons.wikimedia.org', { ggsnamespace: 6, ggscoord: at, ggsradius: 300, ggslimit: 40, prop: 'imageinfo|coordinates', colimit: 40, iiprop: 'url|extmetadata|mime', iiurlwidth: 640, iiextmetadatafilter: 'DateTimeOriginal|Artist|LicenseShortName|Categories' }).catch(() => null);
          const known = await ask('ko.wikipedia.org', { ggscoord: at, ggsradius: 700, ggslimit: 10, prop: 'pageimages|coordinates', colimit: 10, piprop: 'thumbnail|name', pithumbsize: 640, pilimit: 10 }).catch(() => null);
          const list = Photos.choose([...Photos.fromCommons(near, i, text, Core.distance), ...Photos.fromWiki(known, i, Core.distance)]);
          if (!list.length && (!near || !known)) throw new Error('사진을 못 받음');
          return Object.assign(list, { whole: !!near && !!known });
        });
        const list = await job.catch(e => { if (saved?.list.length) return saved.list; throw e; }); // 못 받으면 오래된 것이라도 쓴다
        if (list.whole) box.put(k, [...list]);
        return list;
      })());
      photos.get(k).then(l => shots.set(k, l.find(p => p.from !== '위키백과') || null), () => photos.delete(k)); // 실패는 다음에 다시 찾는다
    }
    return photos.get(k);
  }
  const shots = new Map(), shotOf = i => shots.get(spotKey(i));
  // 출발 전에 주요 지점의 사진을 모두 찾아 내려받아 둔다. 이동 중에는 바로 꺼내 보인다.
  async function gather(c) {
    const list = T.key(c.items, 14);
    c.shot = { all: list.length, done: 0, found: 0 };
    const look = async (i, last) => {
      const p = await photo(i).catch(() => undefined);
      if (p === undefined && !last) return false;
      if (p) { c.shot.found += p.length; for (const x of p) await box.file(x.url); }
      if (p === undefined) c.shot.failed = true;
      c.shot.done++;
      if (cur === c) prepare(c);
      return true;
    };
    const again = [];
    for (const i of list) { if (cur !== c) return; if (!await look(i)) again.push(i); }
    for (const i of again) { if (cur !== c) return; await look(i, true); }
  }
  function prepare(c) {
    const s = Object.values(c.state), done = s.filter(x => x !== '확인 중').length, ph = c.shot, ready = s.length && done === s.length && ph && ph.done === ph.all, gaps = missed(c);
    $('prep').hidden = c.nav.live;
    $('prepBar').style.width = `${Math.round((done + (ph ? ph.done / Math.max(1, ph.all) * 3 : 0)) / (s.length + 3) * 100)}%`;
    $('prepText').textContent = ready ? `준비 끝. 지점 ${c.items.length}곳, 사진 ${ph.found}장${gaps.length ? `. 못 받은 자료: ${gaps.join(', ')}` : ''}` : `준비하는 중… 자료 ${done}/${s.length}${ph ? `, 사진 ${ph.done}/${ph.all}` : ''}`;
  }
  // 이동 중: 다가오는 지점의 사진을 미리 띄운다.
  let seen = null;
  function sight(c, along) {
    const far = c.mode === 'car' ? 900 : 150, list = T.ahead(c.items, along, far).filter(i => (i.level > 1 || i.move) && i.along > along - 5);
    for (const i of T.ahead(c.items, along, 3000).filter(i => i.level > 1).slice(0, 4)) photo(i).catch(() => {});
    const i = list.find(shotOf), p = i && shotOf(i);
    $('sight').hidden = !p;
    if (!p || seen === i.id + p.url) { if (p) $('sightText').firstChild.textContent = `${meters(Math.max(0, i.along - along))} 앞 ${i.title}`; return p && i.id; }
    seen = i.id + p.url;
    const mark = seen; $('sightImg').onerror = () => { if (seen === mark) { shots.set(spotKey(i), null); $('sight').hidden = true; } }; box.file(p.url).then(u => { if (seen === mark) $('sightImg').src = u; }); $('sightImg').alt = i.title + ' 근처 사진';
    $('sightText').replaceChildren(el('b', { textContent: `${meters(Math.max(0, i.along - along))} 앞 ${i.title}` }), el('small', { textContent: `${T.len(p.d)} 떨어진 곳, ${p.year ? p.year + '년' : '촬영 연도 미상'}. ${[p.by, p.licence].filter(Boolean).join(', ')}` }));
    return i.id;
  }
  const roadview = i => el('a', { href: `https://map.kakao.com/link/roadview/${i.lat},${i.lon}`, target: '_blank', rel: 'noopener', textContent: '로드뷰로 실제 모습 보기' });
  async function showPhoto(i, into) {
    into.replaceChildren(el('small', { textContent: '사진을 찾는 중…' }), roadview(i));
    const list = await photo(i).catch(() => undefined), none = text => el('small', { textContent: text });
    if (!list?.length) return into.replaceChildren(none(list ? '이 근처에 공개된 사진이 없습니다.' : '사진을 불러오지 못했습니다.'), roadview(i));
    const shown = list.map(p => {
      const img = el('img', { alt: p.name ? p.name + ' 사진' : i.title + ' 근처 사진' });
      const fig = el('figure', {}, img, el('figcaption', {}, `${p.name ? p.name + ', ' : ''}${T.len(p.d)} 떨어진 곳${p.year ? `, ${p.year}년` : ''}. `, el('a', { href: p.page, target: '_blank', rel: 'noopener', textContent: [p.by, p.licence].filter(Boolean).join(', ') || p.from + ' 사진 출처' })));
      img.onerror = () => { fig.remove(); if (!row.children.length) row.replaceWith(none('사진을 불러오지 못했습니다.')); };
      box.file(p.url).then(u => { img.src = u; });
      return fig;
    });
    const row = el('div', { className: 'gallery' }, ...shown);
    if (shown.length > 1) { row.tabIndex = 0; row.setAttribute('role', 'group'); row.setAttribute('aria-label', `사진 ${shown.length}장, 옆으로 넘기기`); }
    into.replaceChildren(row, roadview(i));
  }

  // ── 그리기 ──
  const LV = ['', '참고', '주의', '경고'];
  const badge = i => el('span', { className: 'lv lv' + i.level, textContent: LV[i.level] });
  const bars = (rows, unit) => { const max = Math.max(...rows.map(r => r[1])); return el('dl', { className: 'bars' }, ...rows.flatMap(([k, n]) => [el('dt', { textContent: k }), el('dd', { title: `${k}: ${n}${unit}` }, Object.assign(el('i'), { style: `width:${n / max * 70}%` }), el('b', { textContent: n + unit }))])); };
  const missed = c => Object.entries(c.state).filter(([, s]) => /전$|못함|않음/.test(s)).map(([k]) => k);
  function summary() {
    const { route, items, mode, weather: w } = cur, n = l => items.filter(i => i.level === l).length;
    const kinds = l => { const all = T.counts(items.filter(i => i.level === l).map(i => ({ ...i, count: 1 }))); return all.slice(0, 3).map(([k, c]) => `${k} ${c}곳`).join(', ') + (all.length > 3 ? ' 등' : ''); };
    const part = (name, l) => n(l) ? `${name} ${n(l)}곳 있습니다. ${kinds(l)}입니다` : ''; // 없는 것은 말하지 않는다
    const gaps = missed(cur);
    return [`${mode === 'car' ? '차로' : '걸어서'} ${meters(route.total)}, 약 ${mins(route.duration)}입니다${mode === 'car' ? '. 교통 체증은 반영되지 않았습니다' : ''}`,
      w?.warn.length ? w.warn.join('. ') : '',
      [part('위험한 곳이', 3), part('주의할 곳이', 2)].filter(Boolean).join('. ') || '확인된 자료에는 주의할 곳이 없습니다',
      gaps.length ? `${gaps.join(', ')} 자료는 확인하지 못했습니다` : ''].filter(Boolean).join('. ') + '.';
  }
  function draw() {
    if (!cur) return;
    const c = cur, { items } = c;
    $('briefLevels').replaceChildren(...[3, 2, 1].map(l => el('button', { type: 'button', ariaPressed: String(levels.has(l)), onclick: () => { levels.has(l) ? levels.delete(l) : levels.add(l); draw(); } }, el('span', { className: 'lv lv' + l, ariaHidden: 'true' }), el('b', { textContent: items.filter(i => i.level === l).length }), el('small', { textContent: LV[l] }))));
    const gaps = missed(c);
    $('briefSum').textContent = c.weather?.warn.length ? c.weather.warn.join('. ') + '.' : '';
    $('briefSum').hidden = !c.weather?.warn.length;
    $('briefGaps').textContent = Object.values(c.state).includes('확인 중') ? '확인 중' : gaps.length ? `${gaps.length}가지를 확인하지 못함` : '모두 확인함';
    $('briefState').replaceChildren(...Object.entries(c.state).map(([k, s]) => el('li', {}, el('span', { textContent: k }), el('b', { textContent: s }))));
    prepare(c);
    const h = T.history(items), stats = [];
    if (items.length) stats.push(el('h3', { textContent: '이 경로의 주의 지점' }), bars(T.counts(items), '곳'));
    if (h.years.length) stats.push(el('h3', { textContent: '주변 사고다발지의 연도별 사고' }), bars(h.years.map(([y, n]) => [y + '년', n]), '건'), el('h3', { textContent: '사고 유형별' }), bars(h.types, '건'), el('small', { textContent: '보행노인·보행어린이·스쿨존·자전거 사고다발지로 집계된 사고만 센 값이며(차량끼리의 사고는 제외), 한 사고가 여러 유형에 들어갈 수 있습니다. 출처: 한국도로교통공단.' }));
    $('briefStats').replaceChildren(...stats);
    $('camBox').hidden = !c.cams.length;
    $('camCount').textContent = `${c.cams.length}곳`;
    $('cams').replaceChildren(...c.cams.slice(0, 60).map(v => el('li', {}, el('button', { type: 'button', onclick: () => watch(v) }, el('span', {}, el('b', { textContent: v.name }), el('small', { textContent: '출발 후 ' + T.len(v.along) }))))));
    const shown = items.filter(i => levels.has(i.level));
    $('briefList').replaceChildren(...shown.map(i => {
      const box = el('div', { className: 'shot' });
      const d = el('details', { open: c.open.has(i.id), ontoggle: e => c.open[e.target.open ? 'add' : 'delete'](i.id) },
        el('summary', {}, badge(i), el('b', { textContent: i.title + (i.count > 1 ? ` ${i.count}곳` : '') }), el('small', { textContent: T.len(i.along) })),
        el('p', { textContent: i.text }), el('div', { className: 'row' }, el('button', { type: 'button', textContent: '지도에서 보기', onclick: () => { stopTour(); look(i); } }), el('button', { type: 'button', textContent: '사진', onclick: () => showPhoto(i, box) }), el('small', { textContent: i.source })), box);
      return el('li', {}, d);
    }));
    if (!shown.length) $('briefList').append(el('li', { className: 'empty', textContent: items.length ? '위에서 등급을 눌러 목록을 펼치세요.' : '확인된 자료에는 위험 지점이 없습니다.' }));
    onDraw();
  }
  function look(i) {
    cur.nav.follow = false;
    const at = Math.max(0, i.along - 15);
    map?.flyTo({ center: [i.lon, i.lat], zoom: cur.mode === 'car' ? 16.6 : 17.6, pitch: 45, offset: [0, -map.getContainer().clientHeight * .25], bearing: Core.bearing(Core.pointAt(cur.route, at), Core.pointAt(cur.route, at + 40)), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1800 });
  }
  const c_step = i => cur.route.steps.find(s => Math.abs(s.at - i.along) < 3);
  function card(i, step = '') {
    const box = el('div', { className: 'shot' });
    $('card').hidden = false;
    const turn = i.move && c_step(i);
    $('cardBody').replaceChildren(el('div', { className: 'head' }, turn ? el('span', { className: 'tile' }, turn.tricky || turn.type === 'merge' ? RouteMap.junction(turn, Core.branches(turn.fork)) : RouteMap.arrow(turn)) : i.landmark ? el('span', { className: 'tile' }, RouteMap.mark(i.kind)) : badge(i), el('div', {}, el('b', { textContent: i.title }), el('small', { textContent: `${step}${i.along < 100 ? '출발 지점' : '출발 후 ' + T.len(i.along)}` }))), el('p', { textContent: i.text }), box);
    showPhoto(i, box);
  }

  // 도로 CCTV. 움직이는 동안에는 영상을 띄우지 않는다.
  const moving = () => cur?.nav.live && (cur.speed || 0) > 1.5;
  function watch(v) {
    if (moving()) return tell(`${v.name} CCTV가 있습니다. 차를 세우면 보여 드릴게요.`);
    stopTour();
    const video = el('video', { src: v.url, controls: true, muted: true, autoplay: true, playsInline: true }), note = el('small', { textContent: '국가교통정보센터 실시간 영상' });
    video.onerror = () => { note.textContent = '이 브라우저에서 영상을 열지 못했습니다.'; video.remove(); };
    $('card').hidden = false;
    $('cardBody').replaceChildren(el('b', { textContent: v.name }), el('small', { textContent: '출발 후 ' + T.len(v.along) }), el('div', { className: 'shot' }, video, note, el('a', { href: v.url, target: '_blank', rel: 'noopener', textContent: '새 창에서 열기' })));
  }
  // ── 운전 중 질문: 모아 둔 자료에서만 찾아 답하고, 없으면 모른다고 한다 ──
  function answer(about, along) {
    const c = cur, { route } = c, off = k => /전$|못함|않음|확인 중/.test(c.state[k] || ''), gap = i => `${meters(Math.max(0, i.along - along))} 앞`;
    const next = route.steps.filter((s, i) => i > 0 && s.at > along + 5), live = T.ahead(c.items.filter(i => i.live), along, 50000), cam = c.cams.find(v => v.along > along);
    const camText = cam ? ` ${gap(cam)}에 ${cam.name} CCTV가 있습니다. 차를 세우면 보여 드릴게요.` : '';
    const list = live.slice(0, 3).map(i => `${gap(i)}, ${i.title.replace('실시간 ', '')}. ${i.text.replace(/[. ]+$/, '')}.`).join(' ');
    if (about === 'cctv') return cam ? (moving() ? camText.trim() : (watch(cam), `${gap(cam)} ${cam.name} 영상입니다.`)) : off('도로 CCTV') ? 'CCTV 자료를 받지 못했습니다.' : '앞쪽 경로에 등록된 CCTV가 없습니다.';
    if (about === 'rest') return restText(along) || (off('휴게소') ? '휴게소 자료를 받지 못했습니다.' : '남은 길에 등록된 휴게소나 졸음쉼터가 없습니다.');
    if (about === 'cause' || about === 'traffic') {
      if (off('실시간 공사·사고')) return `실시간 교통 자료가 없어서 ${about === 'cause' ? '막히는 이유를' : '지금 상황을'} 확인하지 못했습니다.${camText}`;
      if (live.length) return `${about === 'cause' ? '확인된 원인 후보가 있습니다. ' : ''}${list} ${c.age}분 전 자료입니다.`;
      return `앞쪽 50킬로미터 안에 등록된 사고나 공사가 없습니다. ${about === 'cause' ? '이 자료만으로는 막히는 이유를 알 수 없습니다.' : ''}${camText}`.trim();
    }
    if (about === 'history') { const a = T.ahead(c.items.filter(i => i.kind === '사고다발지'), along)[0]; return a ? `${gap(a)}, ${a.title.replace(': ', ', ')}. ${a.say || a.text}` : off('사고다발지 이력') ? '사고 이력 자료를 받지 못했습니다.' : '앞쪽에 집계된 사고다발지가 없습니다.'; }
    if (about === 'lane') { const m = c.items.find(i => i.move && i.along > along && /차로/.test(i.text)); return m ? `${gap(m)}, ${m.title.replace(': ', ', ')}. ${m.say}` : '앞쪽에 차로를 옮겨야 하는 곳이 확인되지 않았습니다. 몇 차로인지까지는 자료에 없습니다.'; }
    if (about === 'eta') { const m = (route.total - along) / route.total * route.duration; return `${meters(route.total - along)} 남았고, 약 ${mins(m)} 걸립니다. ${new Date(Date.now() + m * 1000).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}쯤 도착합니다. 교통 체증은 반영되지 않았습니다.`; }
    if (about === 'weather') {
      if (!c.spots) return '날씨 자료를 받지 못했습니다.';
      const here = c.spots.filter(s => s.along <= along + 1000).pop() || c.spots[0], bad = T.ahead(c.items.filter(i => i.weather && i.along > along + 1000), along)[0], now = T.weather(here.w);
      return `지금 구간은 ${Math.round(here.w.temperature_2m)}도 예보입니다. ${now.length ? now.join('. ') + '. ' : ''}${bad ? `${gap(bad)}부터는 ${bad.say}` : '앞쪽 경로에 더 조심할 날씨 예보는 없습니다.'}`;
    }
    return next.length > 1 || next[0]?.say ? next.slice(0, 2).map((s, i) => `${i ? '그다음 ' : ''}${meters(s.at - along)} 앞에서 ${s.type === 'arrive' ? '도착합니다.' : s.say}`).join(' ') : '곧 도착합니다.';
  }

  // ── 3D 브리핑: 주요 지점을 차례로 날아가며 설명한다 ──
  // 브리핑 중 경로 위를 달리는 차와 지점 표시
  let ghost = null, ring = null;
  const marker = className => new maplibregl.Marker({ element: el('div', { className }), rotationAlignment: 'map', pitchAlignment: 'map' });
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function place(c, at, zoom, turn, drive = true) {
    const walk = c.mode !== 'car', p = Core.pointAt(c.route, at), q = Core.pointAt(c.route, Math.min(c.route.total, at + (walk ? 12 : 45)));
    if (drive && ghost) ghost.setLngLat([p.lon, p.lat]).setRotation(turn).addTo(map);
    return { center: [q.lon, q.lat], zoom: zoom + (walk ? 1 : 0), pitch: 60, bearing: turn };
  }
  const heading = (route, at) => { const a = Math.min(at, route.total - 2); return Core.bearing(Core.pointAt(route, a), Core.pointAt(route, a + 60)); };
  // ms 동안 프레임마다 step(0~1)을 부른다. 다른 지점으로 넘어가거나 끝내면 바로 멈춘다.
  const animate = (me, turn, ms, step) => new Promise(done => {
    let start = 0;
    const frame = now => {
      if (tour !== me || me.turn !== turn) return done(false);
      start ||= now;
      const t = Math.min(1, (now - start) / ms);
      step(t);
      if (t < 1) requestAnimationFrame(frame); else done(true);
    };
    requestAnimationFrame(frame);
  });
  // 앞 지점에서 가까우면 길을 따라 달려가고, 멀면 하늘로 올라 날아간 뒤 천천히 다가간다.
  async function flyTo(c, me, i) {
    if (!map) return;
    const turn = ++me.turn, stop = Math.min(i.along, c.route.total - 2), lead = c.mode === 'car' ? 260 : 70, from = T.approach(stop, lead, 0), ease = { b: map.getBearing() };
    const toward = (at, k) => ease.b += ((heading(c.route, at) - ease.b + 540) % 360 - 180) * k;
    map.stop();
    ring ||= marker('ring'); ring.getElement().dataset.level = i.level; ring.setLngLat([i.lon, i.lat]).addTo(map);
    if (still.matches) { ease.b = heading(c.route, stop); return map.jumpTo(place(c, Math.max(0, stop - 60), 16.9, ease.b)); }
    const gap = me.pos == null ? Infinity : from - me.pos;
    if (gap >= 0 && gap < 1800) {
      const a = me.pos;
      if (!await animate(me, turn, 900 + gap * 1.6, t => { const k = t * t * (3 - 2 * t), at = a + gap * k; map.jumpTo(place(c, at, 16.9 - Math.sin(Math.PI * t) * Math.min(1.1, gap / 900), toward(at, .07))); me.pos = at; })) return;
    } else {
      ghost?.remove();
      ease.b = heading(c.route, from);
      map.flyTo({ ...place(c, from, 16.9, ease.b, false), duration: 2600, curve: 1.3 });
      if (!await animate(me, turn, 2650, () => {})) return;
    }
    await animate(me, turn, 6500, t => { const at = T.approach(stop, lead, t); map.jumpTo(place(c, at, 16.9 + .45 * t, toward(at, .06))); me.pos = at; });
  }
  const overview = c => { ghost?.remove(); ring?.remove(); whole(c.route, 1400, 20); };
  // 브리핑: 실시간 사고·공사, 헷갈리는 출구·입구·갈림길, 위험한 곳, 큰 이정표를 지나는 순서대로 한 문장씩
  const points = () => T.briefing(cur.items, cur.marks, cur.route, prefs().chatty);
  const opening = () => {
    const c = cur, list = points(), n = f => list.filter(f).length, name = c.nav.to.name, live = n(i => i.live), fork = n(i => i.move), risk = n(i => !i.move && !i.live && !i.landmark);
    if (prefs().chatty) return `${name}까지 경로 브리핑입니다. ${summary()}`;
    const parts = [live && `실시간 사고와 공사 ${live}곳`, fork && `헷갈리는 길 ${fork}곳`, risk && `조심할 곳 ${risk}곳`].filter(Boolean);
    // 없는 것과 확인하지 못한 것은 다르다
    const unknown = c.mode === 'car' && /못함|않음|전$|확인 중/.test(c.state['실시간 공사·사고'] || '') ? '실시간 공사와 사고는 확인하지 못했습니다.' : '';
    return [`${name}까지 약 ${mins(c.route.duration)}입니다.`, parts.length ? `${parts.join(', ')}을 먼저 봅니다.` : '', unknown].filter(Boolean).join(' ');
  };
  const told = i => {
    const at = T.place(i, cur.marks, meters), full = prefs().chatty;
    if (i.landmark) return `${at}, ${i.name}${T.batchim(i.name) ? '을' : '를'} ${i.kind === '다리' ? '건넙니다' : '지납니다'}.`;
    if (i.move) return `${at}, ${full ? i.text : i.short}`;
    if (i.live) { const note = i.text.replace(i.road, '').replace(/^[:\s]+/, ''); return `${at}, ${i.road ? i.road + '에 ' : ''}${i.what}${T.batchim(i.what) ? '이' : '가'} 있습니다. ${full ? note : note.length <= 40 ? note : ''}`.trim(); }
    if (i.kind === '사고다발지') { const spot = i.title.replace(/^사고다발지:\s*/, ''); return `${at}, ${/[가-힣]{2}/.test(spot.replace('부근', '')) ? `${spot.replace(/\s*부근$/, '')} 부근은 ` : '이곳은 '}사고가 잦은 곳입니다. ${full ? i.text : ''}`.trim(); }
    return `${at}, ${i.title.replace(': ', ', ')}. ${full ? i.text : ''}`.trim();
  };
  async function brief() {
    if (!cur) return;
    stopTour();
    document.body.classList.remove('whole');
    const c = cur, me = tour = { at: 0, go: null, turn: 0, pos: null };
    c.nav.follow = false;
    $('tourStop').textContent = c.nav.live ? '브리핑 끝' : '안내 시작';
    if (map) ghost ||= marker('ghost');
    const head = (title, text) => { $('card').hidden = false; $('tour').hidden = false; $('cardBody').replaceChildren(el('div', { className: 'head' }, el('div', {}, el('b', { textContent: title }), el('small', { textContent: text[0] }))), el('p', { textContent: text[1] })); };
    onTour(0);
    head(`${c.nav.to.name}까지`, [`${meters(c.route.total)}, 약 ${mins(c.route.duration)}`, '경로를 살펴보는 중입니다.']);
    overview(c);
    // 사진은 기다리지 않는다. 주의할 곳 자료만 잠깐 기다리고, 늦게 온 것은 개요를 말하는 동안 합친다.
    await Promise.race([c.ready, new Promise(r => setTimeout(r, 7000)), new Promise(r => { me.go = r; })]);
    if (tour !== me || cur !== c) return;
    const top = points();
    head(`${c.nav.to.name}까지`, [`${meters(c.route.total)}, 약 ${mins(c.route.duration)}`, top.length ? `볼 곳 ${top.length}곳을 지나는 순서대로 보여 드립니다.` : '미리 볼 만한 곳을 찾지 못했습니다.']);
    await say(me, opening());
    if (tour !== me || cur !== c) return;
    const stops = points();
    while (tour === me && me.at < stops.length) {
      me.moved = false;
      const i = stops[me.at], n = me.at;
      card(i, `${n + 1}/${stops.length} · `);
      $('tour').hidden = false;
      onTour(i.along);
      const flown = flyTo(c, me, i);
      await say(me, told(i));
      // 말이 먼저 끝나면 화면이 지점에 닿을 때까지 기다린다.
      if (!me.moved && tour === me) await Promise.race([flown, new Promise(r => { me.go = r; })]);
      if (!me.moved) me.at++;
    }
    if (tour !== me) return;
    stopTour();
    fit(c.route);
    mention('브리핑을 마쳤습니다. 준비되면 안내 시작을 누르세요.');
    if (c.nav.live) c.nav.follow = true;
  }
  // 말이 끝나거나 이전·다음을 누르면 풀린다.
  const say = (me, text) => Promise.race([speech(text), new Promise(r => { me.go = r; })]);
  // 경로 전체를 판에 가리지 않는 자리에 맞춘다. 화면이 작으면 여백을 줄여서라도 반드시 맞춘다.
  function whole(route, ms = 1000, pitch = 0) {
    if (!map) return;
    map.stop();
    map.resize();
    cover();
    const b = new maplibregl.LngLatBounds(), box = map.getContainer(), p = map.getPadding(), h = box.clientHeight - p.bottom, w = box.clientWidth - p.left;
    route.pts.forEach(q => b.extend([q.lon, q.lat]));
    map.fitBounds(b, { padding: { top: Math.min(84, h * .28), bottom: Math.min(70, h * .24), left: Math.min(70, w * .17), right: Math.min(70, w * .17) }, pitch, bearing: 0, duration: still.matches ? 0 : ms });
  }
  const fit = route => setTimeout(() => { if (cur?.route === route && !cur.nav.live && !tour) whole(route); }, 200);
  // 작은 지도를 누르면 전체 경로를 보여 준다. 안내 중에는 잠시 뒤 내 위치로 돌아간다.
  let back = 0;
  function showWhole() {
    if (!cur) return;
    clearTimeout(back);
    if (tour) tour.turn++;
    ghost?.remove();
    cur.nav.follow = false;
    whole(cur.route, 900);
    if (cur.nav.live && !tour) { const c = cur; back = setTimeout(() => { if (cur === c && !tour && c.nav.live && !c.nav.follow) $('follow').click(); }, 12000); }
  }
  function stopTour() { const on = tour; tour = null; on?.go?.(); ghost?.remove(); ring?.remove(); if (on) { map?.stop(); onTour(null); } if (on) quiet(); $('tour').hidden = true; $('card').hidden = true; }
  const jump = d => { if (tour) { tour.at = Math.max(0, tour.at + d); tour.moved = true; tour.go?.(); } };

  // ── 이동 중: 다가오는 위험을 속도에 맞춰 미리 알린다 ──
  const ahead = speed => cur.mode !== 'car' ? 60 : speed > 17 || prefs().beginner ? 500 : 300; // 미리 만들어 둔 말을 쓸 수 있게 거리를 몇 가지로만 말한다
  const warning = (i, d, lead) => `${d > lead * .6 ? `${lead}미터 앞` : '곧'}, ${i.title.replace(': ', ', ')}. ${prefs().chatty ? i.say || (cur.mode === 'car' ? '' : i.text) : ''}`.trim();
  function move(along, speed = 0, turnIn = Infinity) {
    if (!cur) return;
    const c = cur, chatty = prefs().chatty, lead = ahead(speed);
    c.speed = speed;
    $('prep').hidden = true;
    const rest = restAhead(along)[0];
    $('restNext').textContent = rest && rest.along - along < 50000 ? `${rest.name} ${T.len(rest.along - along)}` : '';
    if (moving() && $('cardBody').querySelector('video')) { $('card').hidden = true; $('cardBody').replaceChildren(); }
    if (Date.now() - c.liveAt > (itsKey() ? 180000 : 600000)) safe('실시간 공사·사고', live(c, c.nav.ctrl.signal)); // 직접 받으면 3분, 아니면 10분마다
    const pictured = sight(c, along);
    if (c.upto < c.route.total && c.upto - along < 5000 && Date.now() >= (c.nextTry || 0)) safe('길 위 시설', hazards(c, Math.max(c.upto, along)));
    $('ahead').replaceChildren(...T.ahead(c.items, along).filter(i => i.level > 1 && i.id !== pictured).slice(0, 3).map(i => el('li', {}, badge(i), `${i.along > along ? meters(i.along - along) + ' 앞' : '지금 구간'}: ${i.title}`)));
    // 가벼운 참고는 화면에만. 한꺼번에 겹치면 위험한 것부터 말한다.
    const near = T.ahead(c.items, along, lead).filter(i => i.level > (chatty ? 1 : 2) && !c.said.has(i.id)).sort((a, b) => b.level - a.level || a.along - b.along)[0];
    // 회전 안내가 곧 나올 때와 방금 경고했을 때는 말하지 않는다. 화면에는 늘 나온다.
    if (!near || Date.now() - c.lastSaid < (chatty ? 6000 : 60000) || !chatty && (near.move || turnIn < lead + 100)) return;
    c.said.add(near.id);
    c.lastSaid = Date.now();
    const d = near.along - along;
    // 회전은 길 안내가 곧 말하므로 가까우면 이유만 덧붙인다.
    if (near.move && d < 150) return near.say && tell(near.say, true);
    tell(warning(near, d, lead), true);
  }
  // 이 길에서 말하게 될 문장들. 자연스러운 목소리가 미리 만들어 둔다.
  function script(along, live) {
    if (!cur) return [];
    const lead = ahead(cur.speed || 0), chatty = prefs().chatty, warn = T.ahead(cur.items, along).filter(i => i.level > (chatty ? 1 : 2) && (chatty || !i.move)).map(i => [i.along, warning(i, lead, lead)]);
    return live ? warn : [[-2, opening()], ...points().map(i => [-1, told(i)]), ...warn];
  }
  function aheadText(along) {
    const a = cur ? T.ahead(cur.items, along).slice(0, 3) : [];
    return a.length ? a.map(i => `${i.along > along ? meters(i.along - along) + ' 앞' : '지금 구간'} ${i.title}`).join('. ') + '.' : '앞쪽에 확인된 위험 지점이 없습니다.';
  }
  function clear() {
    stopTour();
    cur = null;
    $('brief').hidden = true;
    $('ahead').replaceChildren();
    $('sight').hidden = $('prep').hidden = true;
    $('restNext').textContent = '';
  }
  $('briefGo').onclick = brief;
  $('briefRetry').onclick = () => { if (cur) load(cur.nav, cur.nav.along); };
  $('tourPrev').onclick = () => jump(-1);
  $('tourNext').onclick = () => jump(1);
  $('cardClose').onclick = () => { if (tour) stopTour(); else { $('card').hidden = true; $('cardBody').replaceChildren(); } };
  $('sightImg').onerror = () => { $('sight').hidden = true; };
  const items = () => cur?.items || [];
  const open = id => { const i = items().find(i => String(i.id) === String(id)); if (i) { stopTour(); look(i); card(i); } };
  return { askIts, script, FOCUS: Object.keys(FOCUS), items, open, answer, rests: () => cur?.rests || [], restText, showWhole, photoBox: box, limit: along => cur ? T.limitAt(cur.limits, along) : null, fit, load, clear, brief, move, aheadText, stopTour };
}
