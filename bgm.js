// 배경음악. 음원 파일 없이 기기가 그 자리에서 연주한다. 느린 화음, 낮은 베이스, 드문드문 나오는 맑은 음.
(function (root) {
  const BEAT = 60 / 76, BAR = BEAT * 8; // 한 화음에 8박
  // 화음은 모두 같은 조(D장조) 안에서 돈다. 숫자는 MIDI 음높이.
  const CHORDS = [[38, 57, 61, 64, 66], [35, 57, 61, 62, 66], [43, 57, 59, 62, 66], [33, 57, 59, 61, 64]], BELL = [74, 76, 78, 81, 83, 86];
  const hz = n => 440 * 2 ** ((n - 69) / 12);

  // 악기 줄: 모든 소리는 out 하나로 나가고, out의 크기만 바꿔 줄이고 키운다.
  function desk(ctx) {
    const out = ctx.createGain(), soft = ctx.createBiquadFilter(), echo = ctx.createDelay(2), back = ctx.createGain(), dim = ctx.createBiquadFilter(), press = ctx.createDynamicsCompressor();
    soft.type = 'lowpass'; soft.frequency.value = 1500; dim.type = 'lowpass'; dim.frequency.value = 2200;
    echo.delayTime.value = BEAT * .75; back.gain.value = .38; press.threshold.value = -20; press.ratio.value = 4;
    soft.connect(press); echo.connect(dim); dim.connect(back); back.connect(echo); dim.connect(press); press.connect(out); out.connect(ctx.destination);
    return { ctx, out, soft, echo, press };
  }
  function note(d, { type, f, at, len, gain, rise, to, pan = 0, detune = 0 }) {
    const o = d.ctx.createOscillator(), g = d.ctx.createGain(), p = d.ctx.createStereoPanner?.();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + rise); g.gain.setValueAtTime(gain, Math.max(at + rise, at + len * .55)); g.gain.linearRampToValueAtTime(0, at + len);
    if (rise < .05) { g.gain.cancelScheduledValues(at + rise); g.gain.setValueAtTime(gain, at + rise); g.gain.exponentialRampToValueAtTime(.0004, at + len); } // 퉁기는 소리
    o.connect(g); if (p) { p.pan.value = pan; g.connect(p); } for (const t of to) (p || g).connect(t);
    o.onended = () => { o.disconnect(); g.disconnect(); p?.disconnect(); };
    o.start(at); o.stop(at + len + .05);
  }
  // n번째 마디를 at초에 시작하게 적어 둔다
  function bar(d, n, at, rnd = Math.random) {
    const [low, ...pad] = CHORDS[n % CHORDS.length], full = n % 8 > 1;
    pad.forEach((k, i) => { for (const side of [-1, 1]) note(d, { type: 'triangle', f: hz(k), at, len: BAR * 1.18, gain: .045, rise: BAR * .22, to: [d.soft], pan: side * (.2 + i * .15), detune: side * 5 }); });
    for (const b of full ? [0, 3, 4, 7] : [0, 4]) note(d, { type: 'sine', f: hz(low), at: at + b * BEAT, len: BEAT * 1.6, gain: b % 4 ? .09 : .15, rise: .02, to: [d.press] });
    let last = -1;
    for (let s = 0; s < 16; s++) { // 반 박마다 칠지 말지 정한다. 같은 음을 잇달아 치지 않는다
      if (rnd() > (full ? .34 : .16)) continue;
      let k; do k = Math.floor(rnd() * BELL.length); while (k === last);
      last = k;
      note(d, { type: 'sine', f: hz(BELL[k]), at: at + s * BEAT / 2, len: 1.5, gain: .05 + rnd() * .03, rise: .008, to: [d.press, d.echo], pan: rnd() * 1.2 - .6 });
    }
  }

  // state()가 { on, level, duck, hold }를 알려 준다. duck: 말하는 중, hold: 마이크를 쓰는 중
  function Player(state) {
    const Ctx = root.AudioContext || root.webkitAudioContext;
    let ctx = null, d = null, next = 0, n = 0, want = 0, asleep = 0;
    const session = type => { try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch {} };
    const fade = (v, sec) => { if (v === want) return; want = v; d.out.gain.cancelScheduledValues(ctx.currentTime); d.out.gain.setTargetAtTime(v, ctx.currentTime, sec / 3); };
    function tick() {
      const s = state();
      if (!ctx) return;
      if (s.hold) { if (ctx.state === 'running') ctx.suspend(); session('auto'); return; } // 음성 인식에 음악이 섞이지 않게
      if (!s.on || document.hidden) {
        fade(0, 1.2);
        if (ctx.state === 'running' && !asleep) asleep = Date.now();
        if (asleep && Date.now() - asleep > 1500 && ctx.state === 'running') { ctx.suspend(); session('auto'); }
        return;
      }
      asleep = 0;
      session('ambient'); // 아이폰에서 듣던 음악이나 라디오를 끊지 않는다
      if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }
      if (next < ctx.currentTime) next = ctx.currentTime + .1;
      if (next < ctx.currentTime + 1.5) { bar(d, n++, next); next += BAR; }
      fade(s.level * (s.duck ? .22 : 1), s.duck ? .25 : 1.4);
    }
    // 브라우저는 손으로 누른 뒤에만 소리를 허락한다
    function wake() {
      if (!Ctx || !state().ready) return;
      if (!ctx) { ctx = new Ctx(); d = desk(ctx); d.out.gain.value = 0; setInterval(tick, 200); }
      if (state().on && !state().hold && ctx.state !== 'running') ctx.resume().catch(() => {});
    }
    for (const e of ['pointerup', 'keydown']) addEventListener(e, () => setTimeout(wake), true);
    for (const e of ['click']) addEventListener(e, wake, true);
    return { wake, peek: () => ({ made: !!ctx, state: ctx?.state, gain: d?.out.gain.value, want, bars: n }) };
  }
  root.Bgm = { Player, desk, bar, BAR };
})(this);
