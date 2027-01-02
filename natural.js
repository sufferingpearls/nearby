// 자연스러운 목소리: 안내 문장을 미리 소리로 만들어 두고 재생한다. 없는 문장은 기기 목소리로 말한다.
(function (root) {
  const BOX = 'nearby-voice', CLIPS = 'nearby-clips-3', KEEP = 220, IDLE = 180000, FLAG = 'nearby-voice-run';
  const NAMES = ['여성 1', '여성 2, 밝음', '여성 3', '여성 4, 산뜻 (추천)', '여성 5', '여성 6', '남성 1', '남성 2', '남성 3', '남성 4, 낮음'], BEST = 3, LIVELY = 1.08; // 소개 영상과 같은 목소리와 빠르기

  // 숫자와 영문을 소리 나는 대로 적는다
  const ONES = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'], PURE = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'], TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
  function sino(n) {
    if (!n) return '영';
    let out = '';
    for (const [unit, name] of [[1e8, '억'], [1e4, '만'], [1, '']]) {
      let k = Math.floor(n / unit), s = ''; n %= unit;
      for (const [u, w] of [[1000, '천'], [100, '백'], [10, '십'], [1, '']]) { const d = Math.floor(k / u); k %= u; if (d) s += (d === 1 && u > 1 ? '' : ONES[d]) + w; }
      if (s) out += (s === '일' && name === '만' ? '' : s) + name;
    }
    return out;
  }
  const pure = n => n === 20 ? '스무' : n < 100 ? TENS[Math.floor(n / 10)] + PURE[n % 10] : sino(n);
  const ABC = { A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠', N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '제트' };
  const WORDS = { CCTV: '씨씨티비', TG: '톨게이트', IC: '아이씨', JC: '분기점', JCT: '분기점', SA: '휴게소' };
  function aloud(text) {
    return text.replace(/(\d),(\d{3})/g, '$1$2').replace(/(\d+)km\/h/g, '시속 $1킬로미터').replace(/(\d+(?:\.\d+)?)km/g, '$1킬로미터').replace(/(\d+)m\b/g, '$1미터').replace(/%/g, '퍼센트').replace(/℃|°C?/g, '도').replace(/3D/g, '삼디')
      .replace(/(\d{1,2}):(\d{2})/g, (_, h, m) => `${pure(+h)} 시${+m ? ' ' + sino(+m) + ' 분' : ''}`)
      .replace(/(\d+)\.(\d+)/g, (_, a, b) => `${sino(+a)} 점 ${[...b].map(d => ONES[+d] || '영').join('')}`)
      .replace(/(\d+)(\s?)(곳|개|군데|명|대|시간|시(?!속)|번째|가지|살|마리)/g, (_, n, __, w) => `${+n ? pure(+n) : '영'} ${w}`)
      .replace(/\d+/g, n => n.length > 1 && n[0] === '0' ? [...n].map(d => ONES[+d] || '공').join('') : n.length > 9 ? [...n].map(d => ONES[+d] || '공').join('') : sino(+n))
      .replace(/[A-Za-z]+/g, w => WORDS[w.toUpperCase()] || (w === w.toUpperCase() && w.length < 6 ? [...w].map(c => ABC[c]).join('') : w)).replace(/[()[\]{}‘’“”"'<>→]/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/\s+/g, ' ').trim();
  }
  // 만든 소리의 앞뒤 빈 곳을 잘라 낸다. 쉬는 틈은 말 차례(voice.js)가 정한다.
  function trim(pcm, rate) {
    const loud = 500, pad = Math.round(rate * .06); let a = 0, b = pcm.length - 1;
    while (a < b && Math.abs(pcm[a]) < loud) a++;
    while (b > a && Math.abs(pcm[b]) < loud) b--;
    return b > a ? pcm.slice(Math.max(0, a - pad), Math.min(pcm.length, b + pad * 2)) : pcm;
  }

  function Natural({ native, picked, onState = () => {} }) {
    const AC = root.AudioContext || root.webkitAudioContext, able = !!(AC && root.caches && root.Worker && root.WebAssembly && root.crypto?.subtle);
    let worker = null, state = 'none', part = 0, seq = 0, busy = null, idle = 0, ctx = null, source = null, turn = 0, speaking = false, quiet = 0, slow = 0; // slow: 소리 1초를 만드는 데 걸린 초
    let wanted = [], have = new Set(), total = 0;
    const waiting = new Map(), hot = new Map(); // 기다리는 사람, 메모리에 둔 소리
    const report = () => onState({ state, part, able, done: total - wanted.length - (busy ? 1 : 0), total });
    const url = k => 'https://clip.local/' + encodeURIComponent(k), tag = (text, rate) => `${picked()}|${rate.toFixed(2)}|${aloud(text)}`;
    const ready = () => state === 'ready' && picked() >= 0;
    const mark = v => { try { v ? localStorage.setItem(FLAG, v) : localStorage.removeItem(FLAG); } catch {} };
    const marked = () => { try { return +localStorage.getItem(FLAG) || 0; } catch { return 0; } };

    async function look() {
      if (!able) return report();
      try {
        await caches.delete('nearby-clips'); await caches.delete('nearby-clips-2'); // 예전 방식으로 만든 소리
        const n = (await (await caches.open(BOX)).keys()).length, all = Object.values(root.VoiceFiles.files).flat().length;
        if (state !== 'getting') state = n >= all ? (marked() >= 2 ? 'weak' : 'ready') : 'none'; // 만들다가 앱이 두 번 꺼졌으면 이 기기에는 무겁다
        have = new Set((await (await caches.open(CLIPS)).keys()).map(r => decodeURIComponent(r.url.slice(url('').length))));
      } catch { state = 'none'; }
      report();
    }
    function crew() {
      if (worker) return worker;
      worker = new Worker('voice-worker.js');
      worker.onerror = () => fail('실행하지 못함');
      worker.onmessage = async ({ data }) => {
        if (data.type === 'progress') { part = data.part; return report(); }
        if (data.type === 'downloaded') { state = 'ready'; mark(0); rest(); root.navigator.storage?.persist?.().catch(() => {}); return look(); }
        if (data.type === 'failed') {
          if (data.what === 'download') { state = 'broken'; rest(); return report(); }
          console.warn('목소리', data.error);
          const job = busy; busy = null; settle(job?.key, null); rest();
          if (/파일이 없음/.test(data.error)) { wanted = []; return look(); }
          wanted = []; return fail(data.error);
        }
        if (data.type === 'clip' && busy?.id === data.id) {
          const job = busy; busy = null; mark(0); if (!job.first) slow = (Date.now() - job.at) / 1000 / Math.max(.5, data.pcm.length / data.rate) * 8 / job.steps;
          const clip = { pcm: trim(data.pcm, data.rate), rate: data.rate };
          keepHot(job.key, clip); have.add(job.key); settle(job.key, clip); store(job.key, clip);
          report(); next();
        }
      };
      return worker;
    }
    function fail(why) { console.warn('목소리', why); for (const k of [...waiting.keys()]) settle(k, null); wanted = []; busy = null; rest(); state = 'weak'; report(); }
    function rest() { clearTimeout(idle); worker?.terminate(); worker = null; }
    function settle(k, clip) { for (const f of waiting.get(k) || []) f(clip); waiting.delete(k); }
    function keepHot(k, clip) { hot.delete(k); hot.set(k, clip); if (hot.size > 24) hot.delete(hot.keys().next().value); }
    async function store(k, { pcm, rate }) {
      try {
        const box = await caches.open(CLIPS);
        await box.put(url(k), new Response(pcm.buffer.slice(0), { headers: { 'x-rate': String(rate) } }));
        const all = await box.keys();
        for (const r of all.slice(0, Math.max(0, all.length - KEEP))) { await box.delete(r); have.delete(decodeURIComponent(r.url.slice(url('').length))); }
      } catch {} // 자리가 없으면 메모리에만 둔다
    }
    async function find(k) {
      if (hot.has(k)) return hot.get(k);
      if (!have.has(k)) return null;
      const r = await caches.open(CLIPS).then(c => c.match(url(k))).catch(() => null);
      if (!r) { have.delete(k); return null; }
      const clip = { pcm: new Int16Array(await r.arrayBuffer()), rate: +r.headers.get('x-rate') || 44100 };
      keepHot(k, clip); return clip;
    }
    function next() {
      clearTimeout(idle);
      if (busy || !ready()) return;
      const job = wanted.shift();
      if (!job) { total = 0; report(); idle = setTimeout(rest, IDLE); return; } // 할 일이 없으면 메모리를 돌려준다
      if (have.has(job.key)) return next();
      if (!worker) mark(marked() + 1);
      // 기다리는 사람이 있거나 느린 기기면 빨리, 미리 만들 때는 곱게
      const steps = waiting.has(job.key) || slow > 1 ? 5 : 8;
      busy = { ...job, id: ++seq, steps, at: Date.now(), first: !worker };
      crew().postMessage({ type: 'speak', id: busy.id, text: job.text, who: picked(), speed: job.rate * (picked() === BEST ? LIVELY : 1), steps });
    }
    const job = (text, rate) => ({ key: tag(text, rate), text: aloud(text), rate });
    // 미리 만들어 둘 문장들. 앞에 있는 것부터 만든다.
    function prepare(list) {
      if (!ready()) return;
      const seen = new Set(busy ? [busy.key] : []);
      const asked = wanted.filter(w => waiting.has(w.key)); // 지금 말하려고 기다리는 것은 그대로 먼저
      for (const a of asked) seen.add(a.key);
      wanted = list.map(([t, r]) => job(t, r)).filter(j => !have.has(j.key) && !seen.has(j.key) && seen.add(j.key));
      wanted.unshift(...asked);
      total = wanted.length + (busy ? 1 : 0);
      report(); next();
    }
    async function take(text, rate, patience) {
      const j = job(text, rate), found = await find(j.key);
      if (found || patience <= 0) { if (!found) prepareOne(j); return found; }
      return new Promise(done => {
        const t = setTimeout(() => done(null), patience);
        waiting.set(j.key, [...(waiting.get(j.key) || []), c => { clearTimeout(t); done(c); }]);
        prepareOne(j);
      });
    }
    function prepareOne(j) { if (busy?.key === j.key) return; wanted = [j, ...wanted.filter(w => w.key !== j.key)]; total = Math.max(total, wanted.length); next(); }
    const session = type => { try { if (root.navigator.audioSession) root.navigator.audioSession.type = type; } catch {} };
    // 브라우저는 손으로 누른 뒤에만 소리를 허락한다
    const wake = () => { if (!ready()) return; ctx ||= new AC(); if (ctx.state !== 'running') ctx.resume().catch(() => {}); };
    for (const e of ['click', 'touchend', 'keydown']) root.addEventListener?.(e, wake, true);
    const awake = async () => { if (!ctx) return false; if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 400))]); return ctx.state === 'running'; };

    // speechSynthesis와 같은 모양: speak, cancel, speaking
    return {
      look, prepare, wake, NAMES, BEST,
      get state() { return state; },
      ready,
      has: (text, rate) => have.has(tag(text, rate)),
      get speaking() { return speaking || native.speaking; },
      cancel() { turn++; speaking = false; try { source?.stop(); } catch {} source = null; native.cancel(); },
      speak(u) {
        if (!ready() || u.device || u.group?.device) return native.speak(u);
        const me = ++turn;
        speaking = true;
        take(u.text, u.rate, u.urgent ? 0 : u.patience ?? 3000).then(async clip => {
          if (me !== turn) return;
          if (!clip || !await awake()) { if (me === turn) { speaking = false; if (u.group) u.group.device = true; native.speak(u); } return; }
          if (me !== turn) return;
          clearTimeout(quiet); session('playback'); // 무음 스위치가 켜져 있어도 안내는 들리게
          const b = ctx.createBuffer(1, clip.pcm.length, clip.rate), d = b.getChannelData(0), g = ctx.createGain();
          for (let i = 0; i < d.length; i++) d[i] = clip.pcm[i] / 32768;
          g.gain.value = u.volume; source = ctx.createBufferSource(); source.buffer = b; source.connect(g); g.connect(ctx.destination);
          source.onended = () => { if (me !== turn) return; speaking = false; source = null; quiet = setTimeout(() => session('auto'), 1500); u.onend?.(); };
          source.start();
        }).catch(e => { console.warn(e); if (me === turn) { speaking = false; native.speak(u); } });
      },
      release() { clearTimeout(quiet); session('auto'); }, // 마이크를 쓰기 전에
      download() { if (!able || state === 'getting') return; try { ctx ||= new AC(); ctx.resume().catch(() => {}); } catch {} state = 'getting'; part = 0; report(); crew().postMessage({ type: 'download' }); },
      retry() { mark(0); state = 'none'; return look(); },
      async drop() { wanted = []; busy = null; rest(); hot.clear(); have.clear(); state = 'none'; mark(0); await caches.delete(BOX); await caches.delete(CLIPS); report(); },
    };
  }
  root.NaturalVoice = { Natural, aloud, trim };
  if (typeof module !== 'undefined') module.exports = root.NaturalVoice;
})(typeof self !== 'undefined' ? self : globalThis);
