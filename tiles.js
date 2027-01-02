// 배경 지도 타일(MVT)에서 가게·시설 점만 꺼낸다. 화면에 보이지 않는 목적지 주변도 볼 수 있고, 공용 검색 서버가 막혀도 된다.
(function (root) {
  const utf = new TextDecoder(), Z = 14;
  // 프로토콜 버퍼의 칸을 차례로 읽는다. f(번호, 값, 종류)
  function fields(b, f) {
    let i = 0;
    const int = () => { let r = 0, m = 1, c; do { if (i >= b.length) throw new Error('타일이 잘렸습니다'); c = b[i++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; };
    while (i < b.length) {
      const k = int(), n = Math.floor(k / 8), t = k % 8;
      if (t === 0) f(n, int(), t);
      else if (t === 2) { const size = int(); if (i + size > b.length) throw new Error('타일이 잘렸습니다'); f(n, b.subarray(i, i += size), t); }
      else if (t === 1 || t === 5) { f(n, b.subarray(i, i += t === 1 ? 8 : 4), t); }
      else throw new Error('모르는 타일 형식');
    }
  }
  const ints = b => { const out = []; let r = 0, m = 1; for (const c of b) { r += (c & 127) * m; m *= 128; if (c < 128) { out.push(r); r = 0; m = 1; } } return out; };
  const zig = n => n % 2 ? -(n + 1) / 2 : n / 2;
  const tileOf = (lat, lon) => { const n = 2 ** Z; return [(lon + 180) / 360 * n, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n]; };
  function points(buffer, x, y) {
    const out = [], n = 2 ** Z;
    fields(new Uint8Array(buffer), (k, layer) => {
      if (k !== 3) return;
      let name = '', size = 4096; const keys = [], values = [], feats = [];
      fields(layer, (k, v) => {
        if (k === 1) name = utf.decode(v); else if (k === 2) feats.push(v); else if (k === 3) keys.push(utf.decode(v)); else if (k === 5) size = v;
        else if (k === 4) { let s; fields(v, (k, x, t) => { s = k === 1 ? utf.decode(x) : t === 0 ? x : undefined; }); values.push(s); }
      });
      if (name !== 'poi') return;
      for (const f of feats) {
        let tags = [], type = 0, geo = [];
        fields(f, (k, v) => { if (k === 2) tags = ints(v); else if (k === 3) type = v; else if (k === 4) geo = ints(v); });
        if (type !== 1 || geo.length < 3) continue;
        const p = {}; for (let i = 0; i + 1 < tags.length; i += 2) p[keys[tags[i]]] = values[tags[i + 1]];
        const lon = (x + zig(geo[1]) / size) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + zig(geo[2]) / size) / n))) * 180 / Math.PI;
        out.push({ lat, lon, name: p['name:ko'] || p.name || '', kind: p.subclass || '' });
      }
    });
    return out;
  }
  // p에서 radius(m) 안의 시설. url은 {z}/{x}/{y} 꼴의 타일 주소.
  async function near(url, p, radius, kind, get) {
    const dy = radius / 111320, dx = dy / Math.cos(p.lat * Math.PI / 180), [x0, y0] = tileOf(p.lat + dy, p.lon - dx).map(Math.floor), [x1, y1] = tileOf(p.lat - dy, p.lon + dx).map(Math.floor), jobs = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(get(url.replace('{z}', Z).replace('{x}', x).replace('{y}', y)).then(b => points(b, x, y)));
    const got = await Promise.allSettled(jobs), ok = got.filter(r => r.status === 'fulfilled');
    if (!ok.length) throw got[0].reason;
    const m = q => Math.hypot((q.lat - p.lat) * 111320, (q.lon - p.lon) * 111320 * Math.cos(p.lat * Math.PI / 180));
    return ok.flatMap(r => r.value).filter(q => q.kind === kind).map(q => ({ ...q, d: m(q) })).filter(q => q.d <= radius).sort((a, b) => a.d - b.d);
  }
  root.Tiles = { near, points, tileOf };
  if (typeof module !== 'undefined') module.exports = root.Tiles;
})(typeof self !== 'undefined' ? self : globalThis);
