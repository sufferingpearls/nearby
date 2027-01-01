{
  const OVERPASS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
  const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';
  const ROUTER = { walk: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/', car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving/' };
  const MOVE_M = 80; // 이만큼 걸어야 주변 정보를 다시 부른다
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

  const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
  const EMPTY = { type: 'FeatureCollection', features: [] };
  let map = null, ready = false, flat = false, pins = [], picked = null, poiSource = null;
  try {
    map = new maplibregl.Map({ container: 'map', style: STYLE, center: [126.9779, 37.5663], zoom: 16, pitch: 55, bearing: -15, maxPitch: 70, attributionControl: { compact: false, customAttribution: '장소 정보 © OpenStreetMap 기여자' } }); // 위치를 모를 때: 서울시청
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.on('load', () => {
      const layers = map.getStyle().layers, label = layers.find(l => l.type === 'symbol')?.id;
      const vector = Object.entries(map.getStyle().sources).find(([, s]) => s.type === 'vector')?.[0];
      poiSource = vector;
      // 지도 글자는 한국어 이름만 보여 준다.
      for (const l of layers) if (l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] || '').includes('name'))
        map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ko'], ['get', 'name']]);
      for (const l of layers) if (l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', 'none');
      map.addSource('areas', { type: 'geojson', data: EMPTY });
      map.addSource('picked', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': '#0052a4', 'fill-opacity': ['get', 'o'] } }, label);
      map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': '#0052a4', 'line-width': 1.5 } }, label);
      const solid = (id, source, color, extra) => map.addLayer({ id, type: 'fill-extrusion', source, ...extra, paint: {
        'fill-extrusion-color': color, 'fill-extrusion-opacity': .9,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      } }, label);
      const tall = ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, '#e9e4da', 40, '#c9d3dd', 150, '#8fa6bd'];
      if (vector) solid('solid', vector, tall, { 'source-layer': 'building', minzoom: 14, filter: ['!=', ['get', 'hide_3d'], true] });
      solid('picked', 'picked', '#ffd100', {});
      map.addSource('route', { type: 'geojson', data: EMPTY });
      for (const [id, color, width] of [['route-edge', '#fff', 11], ['route', '#e4002b', 7]])
        map.addLayer({ id, type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }, label);
      ready = true;
      applyDim(); drawAreas(); drawRoute();
    });
    map.on('dragstart', () => { if (nav) { nav.follow = false; stopPreview(); } });
    map.on('click', e => {
      // 기울어진 화면에서는 건물 벽을 누르면 그 뒤쪽 땅의 좌표가 나온다. 건물을 맞혔으면 그 건물의 위치를 쓴다.
      const hit = ready && !flat && map.getLayer('solid') ? map.queryRenderedFeatures(e.point, { layers: ['solid'] })[0] : null;
      const at = hit ? Core.middle(hit.geometry) : { lat: e.lngLat.lat, lon: e.lngLat.wrap().lng };
      select(at, { pan: false, shape: hit && { type: 'Feature', geometry: hit.geometry, properties: hit.properties } });
    });
  } catch (e) {
    console.error(e);
    map = null;
    $('dim').hidden = true;
    $('map').textContent = '이 브라우저에서는 지도를 그릴 수 없습니다. 내 위치와 추천 목록은 쓸 수 있습니다.';
  }
  function applyDim() {
    $('dim').ariaPressed = String(!flat);
    if (ready) for (const id of ['solid', 'picked']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', flat ? 'none' : 'visible');
  }
  function setDim(v) { flat = v; if (!map) return; applyDim(); map.easeTo(flat ? { pitch: 0, bearing: 0 } : { pitch: 55, bearing: -15 }); }
  $('dim').onclick = () => setDim(!flat);
  // 지도에 이미 내려받은 장소. 화면 밖은 빠질 수 있다.
  const tilePlaces = () => ready && poiSource ? Core.fromTiles(map.querySourceFeatures(poiSource, { sourceLayer: 'poi' })) : [];
  const mapIdle = () => new Promise(done => {
    if (!map) return done();
    setTimeout(done, 8000);
    if (ready && map.loaded() && !map.isMoving()) done(); else map.once('idle', done);
  });
  function drawAreas() {
    if (!ready) return;
    const features = [];
    if (sel) features.push(Core.ring(sel, radius(), .05));
    if (me) features.push(Core.ring(me, me.acc, .15));
    map.getSource('areas').setData({ type: 'FeatureCollection', features });
    map.getSource('picked').setData(picked || EMPTY);
  }
  const pin = (p, node) => new maplibregl.Marker({ element: node }).setLngLat([p.lon, p.lat]).addTo(map);

  let me = null, lastRecs = [], sound = true, meDot, watching = null;
  let sel = null;            // { lat, lon, mine, place }
  let data = [], likes = [], custom = [], group = '', seq = 0, ctrl = null;
  const cache = new Map();

  const say = (text, retry = false) => { $('status').textContent = text; $('status').hidden = !text; $('retry').hidden = !retry; };
  const radius = () => +$('radius').value;

  async function getJSON(url, opt, ms, signal) {
    const c = new AbortController(), stop = () => c.abort();
    const timer = setTimeout(stop, ms);
    signal.addEventListener('abort', stop);
    try {
      const go = () => fetch(url, { ...opt, signal: c.signal });
      // 연결이 잠깐 끊긴 경우(TypeError)만 한 번 더 시도한다.
      const r = await go().catch(async e => { if (!(e instanceof TypeError)) throw e; await new Promise(f => setTimeout(f, 1200)); return go(); });
      if (!r.ok) {
        // 공용 서버가 붐비면(429) 잠시 쉬었다가 한 번 더 요청한다.
        if (r.status === 429 && !opt?.again) { await new Promise(f => setTimeout(f, 3000)); if (!c.signal.aborted) return await getJSON(url, { ...opt, again: true }, ms, signal); }
        throw new Error('HTTP ' + r.status);
      }
      return await r.json();
    } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
  }
  async function loadPlaces(p, r, signal) {
    const key = [p.lat.toFixed(4), p.lon.toFixed(4), r].join();
    if (cache.has(key)) return cache.get(key);
    const list = Core.parse(await overpass(Core.query(p, r), signal, 12000));
    cache.set(key, list);
    return list;
  }
  // 공용 서버라 붐비면 504가 난다. 서버를 바꾸고 간격을 늘려 가며 네 번까지 시도한다.
  async function overpass(data, signal, ms = 25000) {
    let err;
    for (const [url, wait] of [[OVERPASS[0], 0], [OVERPASS[1], 0], [OVERPASS[0], 3000], [OVERPASS[0], 6000]]) {
      if (wait) await new Promise(f => setTimeout(f, wait));
      if (signal.aborted) break;
      try {
        const j = await getJSON(url, { method: 'POST', body: new URLSearchParams({ data }) }, ms, signal);
        // 서버가 시간 초과여도 200과 빈 결과를 줄 수 있다. '주변에 없음'으로 오해하지 않게 오류로 본다.
        if (/error|timed out/i.test(j.remark || '')) throw new Error(j.remark);
        return j;
      } catch (e) { err = e; }
    }
    throw err || new Error('aborted');
  }
  async function loadAddress(p, signal) {
    const q = new URLSearchParams({ format: 'jsonv2', lat: p.lat.toFixed(5), lon: p.lon.toFixed(5), zoom: 18, 'accept-language': 'ko' });
    const j = await getJSON(NOMINATIM + '?' + q, {}, 10000, signal);
    const a = j.address || {};
    const road = [a.road, a.house_number].filter(Boolean).join(' ');
    const area = [...new Set([a.city || a.province || a.state, a.borough || a.county || a.city_district, a.suburb || a.quarter || a.town || a.village])].filter(Boolean).join(' ');
    return { name: j.name || '', road, area };
  }

  async function select(next, { pan = true, shape = null } = {}) {
    sel = next;
    picked = shape;
    const id = ++seq;
    $('car').hidden = !!sel.mine;
    const cars = Core.carLinks({ ...sel, name: sel.place?.name });
    $('carApple').href = cars.apple; $('carKakao').href = cars.kakao;
    ctrl?.abort();
    ctrl = new AbortController();
    if (pan) map?.easeTo({ center: [sel.lon, sel.lat], zoom: Math.max(map.getZoom(), 16) });
    $('place').textContent = sel.place?.name || (sel.mine ? '현재 위치' : '선택한 곳');
    $('addr').textContent = '주소를 찾는 중…';
    say('주변 장소를 불러오는 중…');
    render(); // 이미 받은 자료로 먼저 보여 준다
    const signal = ctrl.signal;

    loadAddress(sel, signal).then(a => {
      if (id !== seq) return;
      const where = [a.area, a.road].filter(Boolean).join(' ');
      if (!sel.place) $('place').textContent = (a.name || a.road || a.area || '이름 없는 곳') + (sel.mine ? ' 근처' : '');
      $('addr').textContent = (sel.mine ? `내 위치 (오차 약 ${Math.round(me.acc)}m) · ` : '') + (where || '주소 정보 없음');
    }, async () => {
      await quick;
      if (id !== seq) return;
      const close = !sel.place && Core.nearby(data, sel, 60, 1)[0];
      if (close) $('place').textContent = close.p.name + ' 근처';
      $('addr').textContent = '주소를 불러오지 못했습니다.';
    });

    // 장소 서버를 기다리는 동안 지도에 담긴 장소로 먼저 추천한다.
    let full = false;
    const quick = mapIdle().then(() => {
      if (id !== seq || full) return false;
      const list = tilePlaces();
      if (list.length) { data = list; render(true); }
      return list.length > 0;
    });
    try {
      const list = await loadPlaces(sel, radius(), signal);
      if (id !== seq) return;
      full = true;
      data = list;
      say('');
      render(true);
    } catch {
      const some = await quick;
      if (id === seq) say(some ? '장소 서버가 응답하지 않아 지도에 담긴 장소로만 추천합니다. 일부가 빠질 수 있습니다.' : '주변 장소를 불러오지 못했습니다. 인터넷 연결을 확인하거나 잠시 후 다시 시도하세요.', true);
    }
  }

  function render(done = false) {
    const r = radius(), hour = new Date().getHours(), exclude = sel.place?.id;
    const recs = Core.recommend(data, sel, { hour, group, radius: r, exclude, likes });
    const near = Core.nearby(data, sel, r, 12, exclude);
    const pick = p => select({ lat: p.lat, lon: p.lon, place: p });
    const link = p => el('button', { type: 'button', className: 'go', textContent: '안내', ariaLabel: p.name + ' 길 안내', onclick: () => startNav(p) });
    lastRecs = recs;

    $('filters').hidden = false;
    $('recBox').hidden = !recs.length && !done;
    $('nearBox').hidden = !near.length && !done;
    $('recTitle').textContent = `${hour}시, 여기서 할 만한 일`;
    $('recs').replaceChildren(...recs.map(({ p, now, todo, likes: why }, i) => {
      const b = el('button', { type: 'button', onclick: () => pick(p) },
        el('span', { className: 'num', textContent: i + 1 }),
        el('span', {}, el('b', { textContent: todo }),
          el('small', { textContent: [p.named ? `${p.name} (${p.label})` : p.label, Core.away(sel, p), why.length && '관심사: ' + why.join(', '), now && '지금 시간대에 추천'].filter(Boolean).join(' · ') }),
          ...(p.hours ? [el('small', { textContent: '영업시간 ' + Core.hoursText(p.hours) })] : [])));
      return el('li', {}, b, link(p));
    }));
    $('near').replaceChildren(...near.map(({ p }) => el('li', {},
      el('button', { type: 'button', onclick: () => pick(p) }, el('span', {}, el('b', { textContent: p.name }), el('small', { textContent: `${p.label} · ${Core.away(sel, p)}` }))), link(p))));
    // 반경 안에서 못 찾은 관심사는 카카오맵 검색으로 잇는다.
    $('missing').replaceChildren(...(done ? likes.filter(l => !data.some(p => Core.distance(sel, p) <= r && Core.match(p, l))) : []).map(l =>
      el('a', { href: 'https://map.kakao.com/link/search/' + encodeURIComponent(l), target: '_blank', rel: 'noopener', textContent: `‘${l}’ 관련 장소가 이 반경에 없습니다. 카카오맵에서 찾기` })));
    if (!recs.length) $('recs').append(el('li', { className: 'empty', textContent: '이 반경에는 등록된 곳이 없습니다. 반경을 넓히거나 다른 종류를 골라 보세요.' }));
    if (!near.length) $('near').append(el('li', { className: 'empty', textContent: '이름이 등록된 건물이 없습니다.' }));

    drawAreas();
    for (const m of pins) m.remove();
    pins = [];
    if (!map) return;
    const button = (p, className, text = '') => el('button', { type: 'button', className: 'pin ' + className, textContent: text, title: p.name, ariaLabel: p.name, onclick: e => { e.stopPropagation(); pick(p); } });
    const top = new Set(recs.map(x => x.p.id));
    for (const { p } of near) if (!top.has(p.id)) pins.push(pin(p, button(p, 'dot')));
    if (!sel.mine) pins.push(pin(sel, el('div', { className: 'sel' })));
    recs.forEach(({ p }, i) => pins.push(pin(p, button(p, 'num', i + 1))));
  }

  function onPosition(pos) {
    const first = !me;
    waiting.splice(0).forEach(f => setTimeout(f));
    const last = me, t = Date.now();
    me = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, t };
    me.speed = pos.coords.speed ?? (last && t > last.t ? Math.min(40, Core.distance(last, me) / ((t - last.t) / 1000)) : 0);
    if (map) { if (meDot) meDot.setLngLat([me.lon, me.lat]); else meDot = pin(me, el('div', { className: 'me' })); }
    if (nav) { drawAreas(); return navMove(); }
    if (first) {
      if (!sel?.place) select({ ...me, mine: true });
    } else {
      drawAreas();
      if (sel.mine && Core.distance(sel, me) > MOVE_M) select({ ...me, mine: true });
    }
  }
  function onPositionError(e) {
    if (e.code === 1) { navigator.geolocation.clearWatch(watching); watching = null; }
    if (me) return; // 이미 위치를 아는 상태의 일시적 오류
    if (nav) { stopNav(); tell('현재 위치를 몰라 안내를 시작하지 못했습니다.'); }
    say(e.code === 1
      ? '위치 권한이 꺼져 있습니다. 브라우저의 사이트 설정에서 위치를 허용한 뒤 다시 누르거나, 지도에서 원하는 곳을 누르세요.'
      : '위치를 찾지 못했습니다. 기기의 위치 기능을 확인하거나, 지도에서 원하는 곳을 누르세요.');
  }
  // ── 길 안내 ──
  let nav = null, flight = 0, wake = null;
  const waiting = [];
  const meters = m => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)}미터` : `${(m / 1000).toFixed(1)}킬로미터`;
  function speak(text, queue = false) {
    if (!sound || !window.speechSynthesis) return;
    if (!queue) speechSynthesis.cancel(); // queue: 앞 안내를 끊지 않고 이어서 말한다
    speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'ko-KR' }));
  }
  const tell = (text, queue) => { $('reply').textContent = text; $('reply').hidden = !text; if (text) speak(text, queue); };
  function drawRoute() {
    if (!ready) return;
    map.getSource('route').setData(nav?.route ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: nav.route.pts.map(p => [p.lon, p.lat]) } } : EMPTY);
    if (map.getLayer('solid')) map.setPaintProperty('solid', 'fill-extrusion-opacity', nav?.route ? .6 : .9); // 건물에 길이 가리지 않게
  }
  async function getRoute(from, to, mode, signal) {
    const at = p => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;
    return Core.toRoute(await getJSON(`${ROUTER[mode]}${at(from)};${at(to)}?overview=full&geometries=geojson&steps=true`, {}, 15000, signal));
  }
  // live가 false면 살펴보기만 하고, '안내 시작'을 누르면 현재 위치를 따라간다.
  async function startNav(to, { mode = 'walk', from = null, live = true } = {}) {
    stopNav();
    const mine = nav = { to, mode, live, route: null, ctrl: new AbortController(), along: 0, spoken: -1, off: 0, follow: true, rerouted: 0 };
    $('kakao').href = Core.carLinks(to).kakao;
    $('guide').hidden = false;
    $('guideStep').textContent = `${to.name} 길을 찾는 중…`;
    $('guideLeft').textContent = '';
    $('preview').hidden = $('follow').hidden = true;
    document.querySelector('main').scrollTop = 0;
    tell(`${to.name} 길을 찾습니다.`);
    if (!me && !from) { const got = new Promise(r => waiting.push(r)); locate(); await got; }
    if (nav !== mine) return;
    try {
      mine.route = await getRoute(from || me, to, mode, mine.ctrl.signal);
    } catch {
      if (nav !== mine) return;
      $('guideStep').textContent = '경로를 가져오지 못했습니다.';
      $('guideLeft').textContent = `${to.name}: 직선으로 ${Core.away(from || me, to)}`;
      return tell('경로를 가져오지 못했습니다. 카카오맵으로 열어 보세요.');
    }
    if (nav !== mine) return;
    $('preview').hidden = $('follow').hidden = !map;
    if (flat) setDim(false);
    drawRoute();
    $('go').hidden = live;
    Trip.load(mine);
    tell(`${to.name}까지 ${mode === 'car' ? '차로' : '걸어서'} ${meters(mine.route.total)}, 약 ${Math.max(1, Math.round(mine.route.duration / 60))}분입니다. ${live ? mine.route.steps[0].text + '.' : '출발 전 브리핑을 들어 보세요.'}`);
    navigator.wakeLock?.request('screen').then(w => { if (nav === mine) wake = w; else w.release(); }, () => {});
    if (live) return navMove();
    mine.follow = false;
    showStep(0);
    if (map) { const b = new maplibregl.LngLatBounds(); mine.route.pts.forEach(p => b.extend([p.lon, p.lat])); map.fitBounds(b, { padding: 50, pitch: 40 }); }
  }
  function stopNav() {
    stopPreview();
    Trip.clear();
    nav?.ctrl.abort();
    wake?.release(); wake = null;
    nav = null;
    $('guide').hidden = true;
    drawRoute();
  }
  function showStep(at) {
    const { route } = nav, i = Math.max(1, route.steps.findIndex((s, i) => i > 0 && s.at > at + 5)), s = route.steps[i];
    $('guideStep').textContent = `${meters(Math.max(0, s.at - at))} 앞, ${s.text}`;
    $('guideLeft').textContent = `${nav.to.name}까지 ${meters(route.total - at)}, 약 ${Math.max(1, Math.round((route.total - at) / route.total * route.duration / 60))}분`;
  }
  const camera = (p, at, extra) => ({ center: [p.lon, p.lat], zoom: nav.mode === 'car' ? 16.8 : 17.8, pitch: 62, bearing: Core.bearing(Core.pointAt(nav.route, Math.min(at, nav.route.total - 1)), Core.pointAt(nav.route, at + 25)), ...extra });
  function navMove() {
    if (!nav?.route || !nav.live || !me) return;
    const { route } = nav, pr = Core.progress(route, me, nav.along);
    // GPS 오차보다 확실히 벗어난 상태가 이어질 때만 다시 찾는다.
    if (pr.off > 40 + Math.min(me.acc, 60)) nav.off++; else { nav.off = 0; nav.along = pr.along; }
    if (nav.off >= 3 && Date.now() - nav.rerouted > 20000) return reroute();
    if (nav.off) { if (nav.follow && !flight) map?.easeTo({ center: [me.lon, me.lat] }); return; }
    if (pr.left < (nav.mode === 'car' ? 40 : 20)) {
      const name = nav.to.name;
      stopNav();
      return tell(`${name} 근처에 도착했습니다.`);
    }
    if (!flight) showStep(pr.along);
    const lead = nav.mode === 'car' ? Math.max(120, Math.min(400, me.speed * 10)) : 40;
    const s = route.steps[pr.next];
    if (s.at - pr.along < lead && nav.spoken !== pr.next) { nav.spoken = pr.next; if (pr.next < route.steps.length - 1) tell(`${meters(s.at - pr.along)} 앞에서 ${s.text}.`, true); }
    Trip.move(pr.along, me.speed);
    if (nav.follow && !flight) map?.easeTo(camera(me, pr.along, { duration: 900 }));
  }
  async function reroute() {
    const mine = nav;
    mine.rerouted = Date.now();
    tell('경로를 벗어나 다시 찾습니다.');
    try {
      const route = await getRoute(me, mine.to, mine.mode, mine.ctrl.signal);
      if (nav !== mine) return;
      Object.assign(mine, { route, along: 0, off: 0, spoken: -1 });
      drawRoute();
      Trip.load(mine);
      navMove();
    } catch { if (nav === mine) tell('새 경로를 가져오지 못했습니다. 빨간 선을 보고 돌아가 주세요.'); }
  }
  function stopPreview() { cancelAnimationFrame(flight); flight = 0; $('preview').textContent = '3D로 미리 보기'; }
  // 출발지부터 목적지까지 카메라가 길을 따라 날아간다.
  function preview() {
    if (!nav?.route || !map) return;
    if (flight) { stopPreview(); nav.follow = true; return navMove(); }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      nav.follow = false;
      const b = new maplibregl.LngLatBounds();
      nav.route.pts.forEach(p => b.extend([p.lon, p.lat]));
      return map.fitBounds(b, { padding: 50, pitch: 45, animate: false });
    }
    Trip.stopTour();
    map.stop();
    $('preview').textContent = '미리 보기 멈춤';
    const { route } = nav, ms = Math.min(40000, Math.max(6000, route.total / 30 * 1000));
    let start = 0, turn = null;
    const frame = now => {
      start ||= now;
      const f = Math.min(1, (now - start) / ms), at = f * route.total, c = camera(Core.pointAt(route, at), at);
      turn = turn === null ? c.bearing : turn + (((c.bearing - turn + 540) % 360) - 180) * .06;
      map.jumpTo({ ...c, bearing: turn });
      showStep(Math.min(at, route.total - 6));
      if (f < 1) flight = requestAnimationFrame(frame); else { stopPreview(); nav.follow = true; setTimeout(navMove, 1500); }
    };
    flight = requestAnimationFrame(frame);
  }
  // 말이 끝나면 풀리는 약속. 소리가 꺼져 있으면 읽을 시간만큼 기다린다.
  const speech = text => new Promise(done => {
    $('reply').textContent = text; $('reply').hidden = false;
    if (!sound || !window.speechSynthesis) return setTimeout(done, Math.max(3500, text.length * 90));
    speechSynthesis.cancel();
    const u = Object.assign(new SpeechSynthesisUtterance(text), { lang: 'ko-KR', onend: done, onerror: done });
    speechSynthesis.speak(u);
    setTimeout(done, 4000 + text.length * 220);
  });
  const Trip = TripUI({ $, el, map, tell, speech, getJSON, overpass, meters });
  async function goLive() {
    if (!nav?.route || nav.live) return;
    const mine = nav;
    Trip.stopTour();
    tell('현재 위치에서 안내를 시작합니다.');
    if (!me) { const got = new Promise(r => waiting.push(r)); locate(); await got; }
    if (nav !== mine) return;
    // 살펴본 출발지와 떨어져 있으면 지금 위치에서 길을 다시 찾는다.
    if (Core.progress(mine.route, me).off > 60) return startNav(mine.to, { mode: mine.mode });
    Object.assign(mine, { live: true, follow: true });
    $('go').hidden = true;
    navMove();
  }
  $('go').onclick = goLive;
  async function geocode(text) {
    const b = map?.getBounds(), q = new URLSearchParams({ format: 'jsonv2', q: text, countrycodes: 'kr', limit: 1, 'accept-language': 'ko', ...(b && { viewbox: [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].join() }) });
    const [r] = await getJSON('https://nominatim.openstreetmap.org/search?' + q, {}, 10000, new AbortController().signal);
    return r ? { name: r.name || text, lat: +r.lat, lon: +r.lon, full: r.display_name } : null;
  }
  async function plan(fromText, toText, mode) {
    $('tripFrom').value = fromText; $('tripTo').value = toText;
    const note = t => { $('tripFound').textContent = t; $('tripFound').hidden = !t; };
    note('장소를 찾는 중…');
    try {
      const from = fromText ? await geocode(fromText) : null;
      if (fromText) await new Promise(r => setTimeout(r, 1100)); // 주소 서버는 1초에 한 번만
      const to = await geocode(toText), lost = fromText && !from ? fromText : !to && toText;
      if (lost) { note(''); tell(`‘${lost}’ 위치를 찾지 못했습니다. 지역 이름이나 주소를 함께 넣어 보세요.`); return false; }
      note(`출발: ${from?.full || '내 위치'} / 도착: ${to.full}`);
      await startNav(to, { mode, from, live: false });
      return !!nav?.route;
    } catch { note(''); tell('장소 검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.'); return false; }
  }
  $('tripForm').onsubmit = e => { e.preventDefault(); plan($('tripFrom').value.trim(), $('tripTo').value.trim(), new FormData(e.target).get('mode')); };
  $('preview').onclick = preview;
  $('follow').onclick = () => { if (nav && !nav.live) return goLive(); if (nav) { Trip.stopTour(); stopPreview(); nav.follow = true; navMove(); } };
  $('stop').onclick = () => { stopNav(); tell('안내를 마쳤습니다.'); };
  $('sound').onclick = () => { sound = !sound; $('sound').ariaPressed = String(sound); $('sound').textContent = sound ? '소리 켬' : '소리 끔'; if (!sound) window.speechSynthesis?.cancel(); };

  // ── 말로 하기 ──
  function drive(p) {
    select({ lat: p.lat, lon: p.lon, place: p });
    tell(`${p.name}, 차로 가는 길을 지도 앱에서 엽니다.`);
    location.href = Core.carLinks(p)[/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'apple' : 'kakao'];
  }
  function obey(text) {
    const c = Core.command(text), center = map?.getCenter();
    const from = me || sel || (center ? { lat: center.lat, lon: center.lng } : { lat: 37.5663, lon: 126.9779 });
    const places = [...data, ...tilePlaces()];
    const ride = c.carplay ? drive : p => startNav(p, { mode: c.car ? 'car' : 'walk' });
    const offer = (p, go) => {
      if (go) return ride(p);
      select({ lat: p.lat, lon: p.lon, place: p });
      tell(`${p.name}, ${Core.away(from, p)}에 있습니다. 가려면 안내 시작이라고 말하세요.`);
    };
    if (c.type === 'stop') { const was = nav; stopNav(); return tell(was ? '안내를 마쳤습니다.' : '진행 중인 안내가 없습니다.'); }
    if (c.type === 'trip') return plan(c.from, c.to, c.car ? 'car' : 'walk').then(ok => { if (ok && c.brief) Trip.brief(); });
    if (c.type === 'brief') return nav?.route ? Trip.brief() : tell('먼저 어디에서 어디까지 가는지 말해 주세요.');
    if (c.type === 'ahead') return tell(nav?.route ? Trip.aheadText(nav.along) : '먼저 갈 곳을 말해 주세요.');
    if (c.type === 'go' && nav && !nav.live) return goLive();
    if (c.type === 'preview') return nav?.route ? flight || preview() : tell('먼저 갈 곳을 말해 주세요.');
    if (c.type === 'dim') { setDim(c.flat); return tell(c.flat ? '평면 지도로 바꿨습니다.' : '3D 지도로 바꿨습니다.'); }
    if (c.type === 'like') {
      const known = Core.INTERESTS.find(i => i[0] === c.name || i[3].includes(c.name))?.[0] || c.name;
      if (likes.includes(known) === c.off) c.off ? toggleLike(known) : addLike(known);
      return tell(c.off ? `관심사에서 ${known} 항목을 뺐습니다.` : `관심사에 ${known} 항목을 넣었습니다.`);
    }
    if (c.type === 'where') {
      if (me) { locate(); return tell(`지금 위치는 ${sel?.mine ? $('place').textContent : Core.nearby(places, me, 200, 1)[0]?.p.name + ' 근처'}입니다.`.replace('undefined 근처', '지도에 표시한 곳')); }
      tell('위치를 찾습니다.');
      return locate();
    }
    if (c.type === 'recommend') return tell(lastRecs.length ? lastRecs.slice(0, 3).map((r, i) => `${i + 1}번, ${r.p.name}. ${r.todo}.`).join(' ') + ' 번호를 말하면 안내합니다.' : '먼저 내 위치를 찾거나 지도를 눌러 주세요.');
    if (c.type === 'pick') return lastRecs[c.n] ? ride(lastRecs[c.n].p) : tell('그 번호의 추천이 없습니다.');
    if (c.type === 'go') return sel?.place || lastRecs[0] ? ride(sel?.place || lastRecs[0].p) : tell('어디로 갈지 말해 주세요.');
    if (c.type === 'find') {
      const p = Core.find(places, from, c.q);
      return p ? offer(p, c.go) : tell(`지도에서 ‘${c.q}’ 관련 장소를 찾지 못했습니다.`);
    }
    tell('이렇게 말해 보세요. 가까운 카페 안내해 줘. 추천해 줘. 여기 어디야.');
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let hearing = null;
  $('mic').onclick = () => {
    if (!Recognition) return tell('이 브라우저는 음성 인식을 지원하지 않습니다. 옆 칸에 글로 입력해 주세요.');
    if (hearing) return hearing.stop();
    window.speechSynthesis?.cancel(); // 안내 음성을 알아듣지 않게
    const r = hearing = Object.assign(new Recognition(), { lang: 'ko-KR', interimResults: true });
    let text = '', error = '';
    r.onresult = e => { text = [...e.results].map(x => x[0].transcript).join(''); $('ask').value = text; };
    r.onerror = e => { error = e.error; };
    r.onend = () => {
      hearing = null;
      $('mic').ariaPressed = 'false'; $('mic').textContent = '말하기';
      $('ask').value = '';
      if (text) { $('reply').textContent = text; obey(text); }
      else if (error !== 'aborted') tell(/not-allowed|service/.test(error) ? '마이크 권한이 꺼져 있습니다. 브라우저 설정에서 허용하거나 글로 입력해 주세요.' : error === 'network' ? '음성 인식 서비스에 연결하지 못했습니다.' : '잘 듣지 못했습니다. 다시 눌러 말해 주세요.');
    };
    $('mic').ariaPressed = 'true'; $('mic').textContent = '듣는 중';
    try { r.start(); } catch { hearing = null; $('mic').ariaPressed = 'false'; $('mic').textContent = '말하기'; }
  };
  $('askForm').onsubmit = e => { e.preventDefault(); const t = $('ask').value.trim(); $('ask').value = ''; if (t) obey(t); };

  function locate() {
    if (!window.isSecureContext || !navigator.geolocation) return stopNav(), say('이 주소에서는 위치를 쓸 수 없습니다. https 주소로 열거나, 지도에서 원하는 곳을 누르세요.');
    if (me) select({ ...me, mine: true });
    else say('위치를 찾는 중…');
    if (watching !== null) { if (me) return; navigator.geolocation.clearWatch(watching); }
    watching = navigator.geolocation.watchPosition(onPosition, onPositionError, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }

  try {
    const s = JSON.parse(localStorage.getItem('nearby-likes') || '{}'), strings = a => Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
    likes = strings(s.likes); custom = strings(s.custom);
  } catch {}
  function drawLikes() {
    $('likes').replaceChildren(...[...Core.INTERESTS.map(i => i[0]), ...custom].map(name => el('button', {
      type: 'button', textContent: name, ariaPressed: String(likes.includes(name)), onclick: () => toggleLike(name),
    })));
  }
  function toggleLike(name) {
    if (likes.includes(name)) { likes = likes.filter(l => l !== name); custom = custom.filter(c => c !== name); } // 직접 넣은 것은 끄면 지운다
    else likes.push(name);
    try { localStorage.setItem('nearby-likes', JSON.stringify({ likes, custom })); } catch {}
    drawLikes();
    if (sel) render($('status').hidden || data.length > 0);
  }
  $('likeForm').onsubmit = e => {
    e.preventDefault();
    const name = $('likeText').value.trim();
    $('likeText').value = '';
    if (name && !likes.includes(name)) addLike(name);
  };
  function addLike(name) {
    if (!custom.includes(name) && !Core.INTERESTS.some(i => i[0] === name)) custom.push(name);
    toggleLike(name);
  }
  drawLikes();
  $('kinds').append(...[['', '전체'], ...Object.entries(Core.GROUPS)].map(([k, name]) => el('button', {
    type: 'button', textContent: name, ariaPressed: String(k === group),
    onclick: e => { group = k; for (const b of $('kinds').children) b.ariaPressed = String(b === e.currentTarget); render(true); },
  })));
  $('radius').onchange = () => select(sel, { pan: false });
  $('retry').onclick = () => select(sel, { pan: false });
  $('locate').onclick = locate;
  // 전에 허용한 적이 있으면 바로 찾는다. 처음이면 버튼을 누를 때만 권한을 묻는다.
  navigator.permissions?.query({ name: 'geolocation' }).then(s => { if (s.state === 'granted' && !sel) locate(); }, () => {});
}
