// 앞 살피기: 걷는 동안 카메라에 비친 것 가운데 길을 막는 것과 다가오는 탈것만 알린다.
// 인식은 scout.html(별도 틀)에서 한다. 여기서는 무엇을 말할지 정하고 화면에 붙인다.
(function (root) {
  const RIDES = ['bicycle', 'motorcycle', 'car', 'bus', 'truck'];
  const BLOCKS = [...RIDES, 'bench', 'chair', 'potted plant', 'fire hydrant', 'parking meter', 'suitcase', 'dog'];
  const WALK = 1.3; // 걷는 속도를 모를 때(m/s)
  const josa = w => (w.charCodeAt(w.length - 1) - 0xac00) % 28 ? '이' : '가';
  const side = x => x < -.5 ? '왼쪽 앞' : x > .5 ? '오른쪽 앞' : '앞';

  // 사물 하나가 지금 알릴 만한가. own: 내 걷는 속도(모르면 null)
  function danger(k, own) {
    if (k.score < .5) return null;
    const speed = own ?? WALK, near = -(k.vz ?? 0); // 나와 가까워지는 속도
    // GPS 속도는 늦게 올라온다. 걷는데 0으로 나와도 서 있는 것을 다가온다고 하지 않게 늘 걸음만큼은 뺀다.
    // 서 있는 것도 내가 걷는 만큼은 가까워지므로 그보다 확실히 빠른 것만 다가오는 것으로 본다
    if (RIDES.includes(k.label) && !k.cut && near - Math.max(speed, WALK) > 1 && k.z < 20 && k.z / near < 3.5 && Math.abs(k.x) < 1.5 + k.z * .05) return 'coming';
    // 화면에서 잘린 것은 실제로는 계산보다 더 가깝다. 멈춰 서 있으면 부딪힐 일이 없다
    if (BLOCKS.includes(k.label) && speed > .3 && k.z < 4 && Math.abs(k.x) < .7 && near > -.3) return 'block';
    return null;
  }
  const words = (k, kind) => kind === 'coming' ? `${side(k.x)}에서 ${k.name}${josa(k.name)} 다가옵니다.` : `${k.cut || k.z < 1.5 ? '바로' : Math.round(k.z) + '미터'} 앞에 ${k.name}${josa(k.name)} 있습니다.`;

  // 잠깐 잘못 읽은 것은 넘기고(0.4초 이상 이어질 때만), 같은 것을 되풀이하지 않는다.
  function Judge() {
    let since = new Map(), told = new Map(), kinds = {}, last = -99;
    return function (tracks, t, own) {
      const now = new Map(), list = [];
      for (const k of tracks) {
        const kind = danger(k, own); if (!kind) continue;
        const key = k.id + kind, s = since.get(key) ?? { t, n: 0 }; s.n++; now.set(key, s);
        if (s.n < 3 || t - s.t < .4 || told.get(k.id) === 'coming' || told.get(k.id) === kind) continue;
        list.push({ k, kind, by: kind === 'coming' ? k.z / -k.vz : 10 + k.z });
      }
      since = now;
      const top = list.sort((a, b) => a.by - b.by)[0];
      if (!top) return null;
      const { k, kind } = top, same = kind + k.label; // 번호가 새로 붙은 같은 물건일 수 있다
      if (t - last < (kind === 'coming' ? 2 : 6) || t - (kinds[same] ?? -99) < (kind === 'coming' ? 6 : 15)) return null;
      last = kinds[same] = t; told.set(k.id, kind);
      return { id: k.id, kind, text: words(k, kind) };
    };
  }
  // ‘뭐가 보여’의 대답
  function summary(tracks) {
    if (!tracks.length) return '카메라에서 알아본 것이 없습니다. 없다는 뜻은 아니니 직접 살펴 주세요.';
    const n = {}; for (const k of tracks) n[k.name] = (n[k.name] || 0) + 1;
    const near = tracks.filter(k => !k.cut && k.z > 0).sort((a, b) => a.z - b.z)[0];
    return `카메라에 ${Object.entries(n).map(([a, c]) => `${a} ${c}`).join(', ')} 보입니다.${near ? ` 가장 가까운 것은 약 ${Math.max(1, Math.round(near.z))}미터 앞 ${near.name}입니다.` : ''}`;
  }
  // 말로 켜고 끄기. 단속 카메라나 CCTV 이야기는 아니다
  function order(text) {
    if (/단속|과속|cctv|씨씨티비/i.test(text)) return null;
    if (/(카메라|앞|길).*(뭐|무엇|무어).*(보여|보이|비쳐)/.test(text)) return 'what';
    if (!/카메라|앞\s?(을|길)?\s?살/.test(text)) return null;
    return /꺼|끄|그만|중지|하지\s?마/.test(text) ? 'off' : /켜|시작|살펴|살피/.test(text) ? 'on' : null;
  }

  function Scout({ $, warn, tell, speed }) {
    let allowed = false, on = false, frame = null, judge = null, seen = [], seenAt = 0, told = 0, warned = false, low = 0, timer = 0;
    const note = (t, hot = false) => { $('scoutText').textContent = t; $('scout').classList.toggle('hot', hot); };
    function draw() { $('scoutOn').hidden = !allowed || on; $('scout').hidden = !on; }
    function open() {
      if (frame) return;
      judge = Judge(); seen = []; seenAt = 0; note('카메라 켜는 중');
      frame = Object.assign(document.createElement('iframe'), { src: 'scout.html' + (new URLSearchParams(location.search).has('cpu') ? '?cpu' : ''), allow: 'camera', title: '앞을 비추는 카메라 화면', tabIndex: -1 });
      $('scoutView').replaceChildren(frame);
    }
    function close() { frame?.contentWindow?.stopCamera?.(); frame?.remove(); frame = null; seen = []; }
    function start() {
      if (on) return;
      if (!allowed) return tell('앞 살피기는 걷기 안내 중에 쓸 수 있습니다.');
      if (!navigator.mediaDevices?.getUserMedia) return tell('이 브라우저에서는 카메라를 쓸 수 없습니다.');
      try { DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch {} // 아이폰은 누른 순간에만 물을 수 있다
      on = true; warned = false; draw(); open();
    }
    function stop() { clearTimeout(timer); on = false; close(); draw(); }
    addEventListener('message', e => {
      if (!frame || e.source !== frame.contentWindow || e.origin !== location.origin) return;
      const m = e.data;
      if (m.type === 'state') return note(m.text);
      if (m.type === 'fail') { stop(); return tell(m.text); }
      if (m.type !== 'seen') return;
      if (!seenAt) { note('앞을 비춰 주세요'); if (!warned) { warned = true; tell('앞을 살핍니다. 계단, 턱, 기둥은 알아보지 못하니 눈으로 꼭 확인하세요.', true); } }
      seen = m.tracks; seenAt = m.t;
      const hit = judge(seen, m.t, speed());
      if (hit) { told = m.t; note(hit.text, true); frame.contentWindow.mark?.(hit.id); warn(hit.text, hit.kind === 'coming'); }
      else if (m.t - told > 4) note(low > 8 ? '휴대폰을 세워 주세요' : seen.length ? `${seen.length}개 보는 중` : '살피는 중');
    });
    // 휴대폰을 눕혀 땅만 비추면 앞을 볼 수 없다. 뒤 카메라가 35도 넘게 아래를 향하는지 센다
    addEventListener('deviceorientation', e => {
      if (!on || e.beta === null) return;
      const d = Math.PI / 180, down = Math.asin(Math.cos(e.beta * d) * Math.cos(e.gamma * d)) / d;
      low = Math.max(0, Math.min(30, low + (down > 35 ? 1 : -1)));
    });
    // 다른 앱에 가 있는 동안은 카메라를 끄고, 돌아오면 다시 켠다
    document.addEventListener('visibilitychange', () => { if (document.hidden) close(); else if (on) timer = setTimeout(() => { if (on) open(); }, 300); });
    $('scoutOn').onclick = start;
    $('scoutOff').onclick = stop;
    return {
      allow(yes) { allowed = yes; if (!yes && on) stop(); draw(); },
      obey(text) {
        const what = order(text); if (!what || what === 'what' && !on) return false;
        if (what === 'on') { if (on) tell('이미 앞을 살피고 있습니다.'); else start(); }
        else if (what === 'off') { const was = on; stop(); tell(was ? '앞 살피기를 껐습니다.' : '앞 살피기는 꺼져 있습니다.'); }
        else tell(seenAt ? summary(seen) : '카메라를 준비하는 중입니다.');
        return true;
      },
      get on() { return on; },
    };
  }
  root.Scout = { Scout, Judge, danger, words, summary, order };
  if (typeof module !== 'undefined') module.exports = root.Scout;
})(typeof self !== 'undefined' ? self : globalThis);
