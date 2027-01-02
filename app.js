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
    map = new maplibregl.Map({ container: 'map', style: STYLE, pixelRatio: Math.min(window.devicePixelRatio || 1, 2), center: [126.9779, 37.5663], zoom: 16, pitch: 55, bearing: -15, maxPitch: 60, attributionControl: { compact: matchMedia('(max-width:799px)').matches, customAttribution: '장소 정보 © OpenStreetMap 기여자' } }); // 위치를 모를 때: 서울시청
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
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
      map.addLayer({ id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': '#0b5cff', 'fill-opacity': ['get', 'o'] } }, label);
      map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': '#0b5cff', 'line-width': 1.5 } }, label);
      // 건물은 위치를 알아볼 만큼만 옅게 둔다. 경로와 이정표가 항상 그 위에 그려진다.
      const solid = (id, source, color, extra = {}) => map.addLayer({ id, type: 'fill-extrusion', source, ...extra, paint: {
        'fill-extrusion-color': color, 'fill-extrusion-opacity': .8, 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      } }, label);
      if (vector) solid('solid', vector, '#f4f6f5', { 'source-layer': 'building', minzoom: 15, filter: ['!=', ['get', 'hide_3d'], true] });
      solid('picked', 'picked', '#0b5cff');
      RouteMap.init(map);
      repaint();
      ready = true;
      applyDim(); drawAreas(); drawRoute();
    });
    map.on('dragstart', () => { if (nav) { nav.follow = false; stopPreview(); } });
    map.on('click', e => {
      if (e.originalEvent.target !== map.getCanvas()) return; // 표식은 저마다 누르는 일이 따로 있다
      // 누르면 판을 치우고 바로가기를 보인다. 바로가기가 있을 때 다시 누르면 지도만 남는다.
      if (!$('pop').hidden) return closePop();
      const bare = document.body.classList.contains('mapping');
      if (!bare) { mapping(true); return dock(true); }
      if (nav || picking) {
        const hit = nav && ready && map.queryRenderedFeatures([[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]], { layers: ['r-warn'] })[0];
        if (hit) { dock(false); mapping(false); return Trip.open(hit.properties.id); }
        return dock($('dock').hidden);
      }
      // 건물을 누르면 그곳의 정보. 기울어진 화면에서 벽을 누르면 그 뒤쪽 땅의 좌표가 나오므로 건물의 위치를 쓴다.
      const hit = ready && !flat && map.getLayer('solid') ? map.queryRenderedFeatures(e.point, { layers: ['solid'] })[0] : null;
      if (!hit && !flat) return dock($('dock').hidden);
      mapping(false);
      const at = hit ? Core.middle(hit.geometry) : { lat: e.lngLat.lat, lon: e.lngLat.wrap().lng };
      select(at, { pan: false, shape: hit && { type: 'Feature', geometry: hit.geometry, properties: hit.properties } });
    });
  } catch (e) {
    console.error(e);
    map = null;
    $('dim').hidden = true;
    $('map').textContent = '이 브라우저에서는 지도를 그릴 수 없습니다. 내 위치와 추천 목록은 쓸 수 있습니다.';
  }
  // 바탕 지도의 색을 낮춰 경로, 이정표, 주의 구간이 먼저 보이게 한다. 밤 화면이면 지도도 어둡게.
  const DAY = { land: '#edf0f0', water: '#a8cbe8', park: '#cde4cd', use: '#e4e9ea', block: '#f3f5f8', edge: '#cdd3db', major: '#ffffff', minor: '#fafbfc', text: '#2a303a', halo: '#f6f7f9', solid: '#ffffff' };
  const NIGHT = { land: '#11141a', water: '#0a1a2c', park: '#141d1a', use: '#151920', block: '#1a1f27', edge: '#0c0f14', major: '#3b4451', minor: '#272e38', text: '#c3cad6', halo: '#0c0f14', solid: '#232a35' };
  const night = () => document.documentElement.style.colorScheme === 'dark';
  // 자동이면 휴대폰 설정이 아니라 지금 있는 곳의 해를 따른다. 위치를 모르면 서울.
  const sunNow = () => Core.sun(me || { lat: 37.5663, lon: 126.9779 }, Date.now());
  // 운전 중에도 읽히게 도로명과 지명 글자를 키운다.
  const SIZES = [[/^highway-name-major/, [12, 13, 15, 16, 17, 20]], [/^highway-name-minor/, [15, 13, 18, 17]], [/^label_(other|village)/, [9, 12, 14, 15, 17, 18]], [/^label_town/, [7, 13, 12, 17]]];
  function repaint() {
    if (!map?.getStyle()) return;
    const set = (id, k, v) => { try { map.setPaintProperty(id, k, v); } catch (e) { console.warn(id, e.message); } }, c = night() ? NIGHT : DAY;
    for (const { id, type, source } of map.getStyle().layers) {
      if (/^r-/.test(id)) continue;
      if (type === 'background') set(id, 'background-color', c.land);
      else if (type === 'raster' || /pattern|wetland/.test(id)) map.setLayoutProperty(id, 'visibility', 'none'); // 멀리 볼 때 깔리는 음영 그림
      else if (type === 'fill' && /^water/.test(id)) set(id, 'fill-color', c.water);
      else if (type === 'line' && /^waterway/.test(id)) set(id, 'line-color', c.water);
      else if (type === 'fill' && /park|wood|grass|pitch|track|cemetery|sand|ice/.test(id)) set(id, 'fill-color', c.park);
      else if (type === 'line' && /park/.test(id)) set(id, 'line-color', c.park);
      else if (type === 'fill' && /^land/.test(id)) set(id, 'fill-color', c.use);
      else if (type === 'fill' && id === 'building') { set(id, 'fill-color', c.block); set(id, 'fill-outline-color', c.edge); }
      else if (type === 'fill' && source !== 'areas') set(id, 'fill-color', c.use);
      else if (type === 'line' && /^(road|bridge|tunnel|aeroway)/.test(id)) set(id, 'line-color', /casing/.test(id) ? c.edge : /rail/.test(id) ? c.edge : /motorway|trunk|primary/.test(id) ? c.major : c.minor);
      else if (type === 'line' && /^boundary/.test(id)) set(id, 'line-color', c.edge);
      else if (type === 'symbol' && !/shield/.test(id)) { set(id, 'text-color', c.text); set(id, 'text-halo-color', c.halo); set(id, 'text-halo-width', 1.6); const size = SIZES.find(x => x[0].test(id)); if (size) map.setLayoutProperty(id, 'text-size', ['interpolate', ['linear'], ['zoom'], ...size[1]]); }
    }
    if (map.getLayer('solid')) set('solid', 'fill-extrusion-color', c.solid);
    sunlight();
    RouteMap.theme(map, night());
  }
  // 하늘색과 건물에 드는 빛. 낮에는 실제 해의 방향에서 비추고, 해 뜰 무렵과 질 무렵에는 노을빛이 돈다.
  function sunlight() {
    const s = sunNow(), dark = night(), glow = s.alt > -6 && s.alt < 8;
    map.setSky({ 'sky-horizon-blend': dark ? .7 : .8, 'atmosphere-blend': 0, ...(dark ? { 'sky-color': '#05070b', 'horizon-color': glow ? '#3a2c33' : '#1a2230' } : glow ? { 'sky-color': '#8fa9cf', 'horizon-color': '#f6cfae' } : { 'sky-color': '#7fb2e8', 'horizon-color': '#e8f1fa' }) });
    map.setLight(dark || s.alt <= 0 ? { anchor: 'viewport', position: [1.15, 210, 30], color: '#ffffff', intensity: dark ? .15 : .25 } : { anchor: 'map', position: [1.3, s.dir, 40], color: glow ? '#fff0e0' : '#ffffff', intensity: .3 });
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
    for (const [url, wait] of [[OVERPASS[0], 0], [OVERPASS[1], 0], [OVERPASS[0], 4000], [OVERPASS[0], 10000]]) {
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
    $('act').hidden = !!sel.mine;
    if (!nav && !sel.mine) setTab('near');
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
    $('nearCount').textContent = near.length ? near.length + '곳' : '';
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

  // 지금 속도. 위치가 8초 넘게 안 오면(터널 등) 옛 값을 보여 주지 않는다.
  let quiet = 0;
  const fast = {}, trek = {}; // 과속 안내와 연속 운전 시간
  const limitNow = () => nav?.live && nav.route && !nav.off ? Trip.limit(nav.along) : null;
  function drawSpeed() {
    clearTimeout(quiet);
    const on = nav?.live && nav.mode === 'car', fresh = me?.known && Date.now() - me.t < 8000;
    $('speed').hidden = !on || !fresh; // 모르는 속도로 지도를 가리지 않는다
    if (!on) return;
    const v = fresh ? me.speed * 3.6 : null, limit = limitNow(), { over, warn } = TripCore.speeding(fast, v, limit, Date.now(), mine.chatty ? 60000 : 180000);
    $('kmh').textContent = fresh ? Math.round(v) : '–';
    $('limit').hidden = limit == null;
    $('limit').textContent = limit ?? '';
    $('speed').classList.toggle('over', over);
    $('over').hidden = !over;
    if (warn) tell(mine.chatty ? `제한속도 ${limit}킬로미터 구간입니다. 속도를 줄여 주세요.` : `제한속도 ${limit}킬로미터입니다.`, true);
    if (fresh) quiet = setTimeout(drawSpeed, 8100);
  }
  function onPosition(pos) {
    const first = !me;
    waiting.splice(0).forEach(f => setTimeout(f));
    const last = me, t = Date.now();
    me = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, t };
    const v = Core.speedOf(pos.coords.speed, last, me);
    const tired = nav?.live && nav.mode === 'car' && Core.driving(trek, v > 1.5, t);
    me.known = v !== null;
    const c = pos.coords.heading; // 가는 방향. 멈추면 마지막 방향을 유지한다
    me.dir = Number.isFinite(c) && v > 1 ? c : last && Core.distance(last, me) > Math.max(6, me.acc / 2) ? Core.bearing(last, me) : last?.dir ?? null;
    me.speed = v ?? (last && t - last.t < 10000 ? last.speed : 0);
    if (map) { if (meDot) meDot.setLngLat([me.lon, me.lat]); else meDot = pin(me, el('div', { className: 'me' })).setRotationAlignment('map').setPitchAlignment('map'); }
    if (nav) { drawAreas(); navMove(); drawSpeed(); if (tired && nav?.route) tell(`쉬지 않고 ${mins(trek.sum / 1000)} 운전했습니다. ${Trip.restText(nav.along) || '안전한 곳에서'} 쉬어 가세요.`, true); return; }
    if (first) {
      dress(); // 이제 위치를 아니 그곳의 해에 맞춘다
      if (!sel?.place) select({ ...me, mine: true });
    } else {
      drawAreas();
      if (sel?.mine && Core.distance(sel, me) > MOVE_M) select({ ...me, mine: true });
    }
  }
  function onPositionError(e) {
    if (e.code === 1) { navigator.geolocation.clearWatch(watching); watching = null; }
    if (me) return; // 이미 위치를 아는 상태의 일시적 오류
    if (nav) { // 목적지는 그대로 두고 출발지만 묻는다
      const { to, mode } = nav;
      stopNav(); setTab('trip'); sheet(true);
      $('tripTo').value = to.name; $('tripFrom').value = '';
      document.querySelector(`#tripForm [value=${mode}]`).checked = true;
      $('tripFrom').focus();
      tell('현재 위치를 알 수 없습니다. 출발지를 적어 주세요.');
    }
    say(e.code === 1
      ? '위치 권한이 꺼져 있습니다. 브라우저의 사이트 설정에서 위치를 허용한 뒤 다시 누르거나, 지도에서 원하는 곳을 누르세요.'
      : '위치를 찾지 못했습니다. 기기의 위치 기능을 확인하거나, 지도에서 원하는 곳을 누르세요.');
  }
  // ── 길 안내 ──
  // 나에게 맞춘 설정과 기록. 이 기기의 브라우저에만 둔다.
  const BASE = ['집', '회사'];
  const LOUD = [.15, .3, .5, .75, 1];
  const MINE = 'nearby-me', fresh = () => ({ beginner: false, focus: [], trouble: [], recent: [], voice: '', rate: 1, volume: .5, skip: false, chatty: false, always: false, noOffer: false, cast: 1, places: {}, theme: '' });
  let mine = fresh();
  try {
    const s = JSON.parse(localStorage.getItem(MINE) || '{}'), spots = a => (Array.isArray(a) ? a : []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
    if (s.cast !== 1 && s.voice === 'ai:0') s.voice = 'ai:3'; // 저절로 골라졌던 옛 기본 목소리만 새 기본으로
    mine = { cast: 1, beginner: s.beginner === true, chatty: s.chatty === true, always: s.always === true, noOffer: s.noOffer === true, focus: (Array.isArray(s.focus) ? s.focus : []).filter(x => typeof x === 'string'), trouble: spots(s.trouble), recent: spots(s.recent).filter(p => typeof p.name === 'string'), voice: typeof s.voice === 'string' ? s.voice : '', rate: [.9, 1, 1.15].includes(s.rate) ? s.rate : 1, volume: LOUD.includes(s.volume) ? s.volume : .5, skip: s.skip === true, theme: ['light', 'dark'].includes(s.theme) ? s.theme : '', places: Object.fromEntries(BASE.flatMap(n => spots([s.places?.[n]]).map(p => [n, { name: n, lat: p.lat, lon: p.lon, at: String(p.at || '') }]))) };
  } catch {}
  const keep = () => { try { localStorage.setItem(MINE, JSON.stringify(mine)); } catch {} };
  function remember(p) {
    if (BASE.includes(p.name)) return; // 집과 회사는 단추가 따로 있다
    mine.recent = [{ name: p.name, lat: p.lat, lon: p.lon }, ...mine.recent.filter(r => r.name !== p.name)].slice(0, 6); keep(); drawMine(); }
  function stumble(p) {
    const old = mine.trouble.find(t => Core.distance(t, p) < 60);
    if (old) old.n++; else mine.trouble = [...mine.trouble, { lat: p.lat, lon: p.lon, n: 1 }].slice(-60);
    keep(); drawMine();
  }
  function drawMine() {
    const chip = (text, on, onclick) => el('button', { type: 'button', textContent: text, ariaPressed: String(on), onclick });
    for (const f of document.querySelectorAll('.spot')) { const p = mine.places[f.dataset.name]; f.querySelector('small').textContent = p ? p.at || '등록됨' : '아직 없음'; f.querySelector('.drop').hidden = !p; }
    $('recent').hidden = false;
    $('recent').replaceChildren(...BASE.map(n => el('button', { type: 'button', className: mine.places[n] ? 'base' : 'base none', textContent: mine.places[n] ? n : n + ' 등록', onclick: () => goBase(n) })), ...mine.recent.map(r => el('button', { type: 'button', textContent: r.name, onclick: () => startNav(r, { mode: new FormData($('tripForm')).get('mode'), live: mine.skip }) })));
    $('focus').replaceChildren(chip('초보 운전', mine.beginner, () => { mine.beginner = !mine.beginner; keep(); drawMine(); }), chip('브리핑 없이 바로 안내', mine.skip, () => { mine.skip = !mine.skip; keep(); drawMine(); }), chip('자세히 말하기', mine.chatty, () => { mine.chatty = !mine.chatty; news = null; keep(); drawMine(); getReady(); }), ...Trip.FOCUS.map(f => chip(f, mine.focus.includes(f), () => { mine.focus = mine.focus.includes(f) ? mine.focus.filter(x => x !== f) : [...mine.focus, f]; keep(); drawMine(); })));
    $('mineNow').textContent = [mine.beginner && '초보 운전', mine.skip && '바로 안내', ...mine.focus].filter(Boolean).join(', ') || '고르면 먼저 알려 드립니다';
    $('forget').textContent = `내 기록 지우기 (목적지 ${mine.recent.length}, 벗어난 곳 ${mine.trouble.length})`;
  }
  function goBase(name) {
    const p = mine.places[name];
    if (p) return startNav(p, { mode: new FormData($('tripForm')).get('mode'), live: mine.skip || !!nav?.live });
    if (nav?.live) return tell(`${name} 위치가 아직 없습니다. 차를 세운 뒤 등록해 주세요.`);
    setTab('trip'); sheet(true);
    $('mineBox').open = true;
    const f = document.querySelector(`.spot[data-name="${name}"]`);
    f.scrollIntoView({ block: 'center' }); f.querySelector('input').focus({ preventScroll: true });
    tell(`${name} 주소를 적거나 ‘지금 위치로’를 눌러 등록하세요.`);
  }
  async function markHere(name) {
    if (!me) { const got = new Promise(r => waiting.push(r)); locate(); await got; }
    if (!me) return;
    const a = await loadAddress(me, new AbortController().signal).catch(() => null);
    markBase(name, me, [a?.area, a?.road].filter(Boolean).join(' ') || '지금 위치');
  }
  function markBase(name, p, at) { mine.places[name] = { name, lat: p.lat, lon: p.lon, at }; keep(); drawMine(); tell(`${name} 위치를 등록했습니다. ${at}.`); }
  function drawVoices() {
    const list = Core.voices(window.speechSynthesis?.getVoices() || []), opt = (value, textContent) => el('option', { value, textContent, selected: value === mine.voice });
    const own = natural.state === 'ready' ? [Object.assign(el('optgroup', { label: '자연스러운 목소리' }), {})] : [];
    own[0]?.append(...natural.NAMES.map((n, i) => opt('ai:' + i, n)).sort((a, b) => (b.value === 'ai:' + natural.BEST) - (a.value === 'ai:' + natural.BEST)));
    const phone = (list.length ? list : [{ voiceURI: '', name: '기기 기본 목소리' }]).map((v, i) => opt(v.voiceURI, v.name + (i || !list.length || own.length ? '' : ' (추천)')));
    $('voice').replaceChildren(...own, ...(own.length ? [Object.assign(el('optgroup', { label: '기기 목소리' }))] : phone));
    if (own.length) $('voice').lastChild.append(...phone);
  }
  // 자연스러운 목소리: 받기 단추와 지금 상태
  function drawNatural({ state, part, able, done, total }) {
    $('naturalRow').hidden = !able;
    $('getVoice').hidden = state === 'ready'; $('getVoice').disabled = state === 'getting'; $('dropVoice').hidden = state !== 'ready' && state !== 'weak';
    $('getVoice').textContent = state === 'getting' ? `받는 중 ${Math.round(part * 100)}%` : state === 'weak' ? '다시 해 보기' : state === 'broken' ? '이어서 받기' : '자연스러운 목소리 받기 (약 150MB)';
    $('voiceState').textContent = state === 'getting' ? '이 화면을 켜 두세요.' : state === 'broken' ? '받다가 끊겼습니다. 받은 곳부터 이어서 받습니다.' : state === 'weak' ? '이 기기에서 만들기가 벅차 기기 목소리로 안내합니다.' : state === 'ready' ? (total ? `안내 문장 준비 ${done}/${total}` : '') : '처음 한 번만 받습니다. 와이파이를 권합니다.';
    $('offer').hidden = !able || mine.noOffer || state === 'ready' || state === 'weak';
    $('offerVoice').textContent = state === 'getting' ? `목소리 받는 중 ${Math.round(part * 100)}%` : state === 'broken' ? '목소리 이어서 받기' : '사람 같은 목소리 받기'; $('offerVoice').disabled = $('offerNo').hidden = state === 'getting';
    const was = drawNatural.was;
    if (was === state) return;
    drawNatural.was = state; // 먼저 적어 둔다. 아래에서 부르는 일이 다시 여기로 온다
    if (was === 'getting' && state === 'ready') { mine.voice = 'ai:' + natural.BEST; keep(); show('자연스러운 목소리로 바꿨습니다.'); speak('자연스러운 목소리로 바꿨습니다.', false, 15000); getReady(); }
    drawVoices();
  }
  let nav = null, flight = 0, wake = null, hush = 0;
  function setTab(name) {
    document.body.dataset.tab = name;
    for (const [tab, pane] of [['toNear', 'near-pane'], ['toTrip', 'trip-pane']]) { const on = pane.startsWith(name); $(tab).ariaSelected = String(on); $(pane).hidden = !on; }
  }
  // 메뉴판. 기본은 접혀 있고, 손잡이에는 펼치면 무엇이 있는지 한 줄로 적는다.
  const opened = () => document.body.dataset.sheet === 'open';
  function sheet(open) {
    document.body.dataset.sheet = open ? 'open' : '';
    $('more').ariaExpanded = String(open);
    document.querySelector('main').scrollTop = 0;
    label();
    if (!open && nav?.route && !nav.choices && !picking) mapping(true); // 경로가 있으면 판을 접은 모습은 지도다
  }
  // 지금 지나는 동네. 공용 주소 서버라 꽤 움직였을 때만 드물게 묻고, 오래된 이름은 숨긴다.
  let town = null, townAsk = 0;
  async function findTown() {
    if (!nav?.live || !me) return;
    const moved = town ? Core.distance(town, me) : Infinity, fast = (me.speed || 0) > 17;
    if (moved > (fast ? 3000 : 1200)) showTown('');
    if (moved < (fast ? 1500 : 500) || Date.now() < townAsk) return;
    townAsk = Date.now() + 20000;
    const at = { lat: me.lat, lon: me.lon };
    try {
      const j = await getJSON(`${NOMINATIM}?format=jsonv2&zoom=16&accept-language=ko&lat=${at.lat.toFixed(4)}&lon=${at.lon.toFixed(4)}`, {}, 10000, new AbortController().signal);
      const first = !town, name = Core.townOf(j.address);
      town = at; showTown(name);
      // 출발한 동네는 말하지 않고, 경계를 오가며 같은 이름을 되풀이하지 않는다.
      if (name && name !== lastTown) { if (!first && !(Date.now() - said.get(name) < 300000)) news = { name, from: lastTown, at: Date.now() }; lastTown = name; if (first) said.set(name, Date.now()); }
    } catch { townAsk = Date.now() + 60000; }
  }
  // 동네가 바뀌면 말로 알린다. 회전이 가깝거나 다른 말을 하는 중이면 기다리고, 늦어지면 그냥 넘긴다.
  let news = null, lastTown = '';
  const said = new Map();
  function sayTown(ahead) {
    if (!news) return;
    if (!mine.chatty || Date.now() - news.at > 30000) { news = null; return; }
    if (ahead < Math.max(250, (me?.speed || 0) * 18) || line.busy() || $('mic').ariaPressed === 'true' || document.body.classList.contains('touring')) return;
    const [big, small] = news.name.split(' ');
    speak(`이제 ${small && news.from.split(' ')[0] === big ? small : news.name}입니다.`, true, 9000);
    said.set(news.name, Date.now()); news = null;
  }
  const showTown = name => { if ($('town').textContent !== name) $('town').textContent = name; const hide = !name || !nav?.live || opened(); if ($('town').hidden !== hide) $('town').hidden = hide; }; // 달라질 때만 바꾼다(판을 감시하는 label과 서로 부르지 않게)
  function label() {
    showTown($('town').textContent);
    const n = $('briefList').querySelectorAll('details').length, wait = !$('status').hidden && $('status').textContent;
    const text = opened() ? '지도 보기' : nav ? (nav.live ? (nav.route && Core.roadAt(nav.route, nav.along)) || '남은 길 자세히' : n ? `주의할 곳 ${n}곳 보기` : '경로 자세히 보기')
      : document.body.dataset.tab === 'near' && !$('retry').hidden ? '주변 정보를 받지 못했습니다. 눌러서 다시 받기'
      : document.body.dataset.tab === 'near' ? ($('recs').children.length && !$('recBox').hidden ? `${$('place').textContent} 추천 ${$('recs').children.length}곳` : wait || '메뉴') : '출발지 바꾸기, 주변 추천, 설정';
    if ($('moreText').textContent !== text) $('moreText').textContent = text;
  }
  $('more').onclick = () => { if (Date.now() - slid < 400) return; if (!opened() && !nav && document.body.dataset.tab === 'near' && !$('retry').hidden) return $('retry').click(); sheet(!opened()); };
  // 손잡이를 위로 밀면 펴지고 아래로 밀면 접힌다.
  let grab = null;
  $('more').addEventListener('pointerdown', e => { grab = e.clientY; $('more').setPointerCapture(e.pointerId); });
  let slid = 0;
  $('more').addEventListener('pointerup', e => { const d = grab === null ? 0 : e.clientY - grab; grab = null; if (Math.abs(d) > 24) { slid = Date.now(); sheet(d < 0); } });
  new MutationObserver(label).observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  $('toNear').onclick = () => setTab('near');
  $('toTrip').onclick = () => setTab('trip');
  // plan: 출발 전 살펴보기, live: 안내 중. 단계에 맞는 단추만 보인다.
  // 지도만 보기. 경로가 있으면 이것이 기본이다: 출발 전에는 시작 단추만, 안내 중에는 다음 회전만 남긴다.
  let hint = 0, calm = 0, hints = 0;
  function mapping(on) {
    clearTimeout(calm);
    if (!on && nav?.live && nav.route) calm = setTimeout(rest, 12000); // 안내 중에 펼친 판은 건드리지 않으면 저절로 접힌다
    if (document.body.classList.contains('mapping') === on) return;
    document.body.classList.toggle('mapping', on);
    if (!on) dock(false);
    if (on) { document.activeElement?.blur?.(); sheet(false); document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); }
    clearTimeout(hint); $('hint').hidden = !on || !!nav && hints++ > 2;
    $('hint').textContent = nav ? '지도를 누르면 메뉴가 나옵니다' : '건물을 누르면 그곳의 정보가 나옵니다';
    if (on) hint = setTimeout(() => { $('hint').hidden = true; }, 3000);
    cover();
  }
  // ── 바로가기: 지도를 누르면 어느 화면에서나 같은 자리에 나오는 한 줄. 지금 하는 일에 맞는 것만 보인다 ──
  const ICON = { go: 'M4 20 20 12 4 4l3 8zM7 12h6', near: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.500C5 14.8 12 21 12 21zM12 7v5M9.5 9.500h5', mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.500V21', set: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', list: 'M12 4 21 19H3zM12 10v4M12 16.500v.5', again: 'M6 20v-7a4 4 0 0 1 4-4h9M15 5l4 4-4 4M6 4v3', share: 'M12 15V4M8 7.5 12 4l4 3.500M5 12v8h14v-8', swap: 'M7 4v15M4 16l3 3 3-3M17 20V5M14 8l3-3 3 3', fuel: 'M5 20V5h8v15M4 20h10M5 10h8M13 9h3v7a1.8 1.8 0 0 0 3.600 0V9L17 6.5', stop: 'M6 6l12 12M18 6 6 18', park: 'M4 4h16v16H4zM9.5 17V7.5h3.2a2.9 2.9 0 0 1 0 5.8H9.5', eta: 'M12 21a8.5 8.5 0 1 1 8.5-8.5M12 7.5v5l3.2 2M15 19h7M19 16l3 3-3 3' };
  const unfold = id => { mapping(false); sheet(true); setTimeout(() => $(id).scrollIntoView({ block: 'start' }), 60); };
  const DO = {
    go: ['길 찾기', () => { mapping(false); setTab('trip'); sheet(false); $('ask').focus(); }],
    near: ['주변', () => { mapping(false); setTab('near'); sheet(true); if (!sel) locate(); }],
    mic: ['말하기', () => $('mic').click()],
    set: ['설정', () => { if (!nav) setTab('trip'); $('about').open = true; unfold('about'); }],
    list: ['주의할 곳', () => unfold(nav?.live ? 'ahead' : 'brief')],
    again: ['다른 길', () => reset()],
    share: ['공유', () => share()],
    swap: ['걷기로', () => $('swap').click()],
    park: ['주차장', () => parks()],
    eta: ['도착 알림', () => arriving()],
    fuel: ['주유소', () => obey('근처 주유소 있어')],
    stop: ['안내 종료', () => pause()],
  };
  function dock(on) {
    clearTimeout(calm);
    if (on) {
      const here = nav ? '' : document.body.dataset.tab === 'near' ? 'near' : 'go';
      $('dock').replaceChildren(...(picking ? ['mic'] : nav?.live ? ['mic', 'list', 'again', nav.mode === 'car' && nav.route?.total - nav.along < 5000 ? 'park' : 'fuel', 'eta', 'stop'] : nav?.route ? ['list', 'again', ...(nav.mode === 'car' ? ['park'] : []), 'eta', 'share', 'swap', ...(nav.mode === 'car' ? [] : ['set'])] : ['go', 'near', 'mic', 'set']).map(k => {
        const b = el('button', { type: 'button', onclick: () => { if (k !== 'mic') dock(false); DO[k][1](); } }), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', ICON[k]); svg.append(path);
        b.dataset.do = k; if (k === here) b.setAttribute('aria-current', 'true');
        b.append(svg, el('span', { textContent: k === 'mic' ? $('mic').textContent : k === 'swap' && nav.mode === 'walk' ? '자동차로' : DO[k][0] })); return b;
      }));
      $('hint').hidden = true;
      if (nav?.live) calm = setTimeout(rest, 12000);
    }
    $('dock').hidden = !on; document.body.classList.toggle('docked', on);
    cover();
    if (on && nav?.route && !nav.live && !document.body.classList.contains('touring')) Trip.fit(nav.route);
  }
  new MutationObserver(() => { const b = $('dock').querySelector('[data-do=mic]'); if (b) { b.lastChild.textContent = $('mic').textContent; b.ariaPressed = $('mic').ariaPressed; } }).observe($('mic'), { attributes: true, attributeFilter: ['aria-pressed'] });
  function rest() {
    if (!nav?.live || !nav.route) return;
    if (picking || nav.choices || opened() || !$('card').hidden || !$('shareBox').hidden || !$('pop').hidden || $('mic').ariaPressed === 'true') calm = setTimeout(rest, 6000); else { mapping(true); dock(false); }
  }
  document.querySelector('main').addEventListener('pointerdown', () => { if (nav?.live && !document.body.classList.contains('mapping')) { clearTimeout(calm); calm = setTimeout(rest, 12000); } });
  // 카드나 고를 것이 나오면 판을 보이고, 닫히면 다시 지도로 돌아간다
  for (const id of ['card', 'shareBox', 'routes']) new MutationObserver(() => { if (!$(id).hidden) mapping(false); else if (nav?.route && !picking && ['card', 'shareBox', 'routes'].every(k => $(k).hidden)) mapping(true); }).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  function stage(name) {
    dock(false); mapping(!!(name && nav?.route));
    document.body.classList.remove('whole');
    $('shareBox').hidden = true; closePop();
    document.body.dataset.nav = name;
    scout.allow(name === 'live' && nav?.mode === 'walk'); // 운전 중에는 쓰지 않는다
    drawSpeed();
    $('go').hidden = name !== 'plan';
    $('follow').hidden = name !== 'live' || !map;
    $('stop').hidden = name !== 'live';
    if (name !== 'live') { town = news = null; lastTown = ''; said.clear(); $('town').textContent = ''; }
    $('go').textContent = name === 'plan' && nav?.along > 50 ? '이어서 안내' : '안내 시작';
    $('swap').hidden = name !== 'plan';
    $('again').hidden = !name;
    $('again').textContent = name === 'plan' ? '다른 길' : '경로 재설정';
    if (ready) { // 경로를 볼 때는 가게 표시와 건물을 줄인다
      for (const l of map.getStyle().layers) if (/^poi_/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', name ? 'none' : 'visible');
      if (map.getLayer('solid')) map.setPaintProperty('solid', 'fill-extrusion-opacity', name ? .45 : .8);
      map.setPaintProperty('picked', 'fill-extrusion-opacity', name ? 0 : .8);
    }
    if (name) sheet(false);
    label();
  }
  const waiting = [];
  const meters = m => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)}미터` : `${(m / 1000).toFixed(1)}킬로미터`;
  const mins = s => { const m = Math.max(1, Math.round(s / 60)), h = Math.floor(m / 60); return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; };
  // 한 문장씩 나눠 말해 문장 사이에 숨을 두고, 묻거나 경고하는 문장은 조금 천천히 말한다.
  const voice = () => { const list = Core.voices(window.speechSynthesis?.getVoices() || []); return list.find(v => v.voiceURI === mine.voice) || list[0]; };
  const utter = text => (Core.spoken(text).match(/[^.!?]+(?:\.\d[^.!?]*)*[.!?]*/g) || [text]).map(t => t.trim()).filter(Boolean).map(t => Object.assign(new SpeechSynthesisUtterance(t), { lang: 'ko-KR', voice: voice() || null, rate: (/조심|살피|확인|주의|경고|사고/.test(t) ? .93 : 1) * mine.rate, volume: mine.volume, pitch: 1 }));
  const natural = NaturalVoice.Natural({ native: window.speechSynthesis || { speaking: false, cancel() {}, speak: u => setTimeout(() => u.onend?.(), 50) }, picked: () => /^ai:\d$/.test(mine.voice) ? +mine.voice.slice(3) : -1, onState: s => drawNatural(s) });
  const line = VoiceLine(natural);
  // 급한 말인데 만들어 둔 것이 없으면 통째로 기기 목소리로. 한 안내 안에서 목소리가 섞이지 않게 묶는다.
  function voiced(text, urgent, patience, by) {
    const list = utter(text), group = {};
    if (!natural.ready()) return list;
    const device = urgent && !list.every(u => natural.has(u.text, u.rate));
    return list.map(u => Object.assign(u, { patience, group, device, by }));
  }
  // 이 길에서 할 말을 미리 만들어 둔다. 안내 중에는 가까운 것부터.
  function getReady() {
    if (!natural.ready()) return;
    const r = nav?.route, live = nav?.live, at = live ? nav.along : 0, lead = r && turnLead(live ? undefined : 0), far = lead === 300 ? 500 : 300;
    const steps = r ? r.steps.slice(1, -1).filter(s => s.at > at) : [];
    // 앞 회전과 가까우면 '곧'으로 말하게 된다
    const turns = steps.map((s, i) => [s.at, turnText(s, i || live ? s.at - (steps[i - 1]?.at ?? at) : s.at, lead)]);
    if (nav?.mode === 'car') for (const s of steps) if (s.early) turns.push([s.at - 500, earlyText(s, live ? earlyLead() : 600)]);
    const says = r ? Trip.script(at, live) : [], order = live ? [...turns, ...says].sort((a, b) => a[0] - b[0]) : [...says, ...turns];
    const spare = nav?.mode === 'car' ? steps.slice(0, 4).flatMap(s => [turnText(s, far, far), turnText(s, 0, lead)]) : []; // 속도가 달라지거나 늦게 알릴 때
    const texts = [...order.slice(0, 8).map(x => x[1]), ...spare, ...order.slice(8).map(x => x[1]), ...(r ? [`${nav.to.name} 근처에 도착했습니다.`] : [])];
    natural.prepare(texts.flatMap(t => utter(t)).map(u => [u.text, u.rate]));
  }
  setInterval(() => { if (nav?.route) getReady(); }, 30000);
  function speak(text, queue = false, patience = 6000) {
    if (!sound) return;
    line.say(voiced(text, queue === 'first', patience, queue && nav?.live ? Date.now() + 12000 : undefined), { cut: !queue, urgent: queue === 'first' }); // queue: 앞 안내를 끊지 않고 이어서, 'first'면 지금 문장 다음에 바로
  }
  const show = text => { clearTimeout(hush); $('reply').textContent = text; $('reply').hidden = !text; hush = setTimeout(() => { $('reply').hidden = true; }, 15000); };
  const tell = (text, queue) => { show(text); if (text) speak(text, queue); };
  // 앞 살피기: 지금 문장만 마치고 바로 말하되, 2.5초 안에 못 하면 이미 지나친 말이라 버린다
  const scout = Scout.Scout({ $, tell, speed: () => me?.known && Date.now() - me.t < 8000 ? me.speed : null, warn(text, coming) {
    if (coming) navigator.vibrate?.([200, 100, 200]);
    if (sound) line.say(voiced(text, true, 0, Date.now() + 2500), { urgent: true });
  } });
  // 몰라도 되는 말은 화면에만 잠깐 보인다. ‘자세히 말하기’를 켰을 때만 소리로도 말한다.
  const mention = (text, queue) => { show(text); if (mine.chatty) speak(text, queue); else hush = (clearTimeout(hush), setTimeout(() => show(''), 5000)); };
  // 경로 전체를 줄인 띠: 지나온 길, 주의 구간, 휴게소, 지금 위치
  function strip(box, now, done) {
    const r = nav?.route, pct = m => Math.max(0, Math.min(100, m / r.total * 100)) + '%', part = (className, from, to) => { const i = el('i', { className }); i.style.left = pct(from); if (to != null) i.style.width = pct(to - from); return i; };
    box.hidden = !r;
    if (r) box.replaceChildren(part('done', 0, done), ...RouteMap.spans(Trip.items(), nav.mode, r.total).map(s => part('w' + s.level, s.from, s.to)), ...Trip.rests().filter(x => x.full).map(x => part('rest', x.along)), part('now', now));
  }
  // 오른쪽 위의 작은 전체 경로. 지금 위치(브리핑 중에는 설명하는 곳)를 점으로 찍는다.
  let mini = null;
  function drawMini(along) {
    const r = nav?.route;
    $('mini').hidden = !r;
    if (!r) { mini = null; return; }
    if (mini?.route !== r) {
      const k = Math.cos(r.pts[0].lat * Math.PI / 180), step = Math.max(1, Math.floor(r.pts.length / 160)), pts = r.pts.filter((_, i) => i % step === 0 || i === r.pts.length - 1).map(p => [p.lon * k, -p.lat]);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, z = 72 / (Math.max(w, h) || 1);
      const at = (x, y) => [(x - x0) * z + 8 + (72 - w * z) / 2, (y - y0) * z + 8 + (72 - h * z) / 2];
      mini = { route: r, at: p => at(p.lon * k, -p.lat) };
      $('miniLine').setAttribute('points', pts.map(p => at(...p).map(n => n.toFixed(1)).join()).join(' '));
      const end = mini.at(r.pts[r.pts.length - 1]); $('miniEnd').setAttribute('cx', end[0]); $('miniEnd').setAttribute('cy', end[1]);
    }
    const p = mini.at(Core.pointAt(r, along || 0)); $('miniNow').setAttribute('cx', p[0]); $('miniNow').setAttribute('cy', p[1]);
  }
  const drawStrip = () => { strip($('strip'), nav?.along, nav?.live ? nav.along : 0); drawMini(nav?.live ? nav.along : 0); };
  // 브리핑 중에는 건물을 또렷하게 세운다. along이 null이면 브리핑이 끝난 것.
  function onTour(along) {
    const on = along != null;
    document.body.classList.toggle('touring', on);
    drawMini(on ? along : nav?.live ? nav.along : 0);
    if (on) { if (flat) setDim(false); strip($('tourStrip'), along, along); }
    if (ready && map.getLayer('solid')) map.setPaintProperty('solid', 'fill-extrusion-opacity', on ? .92 : nav ? .45 : .8);
  }
  function drawRoute() {
    drawStrip();
    if (!ready) return;
    if (nav) nav.rests = Trip.rests();
    RouteMap.draw(map, TripCore, Core, nav, nav ? Trip.items() : [], nav?.live ? nav.along : 0);
  }
  async function getRoutes(from, to, mode, signal, { alts = 0, dir = null } = {}) {
    const at = p => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`, url = `${ROUTER[mode]}${at(from)};${at(to)}?overview=full&geometries=geojson&steps=true${alts ? '&alternatives=' + alts : ''}`;
    // 달리는 중에는 가던 방향으로 출발하는 길을 먼저 찾는다(갑작스러운 유턴 방지).
    if (Number.isFinite(dir)) try { return Core.toRoutes(await getJSON(`${url}&bearings=${Math.round(dir) % 360},60;`, {}, 15000, signal)); } catch (e) { if (signal.aborted) throw e; }
    const list = Core.toRoutes(await getJSON(url, {}, 15000, signal));
    if (!list.length) throw new Error('경로 없음');
    return list;
  }
  const getRoute = async (...a) => (await getRoutes(...a))[0];
  const heading = () => nav?.live && nav.mode === 'car' && me?.speed > 3 ? me.dir : null;
  // live가 false면 살펴보기만 하고, '안내 시작'을 누르면 현재 위치를 따라간다.
  async function startNav(to, { mode = 'car', from = null, live = true, then = null, promised = 0 } = {}) {
    closePicks(); asking++; going = false;
    stopNav();
    if (!then) remember(to); // 주차장은 지난 목적지에 남기지 않는다
    const mine = nav = { then, promised, to, from, mode, live, route: null, ctrl: new AbortController(), along: 0, spoken: -1, off: 0, follow: true, rerouted: 0 };
    $('kakao').href = Core.carLinks(to).kakao;
    $('guide').hidden = false;
    $('guideStep').textContent = `${to.name} 길을 찾는 중…`;
    $('guideLeft').textContent = '';
    $('turn').replaceChildren(); $('guideNext').textContent = ''; $('lanes').replaceChildren();
    $('swap').textContent = mode === 'car' ? '걷기로' : '자동차로';
    setTab('trip');
    stage(live ? 'live' : 'plan');
    $('preview').hidden = $('go').hidden = true;
    document.querySelector('main').scrollTop = 0;
    mention(`${to.name} 길을 찾습니다.`);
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
    $('preview').hidden = !map;
    if (flat) setDim(false);
    drawRoute();
    $('go').hidden = live;
    Trip.load(mine);
    mapping(true); // 지도가 먼저다. 나머지는 지도를 누르면 나온다
    if (!live) show(''); // 같은 내용이 판에 있으니 말로만 알리고 지도를 가리지 않는다
    if (live || mine.chatty) (live ? tell : speak)(`${to.name}까지 ${mode === 'car' ? '차로' : '걸어서'} ${meters(mine.route.total)}, 약 ${mins(mine.route.duration)}입니다. ${live ? mine.route.steps[0].text + '.' : '출발 전 브리핑을 들어 보세요.'}`);
    navigator.wakeLock?.request('screen').then(w => { if (nav === mine) wake = w; else w.release(); }, () => {});
    if (live) return navMove();
    mine.follow = false;
    $('guideStep').textContent = `${to.name}까지`;
    $('guideLeft').textContent = `${mode === 'car' ? '차로' : '걸어서'} ${meters(mine.route.total)}, 약 ${mins(mine.route.duration)}`;
    Trip.fit(mine.route);
  }
  function stopNav() {
    closeChoices();
    stopPreview();
    Trip.clear();
    nav?.ctrl.abort();
    wake?.release(); wake = null;
    nav = null;
    meDot?.setRotation(0);
    $('guide').hidden = true;
    stage('');
    drawRoute();
  }
  const LANE = { left: 'left', right: 'right', 'slight left': 'slight left', 'slight right': 'slight right', 'sharp left': 'sharp left', 'sharp right': 'sharp right', uturn: 'uturn', straight: 'straight' };
  function showStep(at) {
    const { route } = nav, i = Math.max(1, route.steps.findIndex((s, i) => i > 0 && s.at > at + 5)), s = route.steps[i], next = route.steps[i + 1], far = s.at - at;
    const min = Math.max(1, Math.round((route.total - at) / route.total * route.duration / 60));
    $('turn').replaceChildren(s.tricky || s.type === 'merge' ? RouteMap.junction(s, Core.branches(s.fork)) : RouteMap.arrow(s));
    $('guideStep').replaceChildren(el('b', { textContent: meters(Math.max(0, far)).replace('킬로미터', 'km').replace('미터', 'm') }), el('span', { textContent: s.text }));
    $('guideNext').replaceChildren(...(next && next.at - s.at < 1000 ? ['이어서 ', RouteMap.arrow(next), ` ${meters(next.at - s.at)} 뒤${next.dest || next.road ? ', ' + (next.dest || next.road) : ''}`] : []));
    // 차로 정보는 등록된 교차로에서만 나온다.
    const lanes = nav.mode === 'car' && far < 1200 ? s.fork?.lanes || [] : [];
    $('lanes').replaceChildren(...lanes.map(l => el('span', { className: l.valid ? 'on' : '', title: l.valid ? '이용할 차로' : '' }, RouteMap.arrow({ modifier: LANE[l.indications?.[0]] || 'straight' }))));
    $('guideLeft').textContent = `${new Date(Date.now() + min * 60000).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })} 도착 · ${mins(min * 60)} · ${TripCore.len(route.total - at)}`;
  }
  // 빠를수록 멀리, 갈림길이 가까우면 크게 보여 준다.
  function camera(p, at, extra) {
    const { route, mode } = nav, next = route.steps.find((s, i) => i > 0 && s.at > at + 5), gap = next ? next.at - at : Infinity, tricky = mode === 'car' && next?.tricky && gap < 450, close = gap < 200;
    const zoom = mode === 'walk' ? 17.8 : close ? 17.2 : (me?.speed || 0) > 17 ? 15.6 : 16.5;
    return { center: [p.lon, p.lat], zoom: tricky ? Math.max(zoom, 16.9) : zoom, pitch: tricky ? 35 : 50, bearing: Core.bearing(Core.pointAt(route, Math.min(at, route.total - 1)), Core.pointAt(route, at + (mode === 'car' ? 50 : 25))), ...extra };
  }
  // 회전은 한 번만, 정해 둔 거리에서 말한다. 그래야 미리 만들어 둔 목소리를 쓸 수 있다.
  const turnLead = (v = me?.speed || 0) => nav.mode !== 'car' ? 40 : v > 17 || mine.beginner ? 500 : 300;
  const turnText = (s, left, lead) => `${left > lead * .6 ? `${lead}미터 앞에서` : '곧'}, ${s.say}${nav.mode === 'car' && s.then ? ' ' + s.then : ''}`;
  // 빠지거나 갈라지는 곳은 차로를 옮길 시간이 있게 한 번 더 먼저 말한다
  const earlyLead = (v = me?.speed || 0) => v > 17 ? 1000 : 600;
  const earlyText = (s, lead) => `${lead === 1000 ? '1킬로미터' : lead + '미터'} ${s.early}`;
  function navMove() {
    if (!nav?.route || !nav.live || !me) return;
    const { route } = nav, pr = Core.progress(route, me, nav.along);
    // GPS 오차보다 확실히 벗어난 상태가 이어질 때만 다시 찾는다.
    // 갈림길을 막 지난 뒤에는 잘못 든 것을 빨리 알아챈다.
    const fork = nav.mode === 'car' && route.steps.some(s => s.tricky && pr.along > s.at - 20 && pr.along - s.at < 500);
    if (pr.off > (fork ? 20 + Math.min(me.acc, 30) : 40 + Math.min(me.acc, 60))) nav.off++; else { nav.off = 0; nav.along = pr.along; }
    if (nav.off >= 3 && Date.now() - nav.rerouted > 20000) return reroute();
    if (nav.off) { if (nav.follow && !flight) map?.easeTo({ center: [me.lon, me.lat] }); return; }
    if (pr.left < (nav.mode === 'car' ? 40 : 20)) {
      const { to: { name }, then } = nav;
      stopNav();
      if (then) pop(`${name}에 도착했습니다`, '', [{ label: `${then.name}까지 걸어가기`, go: () => startNav(then, { mode: 'walk' }) }]);
      return tell(`${name} 근처에 도착했습니다.`);
    }
    if (!flight) showStep(pr.along);
    nearing(pr.left);
    label();
    findTown();
    const lead = turnLead();
    const s = route.steps[pr.next], first = earlyLead(), gap = s.at - pr.along;
    if (nav.mode === 'car' && s.early && nav.early !== pr.next && gap <= first && gap > Math.max(lead, first * .75)) { nav.early = pr.next; tell(earlyText(s, first), true); }
    if (s.at - pr.along < lead && nav.spoken !== pr.next) { nav.spoken = pr.next; if (pr.next < route.steps.length - 1) tell(turnText(s, s.at - pr.along, lead), 'first'); }
    sayTown(s.at - pr.along);
    Trip.move(pr.along, me.speed, pr.next < route.steps.length - 1 && nav.spoken !== pr.next ? s.at - pr.along : Infinity);
    drawRoute();
    const view = camera(me, pr.along, { duration: 900 });
    meDot?.setRotation(view.bearing);
    if (nav.follow && !flight) map?.easeTo({ ...view, offset: [0, Math.max(0, map.getContainer().clientHeight - map.getPadding().bottom - 150) * .25] }); // 앞길이 넓게 보이도록 내 위치를 아래에 둔다
  }
  function useRoute(mine, route) {
    closeChoices();
    Object.assign(mine, { route, along: 0, off: 0, spoken: -1, early: -1 });
    drawRoute();
    Trip.load(mine);
    for (const s of [300, 5000, 14000]) setTimeout(() => nav === mine && getReady(), s); // 주의할 곳 자료는 조금 늦게 온다
    if (mine.live) return navMove();
    $('guideLeft').textContent = `${mine.mode === 'car' ? '차로' : '걸어서'} ${meters(route.total)}, 약 ${mins(route.duration)}`;
    Trip.fit(route);
  }
  async function reroute() {
    stumble(Core.pointAt(nav.route, nav.along));
    const mine = nav;
    mine.rerouted = Date.now();
    mention('경로를 벗어나 다시 찾습니다.');
    try {
      const route = await getRoute(me, mine.to, mine.mode, mine.ctrl.signal, { dir: heading() });
      if (nav === mine) useRoute(mine, route);
    } catch { if (nav === mine) tell('새 경로를 가져오지 못했습니다. 파란 선을 보고 돌아가 주세요.'); }
  }
  // ── 경로 재설정: 지금 위치에서 길을 다시 찾아 고르게 한다. other면 지금 길과 다른 길로 바로 바꾼다 ──
  let choosing = 0;
  function closeChoices() { clearTimeout(choosing); $('routes').hidden = true; if (nav?.choices) { nav.choices = null; drawRoute(); } }
  async function reset(other = false) {
    if (!nav?.route) return tell('먼저 갈 곳을 말해 주세요.');
    const mine = nav, from = mine.live ? me : mine.from || me;
    if (!from) return tell('현재 위치를 몰라 경로를 다시 찾지 못했습니다.');
    Trip.stopTour(); stopPreview(); closeChoices();
    mention('경로를 다시 찾습니다.');
    let list;
    try { list = await getRoutes(from, mine.to, mine.mode, mine.ctrl.signal, { alts: 3, dir: heading() }); } catch { if (nav === mine) tell('경로를 다시 찾지 못했습니다. 지금 길로 계속 안내합니다.'); return; }
    if (nav !== mine) return;
    mine.rerouted = Date.now();
    const all = list.map(route => ({ route, now: !mine.off && TripCore.sameRoad(mine.route, route) })).sort((a, b) => a.route.duration - b.route.duration);
    const fresh = all.filter(c => !c.now), info = c => `${mins(c.route.duration)}, ${meters(c.route.total)}${c.route.via ? ', ' + c.route.via : ''}`;
    if (!fresh.length) return tell('다시 찾아봤지만 지금 길 말고 다른 길이 없습니다. 그대로 안내합니다.');
    if (other || all.length === 1) { useRoute(mine, fresh[0].route); return tell(`다른 길로 바꿨습니다. ${info(fresh[0])}입니다.`, true); }
    mine.choices = all.slice(0, 3);
    $('routes').replaceChildren(...mine.choices.map((c, i) => el('button', { type: 'button', onclick: () => choose(i) }, el('b', { textContent: i + 1 }), el('span', { textContent: `${mins(c.route.duration)} · ${meters(c.route.total).replace('킬로미터', 'km').replace('미터', 'm')}${c.now ? ' · 지금 길' : ''}` }), el('small', { textContent: c.route.via || '이름 없는 길' }))));
    $('routes').hidden = false;
    drawRoute();
    if (!mine.live) Trip.fit(mine.route);
    show('갈 길의 번호를 말하거나 눌러 주세요.');
    speak(`${mine.choices.map((c, i) => `${i + 1}번, ${c.now ? '지금 길, ' : ''}${info(c)}.`).join(' ')} 번호를 말하거나 눌러 주세요.`);
    if (mine.live) choosing = setTimeout(() => nav === mine && closeChoices(), 40000); // 고르지 않으면 지금 길을 유지한다
  }
  function choose(n) {
    const c = nav?.choices?.[n];
    if (!c) return tell('그 번호의 경로가 없습니다.');
    if (c.now) { closeChoices(); return tell('지금 길로 계속 안내합니다.'); }
    useRoute(nav, c.route);
    tell(`${n + 1}번 길로 바꿨습니다.`);
  }
  function stopPreview() { cancelAnimationFrame(flight); flight = 0; $('preview').textContent = '3D로 미리 보기'; $('preview').classList.remove('on'); }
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
    $('preview').textContent = '미리 보기 멈춤'; $('preview').classList.add('on');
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
    if ($('card').hidden) show(text); // 카드가 떠 있으면 같은 글을 두 번 보이지 않는다
    if (!sound) return setTimeout(done, Math.max(3500, text.length * 90));
    line.say(voiced(text, false, 9000), { cut: true, done: () => setTimeout(done, 700) }); // 다음 장면으로 넘어가기 전에도 한숨 쉰다
  });
  // 국가교통정보센터 인증키. 이 기기의 브라우저에만 둔다.
  let itsKey = ''; try { itsKey = localStorage.getItem('nearby-its') || ''; } catch {}
  const drawIts = (text = itsKey ? '연결됨' : '') => { $('itsState').textContent = text; $('itsDrop').hidden = !itsKey; $('itsText').placeholder = itsKey ? '저장된 인증키 있음' : '교통정보센터 인증키'; };
  $('itsForm').onsubmit = async e => {
    e.preventDefault();
    const typed = $('itsText').value.trim(), old = itsKey;
    if (!typed && !itsKey) return drawIts('인증키를 붙여 넣으세요.');
    itsKey = typed || itsKey; drawIts('연결해 보는 중…');
    try {
      const at = me || { lat: 37.5665, lon: 126.978 }, near = [-.1, .1].map(d => ({ lat: at.lat + d, lon: at.lon + d })), n = (await Trip.askIts({ pts: near }, new AbortController().signal)).length;
      try { localStorage.setItem('nearby-its', itsKey); } catch {}
      $('itsText').value = ''; drawIts(`연결됨. 지금 주변 약 10km에 공사·사고 ${n}건`);
      if (nav?.route) Trip.load(nav, nav.along);
    } catch (err) { itsKey = old; drawIts(err instanceof TypeError ? '휴대폰에서 직접 받지 못했습니다. 인터넷이 되는데도 그러면 교통정보센터가 웹앱의 접속을 막는 것입니다.' : /ITS 오류/.test(err.message) ? '교통정보센터가 인증키를 받아 주지 않았습니다. 키를 다시 확인하세요.' : `받지 못했습니다(${err.message.slice(0, 60)}).`); }
  };
  $('itsDrop').onclick = () => { itsKey = ''; try { localStorage.removeItem('nearby-its'); } catch {} drawIts('이 휴대폰에서 지웠습니다.'); };
  drawIts();
  const Trip = TripUI({ quiet: () => line.stop(), $, el, map, tell, mention, itsKey: () => itsKey, speech, getJSON, overpass, meters, mins, onDraw: () => drawRoute(), onTour: along => onTour(along), cover: () => cover(), prefs: () => mine });
  const Place = Here.HereUI({ tell, getJSON, overpass, loadAddress, meters, tiles: tilesNear, state: () => ({ me, dir: me?.dir, live: nav?.live, route: nav?.live ? nav.route : null, along: nav?.along || 0 }) });
  // ── 아래에서 잠깐 올라오는 물음 판. 지도는 그대로 두고 고를 것만 보인다 ──
  let popTimer = 0, popItems = [], popPins = [];
  function closePop() { clearTimeout(popTimer); popItems = []; $('pop').hidden = true; for (const m of popPins) m.remove(); if (popPins.length && nav?.route && !nav.live) Trip.fit(nav.route); popPins = []; }
  function pop(title, note, items, ms = 0, slim = false) {
    closePop(); dock(false); popItems = items;
    $('pop').className = slim ? 'slim' : ''; $('popTitle').textContent = title; $('popNote').textContent = note; $('popNote').hidden = !note;
    $('popList').replaceChildren(...[...items, { label: '닫기', go() {}, quiet: true }].map((x, i) => { const b = el('button', { type: 'button', className: x.quiet ? 'quiet' : '', onclick: () => { closePop(); x.go(); } }, el('b', { textContent: x.label })); if (x.note) b.append(el('small', { textContent: x.note })); return b; }));
    $('pop').hidden = false;
    if (ms) popTimer = setTimeout(closePop, ms);
  }
  // ── 목적지 주차장 ──
  let tileUrl = '';
  async function tilesNear(p, radius, kind) {
    tileUrl ||= (ready && poiSource && map.getSource(poiSource)?.tiles?.[0]) || (await getJSON('https://tiles.openfreemap.org/planet', {}, 10000)).tiles[0];
    return Tiles.near(tileUrl, p, radius, kind, async u => { const r = await fetch(u, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error('타일 ' + r.status); return r.arrayBuffer(); });
  }
  let parkCells = null;
  async function govParks(p, radius, at) {
    const ask = async f => { const r = await fetch(`data/park/${f}.json`, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error('주차장 자료 ' + r.status); return r.json(); };
    parkCells ||= new Set((await ask('index')).cells);
    const dy = radius / 111320, dx = dy / Math.cos(p.lat * Math.PI / 180), want = new Set();
    for (const y of [p.lat - dy, p.lat + dy]) for (const x of [p.lon - dx, p.lon + dx]) want.add(`${Math.floor(y * 5)}_${Math.floor(x * 5)}`);
    const rows = (await Promise.all([...want].filter(c => parkCells.has(c)).map(ask))).flat();
    return rows.map(r => ({ ...Here.parkInfo(r, at), d: Core.distance(p, { lat: r[0], lon: r[1] }) })).filter(q => q.d <= radius);
  }
  async function parks(auto = false) {
    if (!nav?.route || nav.mode !== 'car') return auto ? null : tell('먼저 자동차로 갈 곳을 정해 주세요.');
    const was = nav, goal = was.then || was.to;
    // 정부 자료(요금·운영 시간)와 지도 타일(더 많은 곳)을 함께 본다. 하나만 받아도 답한다.
    const at = new Date(etaOf(was)), got = await Promise.allSettled([govParks(goal, 800, at), tilesNear(goal, 800, 'parking')]);
    if (got.every(r => r.status === 'rejected')) return auto ? null : tell('주차장 자료를 받지 못했습니다. 잠시 후 다시 눌러 주세요.');
    const list = Here.parks(got.flatMap(r => r.value || []), 3, goal);
    if (nav !== was || auto && !nav.live) return;
    if (!list.length) return auto ? null : tell(`${goal.name} 800미터 안에 등록된 주차장이 없습니다.`);
    const ride = p => { const { from, live, promised } = was; startNav({ name: p.name.replace('(이름 없음)', ''), lat: p.lat, lon: p.lon }, { mode: 'car', from, live, then: goal, promised }); };
    // 달리는 중에는 지도를 가리지 않게 낮은 한 줄로
    const slim = was.live;
const bare = p => p.name.replace('(이름 없음)', ''), known = list.some(p => p.cost);
    pop(slim ? `주차장 · ${known ? '1시간 요금 · ' : ''}빈자리는 현장 확인` : `${goal.name} 근처 주차장`, slim ? '' : `${known ? '등록된 요금이라 실제와 다를 수 있습니다. ' : '요금은 등록되어 있지 않습니다. '}빈자리는 현장에서 확인하세요.`,
      list.map((p, i) => slim ? { label: `${i + 1} · ${p.free ? '무료' : p.hour ? p.hour.toLocaleString('ko-KR') + '원' : '요금 모름'}`, note: `도보 ${p.walk}분 · ${p.shut ? '운영 시간 아님' : bare(p)}`, go: () => ride(p) }
        : { label: `${i + 1}  ${p.name}`, note: [`걸어서 약 ${p.walk}분`, p.cost || '요금 모름', p.slots ? p.slots + '칸' : '', p.when].filter(Boolean).join(' · '), go: () => ride(p) }), auto ? 25000 : 0, slim);
    if (map) {
      popPins = list.map((p, i) => new maplibregl.Marker({ element: el('div', { className: 'pnum', textContent: i + 1 }) }).setLngLat([p.lon, p.lat]).addTo(map));
      const b = new maplibregl.LngLatBounds([goal.lon, goal.lat], [goal.lon, goal.lat]); for (const p of list) b.extend([p.lon, p.lat]);
      if (!was.live) map.fitBounds(b, { padding: { top: 110, left: 60, right: 60, bottom: $('pop').offsetHeight + 50 }, maxZoom: 16.5, pitch: 0, bearing: 0, duration: 900 });
    }
    const first = list[0];
    speak(`${goal.name} 근처 주차장입니다. 1번 ${first.name.replace('(이름 없음)', '')}, 걸어서 ${first.walk}분${first.cost ? `, ${first.cost.replace(/,/g, '').replace(/\(.*\)/, '')}` : ''}입니다. 번호로 고르세요.`, was.live);
  }
  // ── 도착 알림: 언제 도착하는지 한 번에 보낸다. 위치나 경로 링크는 넣지 않는다 ──
  const clock = t => new Date(t).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  const etaOf = n => Date.now() + n.route.duration * (n.route.total - (n.live ? n.along : 0)) / n.route.total * 1000;
  async function arriving(asked = true) {
    if (!nav?.route) return tell('먼저 갈 곳을 정해 주세요.');
    const mine = nav, at = etaOf(mine), name = (mine.then || mine.to).name, again = mine.promised;
    const text = `${again ? '조금 늦어져요. ' : mine.live ? '가는 중이에요. ' : '지금 출발해요. '}${name}에 ${clock(at)}쯤 도착할 것 같아요.${mine.live ? ` 남은 거리는 ${TripCore.len(mine.route.total - mine.along)}예요.` : ''}${mine.mode === 'car' ? '\n(차가 막히면 더 걸릴 수 있어요)' : ''}`;
    const sent = () => { mine.promised = at; };
    if (navigator.share && asked) {
      try { await navigator.share({ text }); return sent(); } catch (e) { if (e.name === 'AbortError') return; }
    }
    // 말로 부탁했거나 공유 창을 못 여는 기기: 누를 단추를 내놓는다
    pop('도착 알림', text, navigator.share ? [{ label: '보내기', go: () => arriving() }] : [{ label: '복사하기', go: () => navigator.clipboard.writeText(text).then(() => { sent(); show('복사했습니다. 카톡에 붙여 넣으세요.'); }, () => show(text)) }]);
  }
  // 목적지에 가까워지면 주차장을 한 번만 권하고, 알려 둔 시간보다 많이 늦으면 다시 알릴지 묻는다
  function nearing(left) {
    if (nav.mode === 'car' && !nav.then && !nav.parked && left < 1500 && nav.route.total > 3000) { nav.parked = true; if (!BASE.includes(nav.to.name) && !/주차/.test(nav.to.name)) parks(true); }
    const late = nav.promised ? Math.round((etaOf(nav) - nav.promised) / 60000) : 0;
    if (late >= 10 && $('pop').hidden && !(nav.lateAsked >= late - 9)) { nav.lateAsked = late; pop(`알린 시간보다 ${late}분 늦어집니다`, '', [{ label: '다시 알리기', go: () => arriving() }], 25000); }
  }
  async function goLive() {
    if (!nav?.route || nav.live) return;
    closeChoices();
    const mine = nav;
    Trip.stopTour();
    mention('현재 위치에서 안내를 시작합니다.');
    if (!me) { const got = new Promise(r => waiting.push(r)); locate(); await got; }
    if (nav !== mine) return;
    // 살펴본 출발지와 떨어져 있으면 지금 위치에서 길을 다시 찾는다.
    if (Core.progress(mine.route, me).off > 60) return startNav(mine.to, { mode: mine.mode });
    Object.assign(mine, { live: true, follow: true });
    stage('live');
    navMove();
  }
  $('go').onclick = goLive;
  $('briefNow').onclick = () => Trip.brief();
  async function geocode(text, past = []) { const [p] = (await lookup(text, past)).list; return p ? { ...p, name: text } : null; }
  async function lookup(text, past = [], from = me) {
    let list = Core.picks(await search(text), text, from, past), near = false;
    const wide = !list.length && Core.looser(text);
    if (wide) { list = Core.picks(await search(wide), wide, from).sort((a, b) => (a.d ?? 0) - (b.d ?? 0)); near = true; }
    return { list, near };
  }
  // ── 같은 이름이 여러 곳일 때 고르기. 고르면 그곳, 그만두면 null ──
  let picking = null, going = false; // going: 골랐고 경로 화면으로 넘어가는 중(그사이를 첫 화면으로 보지 않게)
  function closePicks(result = null) {
    if (!picking) return;
    const p = picking; picking = null; going = !!result;
    clearTimeout(p.timer); for (const m of p.marks) m.remove();
    $('picks').hidden = true; document.body.classList.remove('picking');
    p.done(result);
  }
  function askWhich(text, list, near, { start = false, base = null } = {}) {
    closePicks(); going = false; mapping(false);
    const live = !!nav?.live, few = list.slice(0, live ? 3 : 6);
    return new Promise(done => {
      picking = { list: few, done, marks: [], timer: 0 };
      const far = p => p.d == null ? '' : TripCore.len(p.d), area = p => p.area || '지난번에 간 곳';
      $('picksTitle').textContent = near ? (start ? '출발지가 이 중에 있나요?' : '이 중에 있나요?') : start ? `어느 ${text.split(' · ')[0]}에서 출발할까요?` : `어느 ${text.split(' · ')[0]}${/[가-힣]$/.test(text) ? ((text.charCodeAt(text.length - 1) - 0xac00) % 28 && (text.charCodeAt(text.length - 1) - 0xac00) % 28 !== 8 ? '으로' : '로') : '(으)로'} 갈까요?`;
      $('picksNote').textContent = [near && `‘${text}’은(는) 지도에 없어 비슷한 곳을 찾았습니다.`, base && `거리는 출발지(${base.name})에서 잰 것입니다.`].filter(Boolean).join(' '); $('picksNote').hidden = !near && !base;
      $('picksList').replaceChildren(...few.map((p, i) => el('li', {}, el('button', { type: 'button', onclick: () => pickPlace(i) }, el('b', { textContent: i + 1 }), el('span', { textContent: area(p) }), el('small', { textContent: [p.past && p.area && '지난번에 간 곳', far(p), p.name.split(' · ')[0] !== text && p.name, p.road, p.kind].filter(Boolean).join(' · ') })))));
      sheet(false); document.body.classList.add('picking'); $('picks').hidden = false; $('picksList').scrollTop = 0;
      if (!live && map) {
        picking.marks = few.map((p, i) => pin(p, el('button', { type: 'button', className: 'pick', textContent: i + 1, ariaLabel: `${i + 1}번, ${area(p)}`, onclick: e => { e.stopPropagation(); pickPlace(i); } })));
        const box = [...few, ...(base || me ? [base || me] : [])].reduce((b, p) => b.extend([p.lon, p.lat]), new maplibregl.LngLatBounds());
        cover(); map.fitBounds(box, { padding: { top: 72, bottom: 72, left: 40, right: 40 }, maxZoom: 15, pitch: 0, bearing: 0, duration: 700 });
      }
      show(''); // 목록이 화면에 있으므로 말만 한다
      speak(`${start ? '출발지를 골라 주세요. ' : base ? '목적지를 골라 주세요. ' : ''}${near ? '비슷한 곳이' : '같은 이름이'} ${few.length}곳 있습니다. ${few.slice(0, 3).map((p, i) => `${i + 1}번, ${p.area ? p.area.split(' ').slice(-2).join(' ') : '지난번에 간 곳'}${p.d == null ? '' : ', ' + meters(p.d)}.`).join(' ')} 번호를 말하거나 눌러 주세요.`, live);
      if (live) picking.timer = setTimeout(() => closePicks(), 40000); // 운전 중에 고르지 않으면 지금 안내를 그대로 둔다
    });
  }
  function pickPlace(n) {
    const p = picking?.list[n];
    if (!p) return tell('그 번호는 없습니다.');
    line.stop();
    closePicks(p);
  }
  $('picksClose').onclick = () => { line.stop(); closePicks(); };
  let searched = 0;
  async function search(text) {
    const wait = searched + 1100 - Date.now(); // 주소 서버는 1초에 한 번만
    searched = Math.max(Date.now(), searched + 1100);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    const b = map?.getBounds(), q = new URLSearchParams({ format: 'jsonv2', q: text, countrycodes: 'kr', limit: 20, 'accept-language': 'ko', ...(b && { viewbox: [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].join() }) });
    return getJSON('https://nominatim.openstreetmap.org/search?' + q, {}, 10000, new AbortController().signal);
  }
  let asking = 0;
  async function plan(fromText, toText, mode, brief = false) {
    closePicks();
    const turn = ++asking;
    const live = (mine.skip || !!nav?.live) && !fromText && !brief, known = saved(toText);
    $('tripFrom').value = fromText; $('tripTo').value = toText;
    const note = t => { $('tripFound').textContent = t; $('tripFound').hidden = !t; };
    setTab('trip');
    if (known && !fromText) { note(''); await startNav(known, { mode, live }); return !!nav?.route; }
    note('장소를 찾는 중…');
    const lost = text => { note(''); tell(`‘${text}’ 위치를 찾지 못했습니다. 지역 이름이나 주소를 함께 넣어 보세요.`); return false; };
    try {
      // 출발지를 먼저 정한다. 목적지 후보의 거리는 그 출발지에서 잰다.
      const from = fromText ? await settleOn(fromText, turn, { start: true }) : null;
      if (turn !== asking || from === false) return note(''), false;
      if (fromText && !from) return lost(fromText);
      const to = await settleOn(toText, turn, { base: from });
      if (turn !== asking || to === false) return note(''), false;
      if (!to) return lost(toText);
      const brief = p => !p.full ? '저장된 위치' : p.full.split(', ').slice(1).filter(x => !/^\d{5}$|^대한민국$/.test(x)).reverse().slice(0, 4).join(' ');
      note(`출발 ${from ? `${from.name} (${brief(from)})` : '내 위치'}, 도착 ${to.name} (${brief(to)})`);
      await startNav(to, { mode, from, live });
      return !!nav?.route;
    } catch { if (turn !== asking) return false; note(''); tell('장소 검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.'); return false; }
    finally { if (turn === asking && going) { going = false; settle(); } }
  }
  const saved = text => mine.places[text] || mine.recent.find(r => r.name === text && text.includes(' · ')); // 집·회사와 이미 고른 곳은 다시 찾지 않는다
  // 이름을 한 곳으로 정한다. 여러 곳이면 묻는다. 못 찾으면 null, 고르기를 그만두면 false.
  async function settleOn(text, turn, { start = false, base = null } = {}) {
    const known = saved(text);
    if (known) return known;
    const past = mine.recent.filter(r => r.name.split(' · ')[0] === text), c = map?.getCenter(), at = base || me || (c && { lat: c.lat, lon: c.lng });
    // 인터넷 검색이 안 되면 지난 목적지와 지금 지도에 보이는 같은 이름의 가게만으로 고른다.
    const shown = [...past, ...(at ? [...data, ...tilePlaces()].filter(p => p.name === text).sort((a, b) => Core.distance(at, a) - Core.distance(at, b)).slice(0, 3) : [])];
    const { list, near } = await lookup(text, past, base || me).catch(e => { if (!shown.length) throw e; return { list: Core.picks([], text, base || me, shown).map((p, i) => ({ ...p, past: i < past.length, area: p.area || (i < past.length ? '' : '지금 지도에 보이는 곳') })), near: false }; });
    if (turn !== asking) return false;
    const several = list.length > 1 || near && list.length === 1;
    const p = several ? await askWhich(text, list, near, { start, base }) : list[0];
    if (!p) return several ? false : null;
    const name = near || several && p.name !== text ? p.name.split(' · ')[0] : text;
    return { ...p, name: p.past ? p.name : several && p.dong ? `${name} · ${p.dong}` : name };
  }
  $('tripForm').onsubmit = e => { e.preventDefault(); plan($('tripFrom').value.trim(), $('tripTo').value.trim(), new FormData(e.target).get('mode')); };
  $('again').onclick = () => reset();
  $('preview').onclick = preview;
  $('follow').onclick = () => { if (nav && !nav.live) return goLive(); if (nav) { Trip.stopTour(); stopPreview(); nav.follow = true; navMove(); } };
  // 안내를 끝내도 경로는 남겨 둔다. 잘못 눌렀거나 쉬었다 갈 때 바로 이어 갈 수 있다.
  function pause() {
    if (!nav?.live) return;
    if (!nav.route) return stopNav();
    Trip.stopTour(); stopPreview(); closeChoices();
    Object.assign(nav, { live: false, follow: false });
    const { to, mode, route, along } = nav;
    stage('plan');
    $('turn').replaceChildren(); $('guideNext').textContent = ''; $('lanes').replaceChildren(); $('restNext').textContent = ''; $('sight').hidden = true;
    $('guideStep').textContent = `${to.name}까지`;
    $('guideLeft').textContent = `${along > 50 ? '남은 길 ' : mode === 'car' ? '차로 ' : '걸어서 '}${meters(route.total - along)}, 약 ${mins(route.duration * (1 - along / route.total))}`;
    drawRoute();
    Trip.fit(route);
    tell('안내를 마쳤습니다.');
  }
  $('stop').onclick = pause;
  // 뒤로: 지금 열린 것 하나만 닫는다. 화면의 ‹ 단추와 휴대폰의 뒤로 가기가 같은 일을 한다.
  const place = () => document.body.classList.contains('mapping') && (!nav?.route || picking || document.body.classList.contains('touring')) ? 'map' : picking || going ? 'picks' : !$('shareBox').hidden ? 'share' : !$('pop').hidden ? 'pop' : document.body.classList.contains('whole') ? 'whole' : !$('card').hidden ? 'card' : opened() ? 'sheet' : nav?.route && !document.body.classList.contains('mapping') ? 'menu' : nav?.live ? 'live' : nav ? 'plan' : document.body.dataset.tab === 'near' ? 'near' : '';
  function goBack() {
    const at = place();
    if (at === 'pop') closePop();
    else if (at === 'map') mapping(false);
    else if (at === 'menu') mapping(true);
    else if (at === 'picks') { if (picking) $('picksClose').click(); else { asking++; going = false; } } // 고른 뒤 다음 것을 찾는 중이면 그만둔다
    else if (at === 'whole') { document.body.classList.remove('whole'); if (nav?.route) Trip.fit(nav.route); }
    else if (at === 'share') closeShare();
    else if (at === 'card') $('cardClose').click();
    else if (at === 'sheet') sheet(false);
    else if (at === 'live') pause();
    else if (at === 'plan') { stopNav(); if (me) map?.easeTo({ center: [me.lon, me.lat], zoom: 16, pitch: 50 }); $('tripFound').hidden = true; show(''); line.stop(); }
    else if (at === 'near') setTab('trip');
  }
  $('back').onclick = goBack;
  history.replaceState(null, '', location.href);
  const settle = () => {
    const at = place();
    $('back').hidden = !at || at === 'live' || (/^(picks|map|menu)$/.test(at) && !!nav?.live); // 안내 중 고르기에는 '취소'가 있다
    // 첫 화면이 아닐 때만 기록을 하나 쌓아 둔다. 그래야 뒤로 가기가 앱을 닫지 않고 한 단계만 돌아간다.
    if (at && !history.state?.inside) history.pushState({ inside: true }, '');
    else if (!at && history.state?.inside) history.back();
  };
  addEventListener('popstate', () => { if (place()) { goBack(); settle(); } });
  const watcher = new MutationObserver(settle);
  watcher.observe(document.body, { attributes: true, attributeFilter: ['data-nav', 'data-sheet', 'data-tab', 'class'] });
  for (const id of ['card', 'shareBox', 'pop']) watcher.observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  const here = () => sel.place || { lat: sel.lat, lon: sel.lon, name: $('place').textContent };
  // 경로 공유: 내 현재 위치는 넣지 않는다. 집·회사가 들어가면 한 번 더 눌러야 보낸다.
  // 공유 판: 그림(계획 화면에서만)과 링크. 공유 창은 누른 직후에만 열리므로 그림은 판을 열 때 미리 만든다.
  let parcel = null, picture = null, making = 0;
  function share() {
    if (!nav?.route) return tell('먼저 목적지를 정해 주세요.');
    const { to, from, mode, route, live, along } = nav, own = BASE.filter(n => mine.places[n] && [to, from].some(p => p && Core.distance(p, mine.places[n]) < 60));
    const left = route.total - (live ? along : 0), sec = route.duration * left / route.total, n = Trip.items().filter(i => i.level > 1 && i.along >= (live ? along : 0)).length;
    const text = [live ? `${to.name}에 ${new Date(Date.now() + sec * 1000).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })} 도착 예정입니다.` : `${from ? from.name + '에서 ' : ''}${to.name}까지 ${mode === 'car' ? '차로' : '걸어서'} ${TripCore.len(route.total)}, 약 ${mins(route.duration)}`, n ? `주의할 곳 ${n}곳` : ''].filter(Boolean).join('\n');
    parcel = { title: `${to.name} 가는 길`, text, url: location.origin + location.pathname + Core.packTrip({ to, from, mode }) };
    $('shareNote').textContent = [own.length && `${own.join(', ')} 위치가 들어갑니다.`, !live && !from ? '그림에는 출발한 곳(지금 내 위치)도 보입니다. 링크에는 들어가지 않습니다.' : !own.length && '링크를 누르면 이 목적지의 경로가 열립니다.'].filter(Boolean).join(' ');
    $('shareLink').value = parcel.url; $('shareLink').hidden = true;
    $('shareSend').hidden = !navigator.share;
    $('shareBox').hidden = false;
    $('cardShot').hidden = $('sharePic').hidden = live || !map;
    if (!live && map) draft(n);
  }
  async function draft(n) {
    const turn = ++making, { route, to, from, mode } = nav;
    picture = null; $('sharePic').disabled = true; $('shareImg').hidden = true; $('shotState').hidden = false; $('shotState').textContent = '그림을 만드는 중…';
    try {
      sheet(false); document.body.classList.add('whole');
      const still = new Promise(r => { map.once('idle', r); setTimeout(r, 8000); });
      Trip.showWhole(); await still;
      if (turn !== making || $('shareBox').hidden) return;
      const blob = await Picture.make(map, { dark: night(), title: to.name, from: from?.name || '현재 위치', facts: [`${mode === 'car' ? '차로' : '걸어서'} ${TripCore.len(route.total)}`, `약 ${mins(route.duration)}`, n ? `주의할 곳 ${n}곳` : ''].filter(Boolean), foot: `${new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })} 기준${mode === 'car' ? ' · 교통 체증은 반영되지 않음' : ''}` });
      if (turn !== making || $('shareBox').hidden) return;
      picture = new File([blob], '가는 길.jpg', { type: 'image/jpeg' });
      if ($('shareImg').src) URL.revokeObjectURL($('shareImg').src);
      $('shareImg').src = URL.createObjectURL(picture); $('shareImg').hidden = false; $('shotState').hidden = true;
      const can = !!navigator.canShare?.({ files: [picture] });
      $('sharePic').disabled = false; $('sharePic').textContent = can ? '그림 보내기' : '그림 저장';
    } catch (e) { console.warn(e); if (turn === making) $('shotState').textContent = '그림을 만들지 못했습니다. 링크로 보내 주세요.'; }
  }
  async function sendPicture() {
    if (!picture) return;
    if (navigator.canShare?.({ files: [picture] })) try { await navigator.share({ files: [picture] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    el('a', { href: $('shareImg').src, download: picture.name }).click();
    $('shareNote').textContent = '그림을 저장했습니다. 저장이 안 되면 그림을 길게 눌러 저장하거나 복사하세요.';
  }
  function closeShare() {
    $('shareBox').hidden = true; making++; picture = null;
    if (document.body.classList.contains('whole')) { document.body.classList.remove('whole'); if (nav?.route && !nav.live) Trip.fit(nav.route); }
  }
  async function send() {
    if (!navigator.share || !parcel) return;
    try { await navigator.share(parcel); closeShare(); }
    catch (e) { if (e.name !== 'AbortError') { $('shareNote').textContent = '이 브라우저에서는 공유 창이 열리지 않습니다. 링크를 복사해 대화창에 붙여 넣으세요.'; $('shareSend').hidden = true; } }
  }
  async function copyLink() {
    const box = $('shareLink'), all = parcel.text + '\n' + parcel.url;
    let ok = await navigator.clipboard?.writeText(all).then(() => true, () => false);
    if (!ok) { box.hidden = false; box.focus(); box.setSelectionRange(0, box.value.length); try { ok = document.execCommand('copy'); } catch {} }
    $('shareNote').textContent = ok ? '복사했습니다. 카카오톡 대화창에 붙여 넣으세요.' : '위 링크를 길게 눌러 복사하세요.';
  }
  $('share').onclick = share;
  $('shareSend').onclick = send;
  $('shareCopy').onclick = copyLink;
  $('sharePic').onclick = sendPicture;
  $('shareClose').onclick = closeShare;
  function receive() {
    if (!/[#&]to=/.test(location.hash)) return;
    const t = Core.openTrip(location.hash);
    history.replaceState(null, '', location.pathname + location.search);
    if (!t) return tell('공유 링크를 읽지 못했습니다.');
    startNav(t.to, { mode: t.mode, from: t.from, live: false });
  }
  addEventListener('hashchange', receive);
  $('swap').onclick = () => startNav(nav.to, { mode: nav.mode === 'car' ? 'walk' : 'car', from: nav.from, live: false });
  $('goWalk').onclick = () => startNav(here(), { mode: 'walk', live: false });
  $('goCar').onclick = () => startNav(here(), { mode: 'car', live: false });
  $('getVoice').onclick = () => natural.state === 'weak' ? natural.retry().then(getReady) : natural.download();
  $('offerVoice').onclick = () => natural.download(); $('offerNo').onclick = () => { mine.noOffer = true; keep(); $('offer').hidden = true; };
  $('dropVoice').onclick = () => { natural.drop(); mine.voice = ''; keep(); drawVoices(); };
  // '목소리 받아 줘'라고 말하거나 ?voice 주소로 열면 받기 단추를 바로 보여 준다. 용량이 커서 누르는 것은 사람이 한다.
  function offerVoice() {
    if (natural.state === 'ready') return tell('자연스러운 목소리를 이미 받았습니다.');
    if (nav) return tell('안내를 마친 뒤 첫 화면에서 받을 수 있습니다.');
    mine.noOffer = false; keep(); mapping(false); setTab('trip'); sheet(false); drawNatural.was = null; natural.look();
    $('offer').classList.add('now'); show('아래 파란 단추를 누르면 목소리를 받습니다. 약 150MB이니 와이파이를 권합니다.');
  }
  if (new URLSearchParams(location.search).has('its')) { sheet(true); $('about').open = true; setTimeout(() => $('itsForm').scrollIntoView({ block: 'center' }), 400); }
  if (new URLSearchParams(location.search).has('voice')) natural.look().then(offerVoice);
  natural.look().then(getReady); // 지난 목적지를 부르는 말부터 준비한다
  drawMine(); drawVoices();
  for (const f of document.querySelectorAll('.spot')) {
    const name = f.dataset.name, input = f.querySelector('input');
    f.onsubmit = async e => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return tell(`${name} 주소를 적어 주세요.`);
      try {
        const p = await geocode(text);
        if (!p) return tell(`‘${text}’ 위치를 찾지 못했습니다. 도로명 주소로 적어 보세요.`);
        input.value = ''; input.blur();
        markBase(name, p, p.full.split(', ').filter(x => !/^\d{5}$|^대한민국$/.test(x)).reverse().join(' '));
      } catch { tell('장소 검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.'); }
    };
    f.querySelector('.here').onclick = () => markHere(name);
    f.querySelector('.drop').onclick = () => { delete mine.places[name]; keep(); drawMine(); };
  }
  $('tourStop').onclick = () => nav && !nav.live ? goLive() : Trip.stopTour(); // 브리핑을 건너뛰고 바로 출발
  $('tripTo').value = mine.recent[0]?.name || ''; // 지난 목적지를 미리 넣어 둔다
  $('tripTo').onfocus = e => e.target.select();
  window.speechSynthesis?.addEventListener?.('voiceschanged', drawVoices); // 목소리 목록은 늦게 온다
  const sample = () => { keep(); speak('300미터 앞에서 좌회전하세요. 바로 오른쪽 차로로 옮겨야 하니, 미리 준비할게요.', false, 9000); };
  $('voice').onchange = e => { mine.voice = e.target.value; natural.wake(); sample(); getReady(); };
  $('rate').value = String(mine.rate);
  $('rate').onchange = e => { mine.rate = +e.target.value; sample(); };
  $('tryVoice').onclick = sample;
  function dress() {
    const look = mine.theme || (sunNow().alt < -3 ? 'dark' : 'light'), was = document.documentElement.style.colorScheme;
    document.documentElement.style.colorScheme = look;
    if (ready) look === was ? sunlight() : repaint();
  }
  $('theme').value = mine.theme;
  $('theme').onchange = e => { mine.theme = e.target.value; keep(); dress(); };
  setInterval(dress, 120000); // 해가 뜨고 지면 운전 중에도 바뀐다
  document.addEventListener('visibilitychange', () => { if (!document.hidden) dress(); });
  dress();
  // 판이 지도를 덮는 만큼 지도의 중심을 밀어 올린다.
  const wide = matchMedia('(min-width:800px)');
  let padding = false;
  function cover() {
    const bare = document.body.classList.contains('mapping'), h = bare && document.body.dataset.nav !== 'plan' || document.body.dataset.nav === 'live' && !opened() && !picking ? 0 : (document.querySelector('main').offsetHeight || $('card').offsetHeight) + (nav && !$('dock').hidden ? 84 : 0);
    document.documentElement.style.setProperty('--sheet', wide.matches || !h ? '0px' : h + 10 + 'px');
    const pad = wide.matches && !bare ? { left: 436, bottom: 0, top: 0, right: 0 } : { bottom: Math.min(h, innerHeight * .68), left: 0, top: 0, right: 0 }, was = map?.getPadding();
    if (!map || (was.left === pad.left && was.bottom === pad.bottom)) return;
    // 여백을 바꾸면 진행 중인 이동이 끊기므로 끝난 뒤에 맞춘다.
    if (map.isMoving()) { if (!padding) { padding = true; map.once('moveend', () => { padding = false; setTimeout(cover); }); } return; }
    map.setPadding(pad);
    if (nav?.live && nav.follow && !flight) navMove();
  }
  // 아이폰 홈 화면 앱은 시계 자리를 알려 주지 않고 화면 아래를 비워 두는 일이 있다. 위는 직접 비우고 지도는 끝까지 늘린다.
  function edges() {
    const probe = el('div'); probe.style.cssText = 'position:fixed;height:env(safe-area-inset-top)'; document.body.append(probe);
    const told = probe.offsetHeight, app = (navigator.standalone || matchMedia('(display-mode:standalone)').matches) && /iPhone/.test(navigator.userAgent) && innerHeight > innerWidth; probe.remove();
    document.documentElement.style.setProperty('--top', Math.max(12, told, app && screen.height > 800 ? 56 : app ? 24 : 0) + 'px');
    document.documentElement.style.setProperty('--gap', (app ? Math.min(100, Math.max(0, screen.height - innerHeight)) : 0) + 'px');
    map?.resize();
  }
  edges(); addEventListener('resize', edges);
  const sized = new ResizeObserver(cover); sized.observe(document.querySelector('main')); sized.observe($('card'));
  // 전체 경로: 계획할 때는 판을 작게 접고 지도를 크게, 안내 중에는 회전 안내를 남긴 채 잠시만 보여 준다.
  function wholeView() {
    if (!nav?.route) return tell('먼저 목적지를 정해 주세요.');
    const plan = !nav.live && !document.body.classList.contains('touring');
    if (plan && !document.body.classList.contains('mapping')) { sheet(false); document.body.classList.add('whole'); }
    Trip.showWhole();
  }
  $('mini').onclick = wholeView;
  const countPhotos = () => Trip.photoBox.count().then(n => { $('savedPhotos').textContent = `저장한 사진 ${n}장`; $('dropPhotos').hidden = !n; });
  $('about').addEventListener('toggle', countPhotos);
  $('dropPhotos').onclick = () => Trip.photoBox.clear().then(countPhotos);
  $('forget').onclick = () => { $('tripTo').value = ''; mine.recent = []; mine.trouble = []; keep(); drawMine(); };
  $('sound').onclick = () => { sound = !sound; $('sound').ariaPressed = String(sound); $('sound').textContent = sound ? '소리 켬' : '소리 끔'; if (!sound) line.stop(); };

  // ── 말로 하기 ──
  function drive(p) {
    select({ lat: p.lat, lon: p.lon, place: p });
    tell(`${p.name}, 차로 가는 길을 지도 앱에서 엽니다.`);
    location.href = Core.carLinks(p)[/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'apple' : 'kakao'];
  }
  function obey(text) {
    if (/(목소리|보이스|음성).*(받|다운|내려)/.test(text)) return offerVoice();
    if (scout.obey(text)) return;
    if (/계속\s?(들어|듣고|듣기)/.test(text)) return always(!/꺼|그만|하지\s?마/.test(text));
    if (/그만\s?(들어|듣)|듣지\s?마/.test(text)) return always(false);
    if (/도착\s?(알림|알리)|도착\s?(시간|예정).*(보내|공유|전송)|늦는다고/.test(text)) return arriving(false);
    if (/주차/.test(text) && nav?.route && nav.mode === 'car' && !/근처|여기|주변/.test(text.replace(/목적지\s?(근처|주변)/, ''))) return parks();
    const c = Core.command(text), center = map?.getCenter();
    if (c.type === 'pick' && !$('pop').hidden && popItems[c.n]) { const x = popItems[c.n]; closePop(); return x.go(); }
    const from = me || sel || (center ? { lat: center.lat, lon: center.lng } : { lat: 37.5663, lon: 126.9779 });
    const places = [...data, ...tilePlaces()];
    const ride = c.carplay ? drive : p => startNav(p, { mode: c.walk ? 'walk' : 'car' });
    const offer = (p, go) => {
      if (go) return ride(p);
      select({ lat: p.lat, lon: p.lon, place: p });
      tell(`${p.name}, ${Core.away(from, p)}에 있습니다. 가려면 안내 시작이라고 말하세요.`);
    };
    if (picking && c.type === 'pick') return pickPlace(c.n);
    if (picking && (c.type === 'stop' || /취소|그만|아니/.test(text))) return closePicks();
    if (c.type === 'base') return goBase(c.name);
    if (c.type === 'mark') return markHere(c.name);
    if (c.type === 'ask' && c.about === 'rest' && !(nav?.route && nav.mode === 'car')) return Place.find('휴게소');
    if (c.type === 'share') return share();
    if (c.type === 'whole') return wholeView();
    if (c.type === 'reroute') return reset(c.other);
    if (c.type === 'pick' && nav?.choices) return choose(c.n);
    if (c.type === 'story') return Place.story();
    if (c.type === 'topic') return Place.topic(c.name);
    if (c.type === 'there') { const p = Place.spot() || sel?.place; return p ? startNav(p, { mode: nav?.mode || 'car' }) : tell('어느 곳인지 먼저 말해 주세요.'); }
    if (c.type === 'find' && me && (nav || !Core.isKind(c.q)) && Here.facility(text)) return Place.find(Here.facility(text));
    if (c.type === 'ask' && c.about === 'limit') { const l = limitNow(); return tell(l ? `지금 구간 제한속도는 ${l}킬로미터입니다.` : '지금 구간의 제한속도는 확인되지 않았습니다. 표지판을 봐 주세요.'); }
    if (c.type === 'ask' && c.about === 'speed') return tell(me?.known && Date.now() - me.t < 8000 ? `지금 시속 ${Math.round(me.speed * 3.6)}킬로미터입니다.` : '지금은 위치 신호가 약해 속도를 알 수 없습니다.');
    if (c.type === 'ask') return tell(nav?.route ? Trip.answer(c.about, nav.along) : '먼저 갈 곳을 말해 주세요. 경로를 준비한 뒤에 답할 수 있습니다.');
    if (c.type === 'volume') {
      const i = LOUD.indexOf(mine.volume), n = Math.max(0, Math.min(LOUD.length - 1, i + c.by));
      mine.volume = LOUD[n]; keep();
      return tell(n === i ? (c.by < 0 ? '가장 작은 소리입니다.' : '가장 큰 소리입니다.') : c.by < 0 ? '소리를 줄였습니다.' : '소리를 키웠습니다.');
    }
    if (c.type === 'stop') { if (nav?.live) return pause(); const was = nav; stopNav(); return tell(was ? '첫 화면으로 돌아왔습니다.' : '진행 중인 안내가 없습니다.'); }
    if (c.type === 'trip') return plan(c.from, c.to, c.walk ? 'walk' : 'car', c.brief).then(ok => { if (ok && c.brief) Trip.brief(); });
    if (c.type === 'skip') return nav?.route ? (nav.live ? Trip.stopTour() : goLive()) : tell('먼저 갈 곳을 말해 주세요.');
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
      if (me && nav) return Place.where();
      if (me) { locate(); return tell(`지금 위치는 ${sel?.mine ? $('place').textContent : Core.nearby(places, me, 200, 1)[0]?.p.name + ' 근처'}입니다.`.replace('undefined 근처', '지도에 표시한 곳')); }
      tell('위치를 찾습니다.');
      return locate();
    }
    if (c.type === 'recommend') return tell(lastRecs.length ? lastRecs.slice(0, 3).map((r, i) => `${i + 1}번, ${r.p.name}. ${r.todo}.`).join(' ') + ' 번호를 말하면 안내합니다.' : '먼저 내 위치를 찾거나 지도를 눌러 주세요.');
    if (c.type === 'pick') return lastRecs[c.n] ? ride(lastRecs[c.n].p) : tell('그 번호의 추천이 없습니다.');
    if (c.type === 'go') return sel?.place || lastRecs[0] ? ride(sel?.place || lastRecs[0].p) : tell('어디로 갈지 말해 주세요.');
    // 첫 화면에서 이름만 말하거나 적으면 목적지다. 바로 경로를 살펴본다.
    if (c.type === 'find' && !nav && !c.go && !c.carplay && document.body.dataset.tab === 'trip' && !Core.isKind(c.q) && !Here.facility(text) && !/근처|주변/.test(text)) {
      const mode = c.walk ? 'walk' : new FormData($('tripForm')).get('mode');
      return plan('', c.q.replace(/(까지|으로)$/, ''), mode).then(() => {});
    }
    if (c.type === 'find') {
      const p = Core.find(places, from, c.q);
      return p ? offer(p, c.go) : plan('', c.q.replace(/(까지|으로)$/, ''), c.walk ? 'walk' : 'car'); // 주변에 없으면 전국 주소에서 찾아 경로를 살펴본다
    }
    tell('이렇게 말해 보세요. 서울역까지 가자. 왜 막혀. 다른 길로 가자. 여기 어디야. 이 동네는 뭐가 유명해.');
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let hearing = null;
  $('mic').onclick = () => {
    if (!Recognition) return tell('이 브라우저는 음성 인식을 지원하지 않습니다. 목적지를 글로 적어 주세요.');
    if (hearing) return hearing.stop();
    ears?.hold();
    line.stop(); // 안내 음성을 알아듣지 않게
    natural.release();
    const r = hearing = Object.assign(new Recognition(), { lang: 'ko-KR', interimResults: true });
    let text = '', error = '';
    r.onresult = e => { text = [...e.results].map(x => x[0].transcript).join(''); $('ask').value = text; };
    r.onerror = e => { error = e.error; };
    r.onend = () => {
      hearing = null; if (!document.hidden) ears?.free();
      $('mic').ariaPressed = 'false'; $('mic').textContent = '말하기';
      $('ask').value = '';
      if (text) { $('reply').textContent = text; obey(text); }
      else if (error !== 'aborted') tell(/not-allowed|service/.test(error) ? '마이크 권한이 꺼져 있습니다. 브라우저 설정에서 허용하거나 글로 입력해 주세요.' : error === 'network' ? '음성 인식 서비스에 연결하지 못했습니다.' : '잘 듣지 못했습니다. 다시 눌러 말해 주세요.');
    };
    $('mic').ariaPressed = 'true'; $('mic').textContent = '듣는 중';
    try { r.start(); } catch { hearing = null; ears?.free(); $('mic').ariaPressed = 'false'; $('mic').textContent = '말하기'; }
  };
  // ── 계속 듣기: ‘내비야’라고 부르면 단추 없이 명령한다. 화면을 보고 있을 때만 듣는다 ──
  const ears = Recognition ? Ears.Ears({
    Recognition, busy: () => line.busy(),
    onCall: () => { show('네, 말씀하세요.'); $('ear').classList.add('called'); setTimeout(() => $('ear').classList.remove('called'), 8000); },
    onCommand: text => { $('ear').classList.remove('called'); show(text); obey(text); },
    onState: state => {
      const on = state === 'on';
      $('ear').hidden = !on; $('always').ariaPressed = String(on); $('always').textContent = on ? '계속 듣는 중' : '계속 듣기';
      if (state === 'denied') { mine.always = false; keep(); show('마이크를 쓸 수 없어 계속 듣기를 껐습니다. 마이크 권한을 확인하세요. 홈 화면 앱에서 안 되면 사파리로 열어 보세요.'); }
      if (state === 'broken') { mine.always = false; keep(); show('이 기기에서는 계속 듣기가 유지되지 않아 껐습니다. ‘말하기’를 눌러 쓰세요.'); }
    },
  }) : null;
  function always(on) {
    if (!ears) return tell('이 브라우저는 음성 인식을 지원하지 않습니다.');
    mine.always = on; keep();
    if (!on) { ears.stop(); return show('계속 듣기를 껐습니다.'); }
    natural.release(); ears.start(); show('이제 “내비야, 여기 어디야”처럼 불러 주세요. 켜 둔 동안 차 안의 말소리가 음성 인식 서비스로 전송될 수 있습니다.');
  }
  $('always').hidden = !ears; $('always').onclick = () => always(!ears.on); $('ear').onclick = () => always(false);
  setInterval(() => ears?.hush(), 250); // 앱이 말을 시작하면 듣기를 멈춘다
  document.addEventListener('visibilitychange', () => { if (document.hidden) ears?.hold(); else if (!hearing) ears?.free(); });
  // 지난번에 켜 두었으면 이어서 듣는다. 브라우저는 손으로 누른 뒤에만 마이크를 허락한다.
  if (mine.always) addEventListener('click', () => { if (mine.always && !hearing) ears?.start(); }, { once: true });
  const typed = () => { const on = !!$('ask').value.trim() && !hearing; $('askGo').hidden = !on; $('mic').hidden = on; };
  $('ask').oninput = typed;
  $('askForm').onsubmit = e => { e.preventDefault(); const t = $('ask').value.trim(); $('ask').value = ''; typed(); $('ask').blur(); if (t) obey(t); };

  function locate() {
    if (!window.isSecureContext || !navigator.geolocation) return stopNav(), say('이 주소에서는 위치를 쓸 수 없습니다. https 주소로 열거나, 지도에서 원하는 곳을 누르세요.');
    if (me) select({ ...me, mine: true });
    else say('위치를 찾는 중…');
    if (watching !== null) { if (me) return; navigator.geolocation.clearWatch(watching); }
    watching = navigator.geolocation.watchPosition(onPosition, onPositionError, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }

  try {
    const s = JSON.parse(localStorage.getItem('nearby-likes') || '{}'), strings = a => Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
    likes = strings(s.likes); custom = strings(s.custom);
  } catch {}
  function drawLikes() {
    $('likeNow').textContent = likes.length ? likes.join(', ') : '고르면 맞는 곳부터 추천합니다';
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
  $('locate').onclick = () => nav?.live ? $('follow').click() : locate();
  // 전에 허용한 적이 있으면 바로 찾는다. 처음이면 버튼을 누를 때만 권한을 묻는다.
  navigator.permissions?.query({ name: 'geolocation' }).then(s => { if (s.state === 'granted' && !sel) locate(); }, () => {});
  receive();
}
