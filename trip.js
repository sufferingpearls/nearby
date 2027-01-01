// 경로 브리핑 화면: 자료 모으기, 3D로 미리 둘러보기, 이동 중 접근 경고, 사진, 통계
function TripUI({ $, el, map, tell, speech, getJSON, overpass, meters }) {
  const T = TripCore, CHUNK = 10000, FIRST = 30000;
  const LIVE = 'https://raw.githubusercontent.com/sufferingpearls/nearby/live/events.json';
  const levels = new Set([3, 2]); // 목록에 보일 등급
  let cur = null, marks = [], tour = null, photos = new Map(), photoQueue = Promise.resolve();

  const safe = (name, job) => { const c = cur; c.state[name] = '확인 중'; draw(); return job.then(s => { c.state[name] = s; }, e => { if (e?.name !== 'AbortError') c.state[name] = e?.note || '불러오지 못함'; }).then(() => { if (cur === c) draw(); }); };
  const add = (c, items) => { if (cur === c) c.items = T.merge([...c.raw = [...c.raw, ...items]]); };

  function load(nav, along = 0) {
    clear();
    const { route, mode } = nav, signal = nav.ctrl.signal, c = cur = { nav, route, mode, raw: [], items: [], state: {}, said: new Set(), open: new Set(), upto: 0, weather: null, lastSaid: 0 };
    add(c, T.junctions(route, mode));
    $('brief').hidden = false;
    c.ready = Promise.all([
      safe('길 위 시설', hazards(c, along).then(async s => {
        // 브리핑을 위해 앞 30km까지는 이어서 받는다. 중간에 막히면 받은 데까지만 쓴다.
        while (cur === c && c.upto < Math.min(c.route.total, along + FIRST)) { try { s = await hazards(c, c.upto); } catch { break; } }
        return s;
      })),
      safe('사고다발지 이력', history(c, signal)),
      safe('실시간 공사·사고', live(c, signal)),
      safe('실시간 날씨', weather(c, signal)),
    ]);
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
    add(c, T.fromOsm(j, c.route, c.mode).filter(i => !c.raw.some(r => r.id === i.id)));
    return `${c.raw.filter(i => i.source === 'OpenStreetMap').length}건${to < c.route.total ? ` (앞 ${T.len(to)}까지)` : ''}`;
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
  async function live(c, signal) {
    const r = await fetch(LIVE, { signal, cache: 'no-cache' });
    if (r.status === 404) throw missing('자료 연결 전');
    const j = await r.json(), age = Math.round((Date.now() - Date.parse(j.updated)) / 60000);
    if (!(age < 90)) throw missing('갱신이 멈춰 쓰지 않음');
    const found = T.events(j.events, c.route);
    add(c, found);
    return `${found.length}건 (${Math.max(0, age)}분 전 자료)`;
  }
  async function weather(c, signal) {
    const p = c.route.pts[0], q = new URLSearchParams({ latitude: p.lat.toFixed(2), longitude: p.lon.toFixed(2), current: 'temperature_2m,precipitation,snowfall,weather_code,wind_gusts_10m,visibility,is_day', timezone: 'auto' });
    const w = (await getJSON('https://api.open-meteo.com/v1/forecast?' + q, {}, 12000, signal)).current;
    if (cur === c) c.weather = { ...w, warn: T.weather(w) };
    return `${Math.round(w.temperature_2m)}도, ${w.time.slice(11)} 기준`;
  }

  // ── 사진: 위키미디어 공용의 위치 기록 사진. 행사·인물 사진은 거른다 ──
  function photo(i) {
    const k = i.lat.toFixed(4) + i.lon.toFixed(4);
    if (!photos.has(k)) photos.set(k, photoQueue = photoQueue.catch(() => {}).then(async () => {
      const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'geosearch', ggsnamespace: 6, ggscoord: `${i.lat.toFixed(5)}|${i.lon.toFixed(5)}`, ggsradius: 150, ggslimit: 30, prop: 'imageinfo|coordinates', colimit: 30, iiprop: 'url|extmetadata|mime', iiurlwidth: 640, iiextmetadatafilter: 'DateTimeOriginal|LicenseShortName|Artist|Categories' });
      const j = await getJSON('https://commons.wikimedia.org/w/api.php?' + q, {}, 12000, new AbortController().signal);
      const text = h => new DOMParser().parseFromString(h || '', 'text/html').body.textContent.trim();
      return Object.values(j.query?.pages || {}).map(p => {
        const f = p.imageinfo?.[0], m = f?.extmetadata || {}, at = p.coordinates?.[0];
        if (!f?.thumburl || !at || f.mime !== 'image/jpeg') return null;
        const words = p.title + ' ' + (m.Categories?.value || '');
        if (/interview|people|portrait|concert|festival|event|exercise|protest|demonstration|ceremony|food|press|players|actors|interior|museum coll|인물|행사|집회/i.test(words)) return null;
        return { url: f.thumburl, page: f.descriptionurl, d: Core.distance(i, at), street: /street|road|building|intersection|crossing|거리|도로|로 /i.test(words), year: (text(m.DateTimeOriginal?.value).match(/(19|20)\d\d/) || [''])[0], by: text(m.Artist?.value).slice(0, 40), licence: text(m.LicenseShortName?.value) };
      }).filter(Boolean).sort((a, b) => b.street - a.street || a.d - b.d)[0] || null;
    }));
    return photos.get(k);
  }
  const roadview = i => el('a', { href: `https://map.kakao.com/link/roadview/${i.lat},${i.lon}`, target: '_blank', rel: 'noopener', textContent: '로드뷰로 실제 모습 보기' });
  async function showPhoto(i, box) {
    box.replaceChildren(el('small', { textContent: '사진을 찾는 중…' }), roadview(i));
    const p = await photo(i).catch(() => undefined);
    const note = p ? el('figure', {}, el('img', { src: p.url, alt: i.title + ' 근처 사진', loading: 'lazy' }),
      el('figcaption', {}, `이 지점에서 약 ${T.len(p.d)} 떨어진 곳${p.year ? `, ${p.year}년 촬영` : ', 촬영 연도 미상'}. 지금과 다를 수 있습니다. `, el('a', { href: p.page, target: '_blank', rel: 'noopener', textContent: [p.by, p.licence].filter(Boolean).join(', ') || '출처' })))
      : el('small', { textContent: p === null ? '이 근처에 공개된 거리 사진이 없습니다.' : '사진을 불러오지 못했습니다.' });
    box.replaceChildren(note, roadview(i));
  }

  // ── 그리기 ──
  const LV = ['', '참고', '주의', '경고'];
  const badge = i => el('span', { className: 'lv lv' + i.level, textContent: LV[i.level] });
  const bars = (rows, unit) => { const max = Math.max(...rows.map(r => r[1])); return el('dl', { className: 'bars' }, ...rows.flatMap(([k, n]) => [el('dt', { textContent: k }), el('dd', { title: `${k}: ${n}${unit}` }, Object.assign(el('i'), { style: `width:${n / max * 70}%` }), el('b', { textContent: n + unit }))])); };
  const missed = c => Object.entries(c.state).filter(([, s]) => /전$|못함|않음/.test(s)).map(([k]) => k);
  function summary() {
    const { route, items, mode, weather: w } = cur, n = l => items.filter(i => i.level === l).length;
    const kinds = l => T.counts(items.filter(i => i.level === l).map(i => ({ ...i, count: 1 }))).slice(0, 3).map(([k, c]) => `${k} ${c}곳`).join(', ');
    const part = (name, l) => `${name} ${n(l)}곳${n(l) ? `(${kinds(l)})` : ''}`;
    const gaps = missed(cur);
    return [`${mode === 'car' ? '차로' : '걸어서'} ${meters(route.total)}, 약 ${Math.max(1, Math.round(route.duration / 60))}분입니다${mode === 'car' ? '. 교통 체증은 반영되지 않았습니다' : ''}`,
      w?.warn.length ? w.warn.join('. ') : '',
      items.length ? `${part('경고', 3)}, ${part('주의', 2)}이 있습니다` : '확인된 자료에는 위험 지점이 없습니다',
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
    const h = T.history(items), stats = [];
    if (items.length) stats.push(el('h3', { textContent: '이 경로의 주의 지점' }), bars(T.counts(items), '곳'));
    if (h.years.length) stats.push(el('h3', { textContent: '주변 사고다발지의 연도별 사고' }), bars(h.years.map(([y, n]) => [y + '년', n]), '건'), el('h3', { textContent: '사고 유형별' }), bars(h.types, '건'), el('small', { textContent: '보행노인·보행어린이·스쿨존·자전거 사고다발지로 집계된 사고만 센 값이며(차량끼리의 사고는 제외), 한 사고가 여러 유형에 들어갈 수 있습니다. 출처: 한국도로교통공단.' }));
    $('briefStats').replaceChildren(...stats);
    const shown = items.filter(i => levels.has(i.level));
    $('briefList').replaceChildren(...shown.map(i => {
      const box = el('div', { className: 'shot' });
      const d = el('details', { open: c.open.has(i.id), ontoggle: e => c.open[e.target.open ? 'add' : 'delete'](i.id) },
        el('summary', {}, badge(i), el('b', { textContent: i.title + (i.count > 1 ? ` ${i.count}곳` : '') }), el('small', { textContent: T.len(i.along) })),
        el('p', { textContent: i.text }), el('div', { className: 'row' }, el('button', { type: 'button', textContent: '3D로 보기', onclick: () => { stopTour(); look(i); } }), el('button', { type: 'button', textContent: '사진', onclick: () => showPhoto(i, box) }), el('small', { textContent: i.source })), box);
      return el('li', {}, d);
    }));
    if (!shown.length) $('briefList').append(el('li', { className: 'empty', textContent: items.length ? '위에서 등급을 눌러 목록을 펼치세요.' : '확인된 자료에는 위험 지점이 없습니다.' }));
    for (const m of marks) m.remove();
    marks = map ? T.key(items, 80).map(i => new maplibregl.Marker({ element: el('button', { type: 'button', className: 'haz lv' + i.level, textContent: '!', title: i.title, ariaLabel: `${LV[i.level]}: ${i.title}`, onclick: e => { e.stopPropagation(); stopTour(); look(i); card(i); } }) }).setLngLat([i.lon, i.lat]).addTo(map)) : [];
  }
  function look(i) {
    cur.nav.follow = false;
    const at = Math.max(0, i.along - 15);
    map?.flyTo({ center: [i.lon, i.lat], zoom: 17.6, pitch: 60, offset: [0, -map.getContainer().clientHeight * .25], bearing: Core.bearing(Core.pointAt(cur.route, at), Core.pointAt(cur.route, at + 40)), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1800 });
  }
  function card(i, step = '') {
    const box = el('div', { className: 'shot' });
    $('card').hidden = false;
    $('cardBody').replaceChildren(badge(i), el('b', { textContent: i.title }), el('small', { textContent: `${step}출발 후 ${T.len(i.along)}` }), el('p', { textContent: i.text }), box);
    showPhoto(i, box);
  }

  // ── 3D 브리핑: 주요 지점을 차례로 날아가며 설명한다 ──
  async function brief() {
    if (!cur) return;
    stopTour();
    const c = cur, me = tour = { at: 0, go: null };
    $('tour').hidden = false;
    $('briefGo').textContent = '자료를 모으는 중…';
    await Promise.race([c.ready, new Promise(r => setTimeout(r, 30000))]);
    if (tour !== me || cur !== c) return;
    $('briefGo').textContent = '브리핑 다시 듣기';
    c.nav.follow = false;
    const stops = T.key(c.items);
    fit(c.route);
    await say(me, `${c.nav.to.name}까지 경로 브리핑입니다. ${summary()}`);
    while (tour === me && me.at < stops.length) {
      me.moved = false;
      const i = stops[me.at], n = me.at;
      look(i);
      card(i, `${n + 1}/${stops.length} · `);
      await say(me, `${n + 1}번, 출발 후 ${meters(i.along)}. ${i.title}. ${i.text}`);
      if (!me.moved) me.at++;
    }
    if (tour !== me) return;
    stopTour();
    tell('브리핑을 마쳤습니다. 준비되면 안내 시작을 누르세요.');
    if (c.nav.live) c.nav.follow = true;
  }
  // 말이 끝나거나 이전·다음을 누르면 풀린다.
  const say = (me, text) => Promise.race([speech(text), new Promise(r => { me.go = r; })]);
  // 메뉴판 크기가 정해진 뒤 경로 전체가 보이게 맞춘다. 아래쪽에는 말풍선 자리를 남긴다.
  function fit(route) {
    if (map) setTimeout(() => {
      if (cur?.route !== route || cur.nav.live || tour) return;
      map.resize();
      const h = map.getContainer().clientHeight, pad = Math.min(50, h * .12), b = new maplibregl.LngLatBounds();
      route.pts.forEach(p => b.extend([p.lon, p.lat]));
      map.fitBounds(b, { padding: { left: innerWidth >= 800 ? 470 : pad, right: pad, top: h > 380 ? 70 : pad, bottom: h > 380 ? 110 : pad }, pitch: 30, duration: 1000 });
    }, 200);
  }
  function stopTour() { const on = tour; tour = null; on?.go?.(); if (on) window.speechSynthesis?.cancel(); $('tour').hidden = true; $('card').hidden = true; $('briefGo').textContent = '3D 브리핑 시작'; }
  const jump = d => { if (tour) { tour.at = Math.max(0, tour.at + d); tour.moved = true; tour.go?.(); } };

  // ── 이동 중: 다가오는 위험을 속도에 맞춰 미리 알린다 ──
  function move(along, speed = 0) {
    if (!cur) return;
    const c = cur, lead = c.mode === 'car' ? Math.max(250, Math.min(700, speed * 15)) : 60;
    if (c.upto < c.route.total && c.upto - along < 5000 && Date.now() >= (c.nextTry || 0)) safe('길 위 시설', hazards(c, Math.max(c.upto, along)));
    $('ahead').replaceChildren(...T.ahead(c.items, along).slice(0, 3).map(i => el('li', {}, badge(i), `${i.along > along ? meters(i.along - along) + ' 앞' : '지금 구간'}: ${i.title}`)));
    // 가벼운 참고는 화면에만. 한꺼번에 겹치면 위험한 것부터 말한다.
    const near = T.ahead(c.items, along, lead).filter(i => i.level > 1 && !c.said.has(i.id)).sort((a, b) => b.level - a.level || a.along - b.along)[0];
    if (!near || Date.now() - c.lastSaid < 6000) return;
    c.said.add(near.id);
    c.lastSaid = Date.now();
    const d = near.along - along;
    tell(`${d > 15 ? meters(d) + ' 앞' : '지금'}, ${near.title}. ${near.say || (c.mode === 'car' ? '' : near.text)}`.trim(), true);
  }
  function aheadText(along) {
    const a = cur ? T.ahead(cur.items, along).slice(0, 3) : [];
    return a.length ? a.map(i => `${i.along > along ? meters(i.along - along) + ' 앞' : '지금 구간'} ${i.title}`).join('. ') + '.' : '앞쪽에 확인된 위험 지점이 없습니다.';
  }
  function clear() {
    stopTour();
    cur = null;
    for (const m of marks) m.remove();
    marks = [];
    $('brief').hidden = true;
    $('ahead').replaceChildren();
  }
  $('briefGo').onclick = brief;
  $('briefRetry').onclick = () => { if (cur) load(cur.nav, cur.nav.along); };
  $('tourPrev').onclick = () => jump(-1);
  $('tourNext').onclick = () => jump(1);
  $('tourStop').onclick = stopTour;
  $('cardClose').onclick = () => { if (tour) stopTour(); else $('card').hidden = true; };
  return { fit, load, clear, brief, move, aheadText, stopTour };
}
