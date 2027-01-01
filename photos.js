// 지점 사진: 위키미디어 공용의 거리 사진과 위키백과의 명소 사진을 모으고, 이 기기에 저장해 다시 쓴다.
(function (root) {
  const DAY = 86400000, KEEP = 60 * DAY, EMPTY = 7 * DAY, MOST = 400, BOX = 'nearby-photos';
  const SKIP = /interview|people|portrait|concert|festival|event|exercise|protest|demonstration|ceremony|food|press|players|actors|interior|museum coll|logo|\bmaps?\b|인물|행사|집회|지도/i;
  const STREET = /street|road|building|intersection|crossing|bridge|expressway|tunnel|거리|도로|로 |교차로|대교|터널|고속/i;
  // 위키미디어 공용 응답 → 사진 목록. text는 HTML을 글자로 바꾸는 함수, dist는 두 점의 거리(m).
  function fromCommons(json, at, text, dist) {
    return Object.values(json?.query?.pages || {}).map(p => {
      const f = p.imageinfo?.[0], m = f?.extmetadata || {}, c = p.coordinates?.[0];
      if (!f?.thumburl || !c || f.mime !== 'image/jpeg') return null;
      const words = p.title + ' ' + (m.Categories?.value || '');
      if (SKIP.test(words)) return null;
      return { from: '위키미디어', url: f.thumburl, page: f.descriptionurl, d: dist(at, c), street: STREET.test(words), year: (text(m.DateTimeOriginal?.value).match(/(19|20)\d\d/) || [''])[0], by: text(m.Artist?.value).slice(0, 40), licence: text(m.LicenseShortName?.value) };
    }).filter(Boolean);
  }
  function fromWiki(json, at, dist) {
    return Object.values(json?.query?.pages || {}).map(p => {
      const c = p.coordinates?.[0];
      if (!p.thumbnail?.source || !p.pageimage || !c || SKIP.test(p.pageimage) || /\.svg|\.png/i.test(p.pageimage)) return null;
      return { from: '위키백과', name: p.title, url: p.thumbnail.source, page: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(p.pageimage), d: dist(at, c), street: false, year: '', by: '', licence: '' };
    }).filter(Boolean);
  }
  const fileOf = u => { try { return decodeURIComponent(u.split('File:')[1] || u).replace(/ /g, '_'); } catch { return u; } };
  // 비슷한 사진만 나오지 않게 고른다: 거리 사진 중 가까운 것, 찍은 사람이 다른 것, 명소 순.
  function choose(list, n = 3) {
    const seen = new Set(), uniq = list.filter(p => { const f = fileOf(p.page); return !seen.has(f) && seen.add(f); });
    const order = [...uniq].sort((a, b) => b.street - a.street || a.d - b.d), out = [];
    const near = order.filter(p => p.from !== '위키백과'), sight = uniq.filter(p => p.from === '위키백과').sort((a, b) => a.d - b.d);
    for (const p of near) if (out.length < (sight.length ? n - 1 : n) && !out.some(o => o.by === p.by && o.year === p.year && Math.abs(o.d - p.d) < 15)) out.push(p);
    for (const p of [...sight, ...near]) if (out.length < n && !out.includes(p)) out.push(p);
    return out;
  }
  const fresh = (row, now) => !!row && now - row.at < (row.list.length ? KEEP : EMPTY);

  // 저장: 목록은 IndexedDB, 사진 파일은 Cache Storage. 둘 다 막혀 있으면 저장 없이 동작한다.
  function store() {
    let db;
    const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open(BOX, 1); r.onupgradeneeded = () => r.result.createObjectStore('spots', { keyPath: 'k' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const run = async (mode, job) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction('spots', mode), q = job(t.objectStore('spots')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
    const urls = new Map();
    return {
      get: k => run('readonly', s => s.get(k)).catch(() => null),
      async put(k, list) {
        await run('readwrite', s => s.put({ k, list, at: Date.now() })).catch(() => {});
        const rows = await run('readonly', s => s.getAll()).catch(() => []);
        for (const r of rows.sort((a, b) => a.at - b.at).slice(0, Math.max(0, rows.length - MOST))) {
          await run('readwrite', s => s.delete(r.k)).catch(() => {});
          const used = new Set(rows.filter(o => o !== r).flatMap(o => o.list.map(p => p.url)));
          for (const p of r.list) if (!used.has(p.url)) await caches.open(BOX).then(c => c.delete(p.url)).catch(() => {});
        }
      },
      // 저장된 파일이 있으면 그것을, 없으면 받아서 저장한 뒤 화면에 쓸 주소를 준다.
      async file(url) {
        if (urls.has(url)) return urls.get(url);
        try {
          const c = await caches.open(BOX);
          let r = await c.match(url);
          if (!r) { r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); await c.put(url, r.clone()).catch(() => {}); }
          const u = URL.createObjectURL(await r.blob()); urls.set(url, u); return u;
        } catch { return url; }
      },
      async count() { const rows = await run('readonly', s => s.getAll()).catch(() => []); return rows.reduce((n, r) => n + r.list.length, 0); },
      async clear() { await run('readwrite', s => s.clear()).catch(() => {}); await caches.delete(BOX).catch(() => {}); urls.clear(); },
    };
  }
  const api = { fromCommons, fromWiki, choose, fresh, store };
  if (typeof module !== 'undefined') module.exports = api; else root.Photos = api;
})(this);
