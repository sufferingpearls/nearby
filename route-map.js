// 지도 위의 경로, 이정표, 주의 구간. 무엇보다 먼저 보여야 하는 것만 그린다.
(function (root) {
  const COLOR = { route: '#0b5cff', edge: '#ffffff', done: '#9aa3b0', warn: '#ffb400', danger: '#e0182d', sign: '#12151c' };
  // 24×24 칸에 그린 화살표. 왼쪽은 오른쪽을 뒤집어 쓴다.
  const PATH = {
    straight: 'M12 21V4M5.5 10.5 12 4l6.5 6.5', slight: 'M8 21v-6.5L17 5.5M9.5 5H17.5V13', turn: 'M6.5 21V12.5a3.5 3.5 0 0 1 3.5-3.5H20M14 3l6 6-6 6',
    sharp: 'M6.5 21V4.5L18 17M18.5 8.5V17.5H9.5', uturn: 'M6.5 21V9.5a5 5 0 0 1 10 0V18M11.5 13.5l5 5 5-5', arrive: 'M6 21V4h12l-3.5 4.5L18 13H6', rest: 'M5 9h11v6.5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4ZM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2.5M12.5 3v2.5',
  };
  const shape = s => s.type === 'arrive' ? ['arrive', false] : [/uturn/.test(s.modifier) ? 'uturn' : /sharp/.test(s.modifier) ? 'sharp' : /slight/.test(s.modifier) ? 'slight' : /left|right/.test(s.modifier) ? 'turn' : 'straight', /left|uturn/.test(s.modifier || '')];
  function arrow(s) {
    const [k, flip] = shape(s), ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', PATH[k]); if (flip) p.setAttribute('transform', 'matrix(-1 0 0 1 24 0)');
    svg.append(p);
    return svg;
  }
  // 헷갈리는 갈림길은 화살표 대신 실제로 갈라진 모양을 그린다. 갈 길은 굵고 환하게, 다른 길은 흐리게.
  function junction(s, branches) {
    const merge = s.type === 'merge' && /left|right/.test(s.modifier || ''), list = branches.filter(b => Math.abs(b.rel) < 150);
    if (!merge && (list.length < 2 || !list.some(b => b.me))) return arrow(s);
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), add = (d, me) => { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('class', me ? 'mine' : 'other'); svg.append(p); };
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    if (merge) {
      const f = /left/.test(s.modifier) ? x => x : x => 24 - x;
      add(`M${f(7)} 23V3`); add(`M${f(18)} 23C${f(18)} 15 ${f(7)} 17 ${f(7)} 10V2M${f(2.5)} 6.5 ${f(7)} 2 ${f(11.5)} 6.5`.replace(/M(\S+) 7 /, 'M$1 7L'), true);
      return svg;
    }
    // 실제 각도는 10도 남짓이라 그대로 그리면 겹친다. 이웃한 길은 적어도 64도 벌린다.
    const a = list.map(b => b.rel); for (let i = 1; i < a.length; i++) a[i] = Math.max(a[i], a[i - 1] + 64);
    const wide = list.every(b => Math.abs(b.rel) < 60), mid = s.modifier === 'straight' ? a[list.findIndex(b => b.me)] : wide ? (a[0] + a[a.length - 1]) / 2 : 0, end = (i, r) => { const t = (a[i] - mid) * Math.PI / 180; return [12 + r * Math.sin(t), 13.5 - r * Math.cos(t)]; }, n = v => v.toFixed(1);
    list.forEach((b, i) => { if (!b.me) { const [x, y] = end(i, 11.5); add(`M12 13.5 ${n(x)} ${n(y)}`); } });
    const k = list.findIndex(b => b.me), [x, y] = end(k, 12), t = (a[k] - mid) * Math.PI / 180, tip = d => `${n(x - 4.5 * Math.sin(t + d))} ${n(y + 4.5 * Math.cos(t + d))}`;
    add(`M12 23V13.5L${n(x)} ${n(y)}M${tip(.75)}L${n(x)} ${n(y)}L${tip(-.75)}`, true);
    return svg;
  }
  const MARK = { 다리: 'M1.5 16.5h21M7 4v16M17 4v16M7 5C9 13 15 13 17 5M7 5 2 13M17 5l5 8', 터널: 'M3 20v-7a9 9 0 0 1 18 0v7M8 20v-6a4 4 0 0 1 8 0v6M2 20h20', 나들목: 'M12 22V4M12 15c0-5 7-3 7-10M15.5 8 19 4.5 22 8', 요금소: 'M4 20V6h7v14M4 11h7M11 9h11M2 20h20M18 9v4' };
  function mark(kind) {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'sign'); p.setAttribute('d', MARK[kind] || MARK.나들목); svg.append(p); return svg;
  }
  function canvas(w, h, draw) {
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    c.width = w * 2; c.height = h * 2; g.scale(2, 2); g.lineCap = g.lineJoin = 'round'; draw(g);
    return g.getImageData(0, 0, w * 2, h * 2);
  }
  const box = (g, x, y, w, h, r, fill) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); };
  const empty = { type: 'FeatureCollection', features: [] };
  const set = (map, id, features) => map.getSource(id)?.setData({ type: 'FeatureCollection', features });
  const line = (pts, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: pts.map(p => [p.lon, p.lat]) } });
  const point = (p, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });

  function init(map) {
    for (const k of Object.keys(PATH)) for (const flip of [false, true]) map.addImage(`arrow-${k}-${flip}`, canvas(20, 20, g => {
      if (flip) { g.translate(20, 0); g.scale(-1, 1); }
      g.scale(20 / 24, 20 / 24); g.strokeStyle = '#fff'; g.lineWidth = 3.4; g.stroke(new Path2D(PATH[k]));
    }), { pixelRatio: 2 });
    for (const [name, fill] of [['plate', COLOR.sign], ['plate-end', COLOR.route]]) map.addImage(name, canvas(40, 30, g => {
      box(g, 0, 0, 40, 30, 10, '#ffffffd0'); box(g, 1.5, 1.5, 37, 27, 8.5, fill);
    }), { pixelRatio: 2, stretchX: [[20, 60]], stretchY: [[20, 40]], content: [18, 10, 62, 42] });
    for (const [name, fill, edge, ink] of [['warn-3', COLOR.danger, COLOR.danger, '#fff'], ['warn-2', '#ffc61a', '#cf1f2e', '#1b1e1f']]) map.addImage(name, canvas(36, 33, g => {
      const t = new Path2D('M18 5 32 28.5H4Z');
      g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke(t); g.fillStyle = fill; g.fill(t); g.lineWidth = 3.2; g.strokeStyle = edge; g.stroke(t);
      g.lineWidth = 3.6; g.strokeStyle = ink; g.stroke(new Path2D('M18 13v7M18 24.5v.1'));
    }), { pixelRatio: 2 });
    map.addImage('chevron', canvas(14, 14, g => { g.strokeStyle = '#fff'; g.lineWidth = 2.6; g.stroke(new Path2D('M5 3l5 4-5 4')); }), { pixelRatio: 2 });
    for (const id of ['r-alt', 'r-line', 'r-done', 'r-caution', 'r-signs', 'r-warn']) map.addSource(id, { type: 'geojson', data: empty });
    const w = k => ['interpolate', ['linear'], ['zoom'], 6, 4 * k, 13, 7 * k, 17, 15 * k], round = { 'line-cap': 'round', 'line-join': 'round' };
    const add = (id, source, color, k, extra = {}) => map.addLayer({ id, type: 'line', source, layout: round, paint: { 'line-color': color, 'line-width': w(k), ...extra } });
    add('r-alt-edge', 'r-alt', '#fff', 1.3);
    add('r-alt', 'r-alt', '#6d7b80', .9);
    add('r-done', 'r-done', COLOR.done, .8);
    add('r-edge', 'r-line', COLOR.edge, 1.7);
    add('r-line', 'r-line', COLOR.route, 1);
    add('r-caution', 'r-caution', ['match', ['get', 'level'], 3, COLOR.danger, COLOR.warn], 1);
    map.addLayer({ id: 'r-way', type: 'symbol', source: 'r-line', minzoom: 12, layout: { 'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': 'chevron', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    map.addLayer({ id: 'r-turn', type: 'circle', source: 'r-signs', minzoom: 12, filter: ['!', ['get', 'end']], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-width': 3, 'circle-stroke-color': '#1b1e1f' } });
    const font = ['Noto Sans Bold'];
    map.addLayer({ id: 'r-warn', type: 'symbol', source: 'r-warn', layout: {
      'icon-image': ['concat', 'warn-', ['get', 'level']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 8, .75, 16, 1.15], 'icon-padding': 0, 'symbol-sort-key': ['-', 0, ['get', 'level']],
      'text-field': ['step', ['zoom'], '', 14, ['get', 'name']], 'text-font': font, 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-max-width': 9, 'text-optional': true,
    }, paint: { 'text-color': '#1b1e1f', 'text-halo-color': '#fff', 'text-halo-width': 2 } });
    map.addLayer({ id: 'r-signs', type: 'symbol', source: 'r-signs', layout: {
      'icon-image': ['case', ['get', 'end'], 'plate-end', 'plate'], 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 3, 1, 3], 'symbol-sort-key': ['get', 'rank'],
      'text-field': ['case', ['get', 'end'], ['get', 'name'], ['format', ['image', ['get', 'arrow']], {}, ['concat', ' ', ['get', 'name']], {}]],
      'text-font': font, 'text-size': 15, 'text-max-width': 30, 'text-variable-anchor': ['bottom', 'left', 'right', 'top'], 'text-radial-offset': 1.5, 'text-justify': 'auto', 'icon-padding': 4,
    }, paint: { 'text-color': '#fff' } });
  }
  // 경로에서 주의할 곳의 앞뒤를 색으로 칠한다. 자동차는 미리 줄여야 하므로 앞쪽을 더 길게 잡는다.
  function spans(items, mode, total) {
    const [before, after] = (mode === 'car' ? [150, 40] : [30, 10]).map(m => Math.min(m, total * .04)); // 짧은 길이 온통 노랗게 되지 않게
    return items.filter(i => i.level > 1).map(i => ({ level: i.level, from: Math.max(0, i.from ?? i.along - before), to: Math.min(total, (i.last ?? i.along) + after) })).filter(s => s.to > s.from).sort((a, b) => a.level - b.level);
  }
  function signs(route, to, from) {
    const out = [];
    route.steps.forEach((s, i) => {
      if (/depart|arrive/.test(s.type)) return;
      const [k, flip] = shape(s), name = s.dest || s.road || { straight: '직진', turn: flip ? '좌회전' : '우회전', slight: flip ? '왼쪽 길' : '오른쪽 길', sharp: flip ? '크게 좌회전' : '크게 우회전', uturn: '유턴' }[k];
      out.push({ at: s.at, arrow: `arrow-${k}-${flip}`, name: (s.exit ? s.exit + ' 출구 ' : '') + name, end: false, rank: s.dest ? 1 : /ramp|fork/.test(s.type) ? 2 : s.road ? 3 : 4, step: i });
    });
    const short = n => n && n.length > 12 ? n.slice(0, 11) + '…' : n; // 긴 이름표는 지도 밖으로 잘린다
    return [{ at: 0, name: short(from) || '출발', end: true, rank: 0 }, { at: route.total, name: short(to) || '도착', end: true, rank: 0 }, ...out];
  }
  function draw(map, T, C, nav, items, along = 0) {
    if (!nav?.route) return ['r-alt', 'r-line', 'r-done', 'r-caution', 'r-signs', 'r-warn'].forEach(id => set(map, id, []));
    const { route, mode } = nav, at = Math.min(along, route.total - 1);
    set(map, 'r-line', [line(T.slice(route, at, route.total))]);
    set(map, 'r-alt', (nav.choices || []).filter(c => !c.now).map(c => line(c.route.pts)));
    set(map, 'r-done', at > 0 ? [line(T.slice(route, 0, at))] : []);
    set(map, 'r-caution', spans(items, mode, route.total).filter(s => s.to > at).map(s => line(T.slice(route, Math.max(at, s.from), s.to), { level: s.level })));
    const rests = (nav.rests || []).filter(r => r.full).map(r => ({ at: r.along, arrow: 'arrow-rest-false', name: r.name, end: false, rank: 6 }));
    set(map, 'r-signs', [...signs(route, nav.to.name, nav.from?.name), ...rests].filter(s => s.at >= at && !(s.at === 0 && along)).map(({ at, ...s }) => point(C.pointAt(route, at), s)));
    // 갈림길 주의는 그 자리의 이정표와 길 색으로 보이므로 삼각형을 겹쳐 그리지 않는다.
    set(map, 'r-warn', items.filter(i => i.level > 1 && i.along >= at - 20 && !i.move).map(i => point(i, { level: i.level, name: i.title.replace(/^사고다발지: .*/, '사고다발지'), id: i.id })));
  }
  // 밤에는 흰 테두리와 이름표 둘레를 어둡게 바꾼다.
  function theme(map, dark) {
    const p = (id, k, v) => map.getLayer(id) && map.setPaintProperty(id, k, v);
    p('r-edge', 'line-color', dark ? '#0a1633' : COLOR.edge); p('r-alt-edge', 'line-color', dark ? '#0a0c10' : '#fff'); p('r-done', 'line-color', dark ? '#4a5261' : COLOR.done);
    p('r-line', 'line-color', dark ? '#3d82ff' : COLOR.route);
    p('r-warn', 'text-color', dark ? '#fff' : '#0a0c10'); p('r-warn', 'text-halo-color', dark ? '#0a0c10' : '#fff');
  }
  const api = { init, theme, draw, spans, signs, shape, arrow, mark, junction, COLOR };
  if (typeof module !== 'undefined') module.exports = api; else root.RouteMap = api;
})(this);
