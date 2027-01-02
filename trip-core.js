// 경로 위의 위험과 헷갈리는 지점을 찾는 계산. 화면과 무관하며 node 테스트에서도 쓴다.
// 항목(item): { id, kind, level(1 참고, 2 주의, 3 경고), along(출발점에서 m), lat, lon, title, text, source }
(function (root) {
  const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
  const KX = lat => 111320 * Math.cos(lat * Math.PI / 180), KY = 111320;

  // 점에서 경로까지 가장 가까운 곳. near(m)보다 먼 구간은 건너뛴다.
  function nearest(route, p, near = 200) {
    const kx = KX(p.lat), dLat = near / KY, dLon = near / kx;
    let best = null;
    for (let i = 1; i < route.pts.length; i++) {
      const a = route.pts[i - 1], b = route.pts[i];
      if (Math.min(a.lat, b.lat) - dLat > p.lat || Math.max(a.lat, b.lat) + dLat < p.lat || Math.min(a.lon, b.lon) - dLon > p.lon || Math.max(a.lon, b.lon) + dLon < p.lon) continue;
      const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * KY, dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * KY;
      const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const off = Math.hypot(ax + f * dx, ay + f * dy);
      if (!best || off < best.off) best = { off, along: route.cum[i - 1] + f * (route.cum[i] - route.cum[i - 1]) };
    }
    return best && best.off <= near ? best : null;
  }

  // 질의 길이를 줄이기 위해 일정 간격 안에서 꺾이는 점만 남긴다(Douglas–Peucker).
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const a = pts[0], b = pts[pts.length - 1], kx = KX(a.lat), bx = (b.lon - a.lon) * kx, by = (b.lat - a.lat) * KY, len = bx * bx + by * by;
    let far = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const x = (pts[i].lon - a.lon) * kx, y = (pts[i].lat - a.lat) * KY, f = len ? Math.max(0, Math.min(1, (x * bx + y * by) / len)) : 0;
      const d = Math.hypot(x - f * bx, y - f * by);
      if (d > far) { far = d; at = i; }
    }
    return far <= tol ? [a, b] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
  }
  function slice(route, from, to) {
    const mid = route.pts.filter((_, i) => route.cum[i] > from && route.cum[i] < to);
    return [C.pointAt(route, from), ...mid, C.pointAt(route, to)];
  }

  // b가 a와 사실상 같은 길인지: b 위의 점 가운데 97% 넘게 a에서 40m 안에 있으면 같다고 본다.
  function sameRoad(a, b) {
    let hit = 0;
    for (let i = 0; i < 80; i++) if (nearest(a, C.pointAt(b, b.total * i / 79), 40)) hit++;
    return hit >= 78;
  }
  function hazardQuery(route, mode, from, to) {
    const line = simplify(slice(route, from, to), 6).map(p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',');
    const a = r => `(around:${r},${line})`;
    const q = [
      `node["traffic_calming"]${a(12)}`, `node["hazard"]${a(20)}`, `way["hazard"]${a(12)}`,
      `node["railway"~"^(level_crossing|crossing|tram_level_crossing)$"]${a(12)}`,
      `way["highway"="construction"]${a(15)}`, `way["landuse"="construction"]${a(15)}`,
      `way["highway"]["surface"~"^(unpaved|gravel|fine_gravel|pebblestone|dirt|earth|ground|sand|mud|grass|cobblestone|unhewn_cobblestone|sett)$"]${a(10)}`,
      `way["highway"]["smoothness"~"^(bad|very_bad|horrible|very_horrible|impassable)$"]${a(10)}`,
      `nwr["amenity"~"^(school|kindergarten)$"]${a(60)}`,
    ];
    if (mode === 'car') q.push(`node["highway"="speed_camera"]${a(15)}`, `way["highway"]["maxheight"]${a(8)}`, `way["highway"]["maxspeed"]${a(8)}`);
    else q.push(`way["highway"="steps"]${a(8)}`, `node["crossing"~"^(uncontrolled|unmarked|zebra)$"]${a(10)}`, `way["highway"]["tunnel"="yes"]${a(8)}`);
    return `[out:json][timeout:25];(${q.join(';')};);out tags geom;`;
  }

  // 경로가 실제로 지나는 길의 제한속도 구간. 경로와 지도가 같은 선을 쓰므로 4m 안에서 나란한 길만 인정하고,
  // 겹친 길의 값이 서로 다르면 모르는 것으로 둔다.
  const kmh = v => /^\d{2,3}$/.test(v || '') ? +v : null;
  function limits(json, route, from, to) {
    const segs = [], out = [];
    for (const w of json.elements || []) {
      if (w.type !== 'way' || !w.tags?.maxspeed && !w.tags?.['maxspeed:forward']) continue;
      const g = (w.geometry || []).filter(Boolean), t = w.tags;
      for (let i = 1; i < g.length; i++) segs.push({ a: g[i - 1], b: g[i], dir: C.bearing(g[i - 1], g[i]), ahead: kmh(t['maxspeed:forward'] || t.maxspeed), back: kmh(t['maxspeed:backward'] || t.maxspeed) });
    }
    const near = 4 / KY;
    for (let d = from; d <= to; d += 20) {
      const p = C.pointAt(route, d), kx = KX(p.lat), nx = 4 / kx, dir = C.bearing(C.pointAt(route, d - 4), C.pointAt(route, d + 4)), hits = new Set();
      for (const s of segs) {
        if (Math.min(s.a.lat, s.b.lat) - near > p.lat || Math.max(s.a.lat, s.b.lat) + near < p.lat || Math.min(s.a.lon, s.b.lon) - nx > p.lon || Math.max(s.a.lon, s.b.lon) + nx < p.lon) continue;
        const turn = Math.abs((s.dir - dir + 540) % 360 - 180), same = turn < 25;
        if (!same && turn < 155) continue;
        const ax = (s.a.lon - p.lon) * kx, ay = (s.a.lat - p.lat) * KY, dx = (s.b.lon - s.a.lon) * kx, dy = (s.b.lat - s.a.lat) * KY;
        const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(ax + f * dx, ay + f * dy) <= 4) hits.add(same ? s.ahead : s.back);
      }
      const v = hits.size === 1 ? [...hits][0] : null, last = out[out.length - 1];
      if (!v) continue;
      if (last && last.kmh === v && d - last.to <= 40) last.to = d; else out.push({ from: d, to: d, kmh: v });
    }
    return out;
  }
  const limitAt = (list, along) => list.find(x => along >= x.from - 10 && along <= x.to + 10)?.kmh ?? null;
  // 넘으면 바로 over. 말은 3km/h 넘게 3초 이상 이어질 때, 계속 넘으면 1분마다. 제한이 바뀌면 줄일 시간을 준다.
  function speeding(st, v, limit, now, again = 60000) {
    if (limit !== st.limit) Object.assign(st, { limit, since: 0, said: -Infinity });
    const over = limit != null && v != null && Math.round(v) > limit;
    if (!over || v <= limit + 3) st.since = 0; else st.since ||= now;
    const warn = !!st.since && now - st.since >= 3000 && now - st.said >= again;
    if (warn) st.said = now;
    return { over, warn };
  }

  // 길(way)이 경로와 실제로 겹치는 구간. 가로지르기만 하는 길은 null.
  function overlap(route, geom, width) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < geom.length; i++) {
      const a = geom[i - 1], b = geom[i], n = Math.max(1, Math.ceil(C.distance(a, b) / 8));
      for (let k = 0; k <= n; k++) {
        const hit = nearest(route, { lat: a.lat + (b.lat - a.lat) * k / n, lon: a.lon + (b.lon - a.lon) * k / n }, width);
        if (hit) { lo = Math.min(lo, hit.along); hi = Math.max(hi, hit.along); }
      }
    }
    return hi - lo >= 20 ? { from: lo, to: hi } : null;
  }

  const len = m => m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)}m` : `${(m / 1000).toFixed(1)}km`;
  function classify(t, mode) {
    if (t.highway === 'construction') return ['공사', 3, '도로 공사 구간', '공사 중인 길과 가까이 지납니다. 우회로나 임시 통로가 있을 수 있습니다.'];
    if (t.landuse === 'construction') return ['공사', 2, '공사장 옆', '공사장 옆을 지납니다. 드나드는 차량과 임시 시설물을 살피세요.'];
    if (/crossing/.test(t.railway || '')) return ['건널목', 3, '철도 건널목', '철길을 건넙니다. 차단기와 경보를 확인하세요.'];
    if (t.hazard) return ['위험 표지', 2, '위험 표지 구간', `위험 정보가 등록된 곳입니다(${t.hazard}).`];
    if (t.traffic_calming) return /bump|hump|table|cushion|rumble/.test(t.traffic_calming) || t.traffic_calming === 'yes'
      ? ['요철·노면', mode === 'car' ? 2 : 1, '과속방지턱', '바닥에 턱이 있습니다.'] : ['요철·노면', 1, '감속 시설', '길이 좁아지거나 굽는 감속 시설이 있습니다.'];
    if (t.highway === 'steps') return ['계단·지하', 2, '계단', `계단이 있습니다${t.step_count ? `(약 ${t.step_count}단)` : ''}. 유모차나 휠체어는 다른 길이 필요합니다.`];
    if (t.highway === 'speed_camera') return ['단속', 1, '단속 카메라', `단속 카메라가 있습니다${/^\d+$/.test(t.maxspeed || '') ? `. 제한속도 시속 ${t.maxspeed}km` : ''}.`];
    if (t.maxheight && /^[\d.]+/.test(t.maxheight)) return parseFloat(t.maxheight) <= 3.5 ? ['시설 제한', 2, '높이 제한', `높이 제한 ${t.maxheight}m 구간입니다.`] : null;
    if (/bad|horrible|impassable/.test(t.smoothness || '')) return ['요철·노면', 2, '거친 노면', '노면 상태가 나쁜 것으로 등록된 구간입니다.'];
    if (t.surface && t.highway) return ['요철·노면', 2, /cobble|sett/.test(t.surface) ? '돌바닥' : '비포장 구간', /cobble|sett/.test(t.surface) ? '울퉁불퉁한 돌바닥입니다.' : '포장되지 않은 바닥입니다. 비가 오면 미끄러울 수 있습니다.'];
    if (t.tunnel === 'yes' && t.highway) return ['계단·지하', 1, '지하·터널 통로', '지하나 터널 구간입니다. 위치 신호가 끊길 수 있습니다.'];
    if (t.amenity) return ['어린이', 1, '학교 주변', `${t.name || '학교'} 주변입니다. 어린이를 살피세요.`];
    if (t.crossing) return ['횡단', 1, '신호 없는 횡단보도', '신호등이 없는 횡단보도입니다. 차를 확인하고 건너세요.'];
    return null;
  }
  function fromOsm(json, route, mode) {
    const out = [];
    for (const e of json.elements || []) {
      const c = classify(e.tags || {}, mode);
      if (!c) continue;
      const geom = e.geometry || (e.members || []).flatMap(m => m.geometry || []);
      const along = e.type !== 'node' && e.tags.highway && e.tags.highway !== 'construction' && e.tags.highway !== 'steps';
      let at, to = null;
      if (along) {
        // 차도 옆 산책로나 골목의 바닥을 내 길의 것으로 알리지 않는다
        if (mode === 'car' && /^(footway|path|cycleway|pedestrian|bridleway|corridor|platform)$/.test(e.tags.highway)) continue;
        const o = overlap(route, geom.filter(Boolean), mode === 'car' ? 4 : 10);
        if (!o) continue;
        at = o.from; to = o.to;
      } else {
        const pts = e.type === 'node' ? [e] : geom.filter(Boolean);
        let best = null;
        for (const p of pts) { const h = nearest(route, p, 70); if (h && (!best || h.off < best.off)) best = h; }
        if (!best) continue;
        at = best.along;
      }
      const p = C.pointAt(route, at);
      out.push({ id: e.type + e.id, kind: c[0], level: c[1], title: c[2], text: to && to - at > 30 ? `${len(to - at)} 구간. ${c[3]}` : c[3], along: at, to, ...p, source: 'OpenStreetMap' });
    }
    return out;
  }

  const turn = (a, b) => Math.abs((a - b + 540) % 360 - 180);
  // 갈림길 모양으로 헷갈리기 쉬운 곳을 고른다.
  // 회전·유턴·P턴·진출입·차로 변경 등 손을 써야 하는 곳. 헷갈릴 이유가 있으면 주의로 올린다.
  const side = s => /left/.test(s.modifier || '') ? '왼쪽' : /right/.test(s.modifier || '') ? '오른쪽' : '';
  function moves(route, mode) {
    const out = [], car = mode === 'car', close = car ? 150 : 30, steps = route.steps;
    const sharp = (s, d) => s && /^(turn|end of road|continue)$/.test(s.type) && new RegExp(`^(sharp )?${d}$`).test(s.modifier || '');
    let loop = -1;
    steps.forEach((s, i) => {
      if (/depart|arrive/.test(s.type)) return;
      const { bearings = [], entry = [], out: o } = s.fork || {}, inn = s.fork?.in, why = [], prev = steps[i - 1], next = steps[i + 1];
      let level = 1, from, last, kind = s.modifier === 'uturn' ? '유턴' : /roundabout|rotary/.test(s.type) ? '회전 교차로' : s.type === 'merge' ? '합류' : /ramp/.test(s.type) ? '진출입' : /^(sharp )?left$/.test(s.modifier) ? '좌회전' : /^(sharp )?right$/.test(s.modifier) ? '우회전' : '갈림길';
      const similar = bearings.filter((b, k) => k !== o && k !== inn && entry[k] && turn(b, bearings[o]) <= 50).length;
      if (similar) why.push('비슷한 방향으로 갈라지는 길이 있습니다');
      if (bearings.length >= 5) why.push(`길이 ${bearings.length}갈래로 만납니다`);
      if (kind === '회전 교차로') why.push('나가는 길을 세어야 합니다');
      if (kind === '유턴') why.push('유턴 차로와 허용 신호를 확인하세요');
      const d = sharp(s, 'right') ? 'right' : sharp(s, 'left') ? 'left' : '';
      if (car && d && i > loop && sharp(steps[i + 1], d) && sharp(steps[i + 2], d) && steps[i + 2].at - s.at < 900) {
        kind = 'P턴'; loop = i + 2; last = steps[i + 2].at;
        why.push(`${d === 'right' ? '오른쪽' : '왼쪽'}으로 세 번 돌아 방향을 바꿉니다`);
      }
      // 들어선 쪽과 나갈 쪽이 반대면 그 사이에 차로를 건너가야 한다. 오른쪽에서 합류하면(왼쪽으로 붙음) 오른쪽 차로에 있다.
      const want = side(s), had = prev && !/depart/.test(prev.type) ? (prev.type === 'merge' ? { 왼쪽: '오른쪽', 오른쪽: '왼쪽' }[side(prev)] : side(prev)) : '', gap = prev ? s.at - prev.at : Infinity;
      if (car && kind !== 'P턴' && i > loop && s.type !== 'merge' && want && had && want !== had && gap < (prev.type === 'merge' ? 2500 : 700)) {
        from = prev.at;
        why.unshift(`앞에서 ${had} 차로로 들어선 뒤 ${len(gap)} 안에 ${want} 차로로 옮겨야 합니다`);
        if (!/유턴/.test(kind)) kind = '차로 변경';
      } else if (car && want && /fork|ramp/.test(s.type)) why.push(`미리 ${want} 차로로 옮겨 두세요`);
      if (next && next.type !== 'arrive' && next.at - s.at < close) why.push(`이어서 ${len(next.at - s.at)} 뒤에 ${next.say.replace(/[. ]+$/, '')}`);
      if (/유턴|P턴|차로 변경|회전 교차로/.test(kind) || similar || bearings.length >= 5 || (next && next.type !== 'arrive' && next.at - s.at < close)) level = 2;
      const name = s.dest || s.road, act = /차로 변경/.test(kind) ? `${want} 차로로 변경` : kind;
      out.push({ id: 'j' + i, kind, move: true, level, title: name ? `${act}: ${name}` : act, step: i, short: [s.say, kind === '차로 변경' ? why[0] + '.' : similar ? '비슷한 방향으로 갈라지는 길이 있습니다.' : ''].filter(Boolean).join(' '), text: `${s.text}. ${why.length ? why.join('. ') + '.' : ''}`.trim(), say: why.length ? why.join('. ') + '.' : '', along: s.at, from, last, ...C.pointAt(route, s.at), source: '경로 모양 분석' });
    });
    return out;
  }
  // 사용자가 지난번에 경로를 벗어난 곳
  const troubles = (spots, route) => spots.map((p, i) => ({ p, i, at: nearest(route, p) })).filter(x => x.at && x.at.off < 40).map(({ p, i, at }) => ({ id: 'me' + i, kind: '지난번 벗어난 곳', level: 2, title: '지난번에 길을 벗어난 곳', text: `이 근처에서 ${p.n > 1 ? p.n + '번 ' : ''}경로를 벗어난 적이 있습니다. 표지를 한 번 더 확인하세요.`, say: '표지를 한 번 더 확인하세요.', along: at.along, lat: p.lat, lon: p.lon, source: '내 주행 기록(이 기기)' }));

  // 사고다발지 자료는 0.5도 칸으로 나뉜 파일이다. 경로가 지나는 칸만 받는다.
  const cellOf = (lat, lon) => `${Math.floor(lat * 2)}_${Math.floor(lon * 2)}`;
  function cells(route) {
    const s = new Set();
    for (const p of route.pts) for (const d of [-.0015, .0015]) { s.add(cellOf(p.lat + d, p.lon)); s.add(cellOf(p.lat, p.lon + d)); }
    return [...s];
  }
  // 행: [위도, 경도, 유형, 연도, 지점명, 사고, 사상자, 사망, 중상]. 가까운 지점은 묶어 여러 해의 이력으로 보여 준다.
  function accidents(rows, route, latest = Math.max(...rows.map(r => r[3]))) {
    const hit = [], groups = [];
    for (const r of rows) { const n = nearest(route, { lat: r[0], lon: r[1] }, 100); if (n) hit.push({ r, along: n.along }); }
    hit.sort((a, b) => a.along - b.along);
    for (const h of hit) {
      const g = groups.find(g => C.distance({ lat: g.rows[0][0], lon: g.rows[0][1] }, { lat: h.r[0], lon: h.r[1] }) < 120);
      if (g) g.rows.push(h.r); else groups.push({ along: h.along, rows: [h.r] });
    }
    const sum = (a, i) => a.reduce((t, r) => t + (r[i] || 0), 0), uniq = a => [...new Set(a)];
    return groups.map(g => {
      // 등급은 최근 5년만 본다. 오래전에만 집계된 곳은 참고로 낮춘다.
      const recent = g.rows.filter(r => r[3] > latest - 5), level = sum(recent, 7) || sum(recent, 5) >= 20 ? 3 : recent.length ? 2 : 1;
      const years = uniq(g.rows.map(r => r[3])).sort(), dead = sum(g.rows, 7), types = uniq(g.rows.map(r => r[2]));
      return { id: 'a' + g.rows[0].slice(0, 2), kind: '사고다발지', level, title: `사고다발지: ${(recent[0] || g.rows[0])[4]}`, along: g.along, ...C.pointAt(route, g.along), rows: g.rows,
        text: `${years.length > 1 ? `${years[0]}~${years[years.length - 1]}년` : years[0] + '년'} ${types.join(', ')} 사고다발지로 집계된 곳입니다. 사고 ${sum(g.rows, 5)}건, 사상자 ${sum(g.rows, 6)}명${dead ? `, 사망 ${dead}명` : ''}(유형별 합산).${recent.length ? '' : ' 최근 5년에는 집계되지 않았습니다.'}`,
        say: `${types.join(', ')} 사고가 잦은 곳입니다${sum(recent, 7) ? `. 최근 5년 사망 ${sum(recent, 7)}명` : ''}.`, source: '한국도로교통공단' };
    });
  }
  function history(items) {
    const by = (rows, i) => { const m = new Map(); for (const r of rows) m.set(r[i], (m.get(r[i]) || 0) + r[5]); return [...m]; };
    const rows = items.filter(i => i.rows).flatMap(i => i.rows);
    return { years: by(rows, 3).sort((a, b) => a[0] - b[0]), types: by(rows, 2).sort((a, b) => b[1] - a[1]) };
  }

  // 경로에서 들를 수 있는 휴게소·졸음쉼터. 우리나라는 진행 방향 오른쪽에 있는 것만 들어갈 수 있다.
  function rests(rows, route) {
    const out = [];
    for (const [lat, lon, full, name] of rows) {
      const p = { lat, lon }, n = nearest(route, p, 450);
      if (!n) continue;
      const turn = (C.bearing(C.pointAt(route, n.along), p) - C.bearing(C.pointAt(route, n.along - 40), C.pointAt(route, n.along + 40)) + 540) % 360 - 180;
      if (turn > 0) out.push({ name: name.replace(/\s*[(（]?[가-힣]+\s?방향[)）]?$/, '') || (full ? '휴게소' : '졸음쉼터'), full: !!full, along: n.along, lat, lon });
    }
    return out.sort((a, b) => a.along - b.along || b.full - a.full).filter((r, i, all) => !all.slice(0, i).some(o => r.along - o.along < 400 || (o.name === r.name && r.along - o.along < 2000)));
  }
  const cameras = (list, route) => list.map(v => ({ v, n: nearest(route, v, 80) })).filter(x => x.n && /^https:/.test(x.v.url)).map(({ v, n }) => ({ name: v.name, url: v.url, along: n.along, lat: v.lat, lon: v.lon })).sort((a, b) => a.along - b.along);
  // 국가교통정보센터(ITS) 응답을 앱이 쓰는 모양으로
  function convert(json) {
    const code = json?.header?.resultCode;
    if (code != null && Number(code) !== 0) throw new Error('ITS 오류: ' + JSON.stringify(json.header));
    const body = json?.body ?? json?.response?.body, items = body?.items ?? (Number(body?.totalCount) === 0 ? [] : null);
    if (items == null) throw new Error('ITS 응답 형식이 예상과 다릅니다: ' + Object.keys(json || {}));
    return [].concat(items.item ?? items).map(e => ({ lat: +(+e.coordY).toFixed(5), lon: +(+e.coordX).toFixed(5), type: e.eventType || '돌발', road: e.roadName || '', message: String(e.message || '').slice(0, 200), start: e.startDate || '' })).filter(e => e.lat > 32 && e.lat < 39.5 && e.lon > 124 && e.lon < 132.5);
  }
  function convertCctv(json) {
    const items = json?.response?.data ?? json?.data;
    if (items == null) throw new Error('CCTV 응답 형식이 예상과 다릅니다: ' + Object.keys(json?.response || json || {}));
    return [].concat(items).map(v => ({ lat: +(+v.coordy).toFixed(5), lon: +(+v.coordx).toFixed(5), name: String(v.cctvname || 'CCTV').slice(0, 60), url: String(v.cctvurl || '') })).filter(v => v.lat > 32 && v.lat < 39.5 && v.url.startsWith('https:'));
  }
  function events(list, route) {
    return list.map((e, i) => {
      const n = nearest(route, e, 60);
      return n && { id: `e${e.lat},${e.lon},${e.type}`, live: true, what: e.type, road: e.road || '', kind: '실시간 돌발', level: /사고|공사|통제|재난/.test(e.type) ? 3 : 2, title: `실시간 ${e.type}`, text: [e.road, e.message].filter(Boolean).join(': ') || '돌발 상황이 등록되어 있습니다.', along: n.along, ...C.pointAt(route, n.along), source: '국가교통정보센터' };
    }).filter(Boolean);
  }

  // 경로를 약 30km마다 나눠 그곳을 지날 시각과 함께 돌려준다(최대 12곳).
  function forecastPoints(route, along = 0) {
    const rest = route.total - along, n = Math.min(12, Math.max(1, Math.ceil(rest / 30000)));
    return Array.from({ length: n }, (_, i) => { const at = along + rest * i / n; return { along: at, after: (at - along) / route.total * route.duration, ...C.pointAt(route, at) }; });
  }
  // 각 지점의 시간별 예보에서 지나갈 시각의 값을 고른다. hourly.time은 유닉스 초.
  const atPassing = (points, replies, now) => points.map((p, i) => {
    const h = replies[i]?.hourly, k = h ? h.time.reduce((b, t, j) => Math.abs(t - (now + p.after)) < Math.abs(h.time[b] - (now + p.after)) ? j : b, 0) : -1;
    return k < 0 ? null : { ...p, w: Object.fromEntries(Object.entries(h).map(([key, v]) => [key, v[k]])) };
  }).filter(Boolean);
  const weatherItems = (spots, route) => spots.flatMap((s, i) => {
    const warn = weather(s.w).filter(t => !/어두운|그늘에서/.test(t)), last = weather(spots[i - 1]?.w || {}).join();
    if (!warn.length || (i && warn.every(t => last.includes(t)))) return []; // 같은 날씨가 이어지면 시작하는 곳만
    return [{ id: 'w' + Math.round(s.along), weather: true, kind: '날씨', level: /미끄|결빙|안개|돌풍/.test(warn.join()) ? 2 : 1, title: /눈이/.test(warn.join()) ? '눈 예보 구간' : /비[가]/.test(warn.join()) ? '비 예보 구간' : /안개/.test(warn.join()) ? '안개 예보 구간' : /돌풍/.test(warn.join()) ? '강풍 예보 구간' : '살얼음 주의 구간', text: `지나갈 무렵 ${Math.round(s.w.temperature_2m)}도. ${warn.join('. ')}.`, say: warn.join('. ') + '.', along: s.along, ...C.pointAt(route, s.along), source: 'Open-Meteo 예보' }];
  });
  function weather(c) {
    const w = [], t = c.temperature_2m, wet = c.precipitation > 0 || c.snowfall > 0;
    if (c.snowfall > 0) w.push('눈이 와 바닥이 미끄럽습니다');
    else if (wet && t <= 2) w.push('비가 얼어 결빙될 수 있습니다');
    else if (wet) w.push('비가 와 미끄럽고 시야가 나쁩니다');
    else if (t <= -3) w.push('기온이 낮아 그늘과 다리 위에 살얼음이 남아 있을 수 있습니다');
    if ([45, 48].includes(c.weather_code) || (c.visibility != null && c.visibility < 1000)) w.push('안개로 시야가 짧습니다');
    if (c.wind_gusts_10m >= 50) w.push(`돌풍이 시속 ${Math.round(c.wind_gusts_10m)}km로 강합니다`);
    if (t >= 33) w.push('폭염이니 그늘에서 쉬어 가세요');
    if (c.is_day === 0) w.push('어두운 시간이라 밝은 길과 주변 차량을 살피세요');
    return w;
  }

  // 같은 종류가 가까이 붙어 있으면 하나로 묶는다.
  function merge(items) {
    const out = [];
    for (const i of [...items].sort((a, b) => a.along - b.along || b.level - a.level)) {
      const same = out.find(o => o.title === i.title && i.along - o.last < 60);
      if (same) { same.count++; same.last = i.along; } else out.push({ ...i, count: 1, last: i.last ?? i.along });
    }
    return out;
  }
  // 브리핑에서 먼저 볼 지점: 위험한 순으로 고른 뒤 지나는 순서로 보여 준다.
  // 브리핑할 곳: 급한 것, 내가 고른 것 순. 같은 순위면 이미 고른 곳에서 먼 것부터 골라 경로 전체에 퍼지게 한다.
  function key(items, n = 10) {
    const serious = items.filter(i => i.level > 1 || i.mine), left = serious.length >= 3 ? serious : [...items], out = [];
    const far = i => Math.min(...out.map(o => Math.abs(o.along - i.along)), i.along + 1e7);
    while (left.length && out.length < n) {
      let best = 0;
      left.forEach((i, k) => { const b = left[best]; if ((i.level - b.level || !!i.mine - !!b.mine || far(i) - far(b)) > 0) best = k; });
      out.push(left.splice(best, 1)[0]);
    }
    return out.sort((a, b) => a.along - b.along);
  }
  // ── 길을 기억하게 돕는 이정표: 다리·터널·나들목·요금소와 이름 있는 사거리 ──
  const markQuery = route => {
    const a = r => `(around:${r},${line})`, line = simplify(slice(route, 0, Math.min(route.total, 30000)), 8).map(p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',');
    return `[out:json][timeout:25];(node["highway"="motorway_junction"]["name"]${a(25)};node["barrier"="toll_booth"]${a(25)};node["highway"="traffic_signals"]["name"]${a(25)};node["junction"]["name"]${a(25)};way["highway"]["bridge"]["bridge:name"]${a(8)};way["highway"]["tunnel"]["tunnel:name"]${a(8)};);out tags geom;`;
  };
  const markKind = n => /(지하차도|터널)$/.test(n) ? '터널' : /(대교|고가차도|고가도로|고가교|육교|[가-힣]{2}교)$/.test(n) ? '다리' : /(나들목|분기점|IC|JC)$/i.test(n) ? '나들목' : '';
  // 다리와 터널은 경로에 적힌 도로 이름만으로도 안다. 받은 자료(json)는 있으면 보탠다.
  function marks(route, json) {
    const out = [], put = (name, kind, along, last = along) => { if (!out.some(o => o.name === name && Math.abs(o.along - along) < 1500)) out.push({ id: 'l' + Math.round(along) + name, landmark: true, kind, name, level: 1, title: name, text: kind === '다리' ? '다리를 건넙니다.' : kind === '터널' ? '지하로 들어갑니다. GPS가 잠시 끊길 수 있습니다.' : kind === '요금소' ? '요금소를 지납니다.' : '', along, last, ...C.pointAt(route, along), source: 'OpenStreetMap' }); };
    (route.roads || []).forEach((r, i, all) => { if (/^(다리|터널)$/.test(markKind(r.name))) put(r.name, markKind(r.name), r.at, all[i + 1]?.at ?? r.at); });
    for (const e of json?.elements || []) {
      const t = e.tags || {}, name = t['bridge:name'] || t['tunnel:name'] || t.name || (t.barrier ? '요금소' : '');
      if (!name) continue;
      if (e.type === 'way') { const o = overlap(route, (e.geometry || []).filter(Boolean), 4); if (o) put(name, t['tunnel:name'] ? '터널' : '다리', o.from, o.to); continue; }
      const n = nearest(route, e, 30);
      if (n) put(name, t.barrier ? '요금소' : t.highway === 'motorway_junction' ? '나들목' : '교차로', n.along);
    }
    return out.sort((a, b) => a.along - b.along);
  }
  // 브리핑에서 볼 곳: 실시간 사고·공사 → 빠지고 들어가고 갈라지는 곳 → 위험한 곳 → 큰 이정표. 길이 길수록 조금 더 고른다.
  function briefing(items, landmarks, route, full) {
    const total = route.total, out = [], max = full ? 16 : total < 4000 ? 5 : total < 15000 ? 8 : 11, free = (i, d) => out.every(o => Math.abs(o.along - i.along) >= d);
    const take = (list, n, d) => { for (const i of list) { if (out.length >= max || n <= 0) break; if (free(i, d)) { out.push(i); n--; } } }, by = (a, b) => b.level - a.level || a.along - b.along;
    const tricky = i => i.move && (/진출입|합류|차로 변경|갈림길|유턴|P턴|회전 교차로/.test(i.kind) || i.level > 1);
    take(items.filter(i => i.live).sort(by), full ? 8 : 4, 0);
    take(items.filter(i => i.mine || i.id.startsWith('me')).sort(by), 2, 60);
    // 출구와 입구를 먼저 챙긴다. 놓치면 돌아가는 길이 가장 길다.
    const rank = i => (/진출입|유턴|P턴/.test(i.kind) ? 4 : /차로 변경|회전 교차로/.test(i.kind) ? 2 : /갈림길|합류/.test(i.kind) ? 1 : 0) + i.level;
    take(items.filter(tricky).sort((a, b) => rank(b) - rank(a) || a.along - b.along), full ? 8 : total < 15000 ? 4 : 6, 120);
    take(items.filter(i => i.level > 1 && !i.move && !i.live).sort(by), full ? 6 : 3, 120);
    take(landmarks.filter(l => l.kind !== '교차로'), full ? 4 : 2, 400);
    return out.sort((a, b) => a.along - b.along);
  }
  // '반포대교를 지나 700미터 뒤'처럼, 거리 숫자보다 기억하기 쉬운 자리 말
  const batchim = w => { const c = (w || '').charCodeAt((w || '').length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 > 0; };
  function place(i, landmarks, say) {
    if (i.along < 100) return '출발하자마자';
    const on = landmarks.find(l => l.kind === '교차로' && Math.abs(l.along - i.along) < 45 && l !== i), m = landmarks.filter(l => l !== i && l.kind !== '교차로' && i.along > l.along + 20 && i.along - l.last < 2500).pop();
    if (on) return `${on.name}에서`;
    if (m && i.along < m.last - 30) return `${m.name}에서`;
    if (m && i.along - m.last < 80) return `${m.name}${batchim(m.name) ? '을' : '를'} 지나자마자`;
    return m ? `${m.name}${batchim(m.name) ? '을' : '를'} 지나 ${say(i.along - m.last)} 뒤` : `출발 후 ${say(i.along)}`;
  }
  // 브리핑 비행: 지점 앞 lead(m)에서 시작해 지점에 다가가며 느려진다. t는 0~1, 돌려주는 값은 경로 위 거리.
  const approach = (stop, lead, t) => { const from = Math.max(0, stop - lead), k = 1 - (1 - Math.max(0, Math.min(1, t))) ** 2.2; return from + (stop - from) * k; };
  const ahead = (items, along, within = Infinity) => items.filter(i => i.last >= along - 5 && i.along - along <= within);
  const counts = items => { const m = new Map(); for (const i of items) m.set(i.kind, (m.get(i.kind) || 0) + i.count); return [...m].sort((a, b) => b[1] - a[1]); };

  const api = { convert, convertCctv, nearest, simplify, slice, hazardQuery, overlap, fromOsm, moves, troubles, cellOf, cells, accidents, history, events, cameras, rests, sameRoad, limits, limitAt, speeding, weather, forecastPoints, atPassing, weatherItems, merge, key, markQuery, marks, briefing, place, batchim, approach, ahead, counts, len };
  if (typeof module !== 'undefined') module.exports = api; else root.TripCore = api;
})(this);
