// 말하는 차례. 문장마다 숨 쉴 틈을 두고, 급한 말(회전)은 기다리는 말보다 먼저 한다.
(function (root) {
  const BREATH = 700, TURN = 1500; // 문장 사이, 서로 다른 안내 사이(밀리초)
  function Line(synth, clock = { set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id) }) {
    let list = [], now = null, timer = 0, guard = 0, last = null;
    const pace = u => 1 / Math.min(1.2, Math.max(.8, u?.rate || 1)); // 천천히 말하면 쉬는 틈도 길게
    function next() {
      while (list[0]?.u.by < Date.now()) list.shift().done?.(); // 너무 늦어 틀린 말이 되는 안내는 버린다
      timer = 0;
      const item = list.shift();
      if (!item) { last = null; return; }
      now = last = item;
      let over = false;
      const end = () => {
        if (over) return;
        over = true; clock.clear(guard);
        if (now !== item) return; // 이미 끊긴 말
        now = null;
        item.done?.();
        if (now || timer) return; // done이 새 말을 시작했다
        const wait = !list.length ? 0 : list[0].urgent ? 250 : (list[0].of === item.of ? BREATH : TURN) * pace(item.u);
        timer = clock.set(next, wait);
      };
      item.u.onend = item.u.onerror = end;
      // 끝났다는 신호를 주지 않는 브라우저가 있다. 넉넉히 기다린 뒤 말이 없으면 넘어간다.
      let looks = 0;
      const look = () => { if (synth.speaking && looks++ < 12) guard = clock.set(look, 1000); else { if (synth.speaking) synth.cancel(); end(); } };
      guard = clock.set(look, 3000 + (item.u.text || '').length * 200);
      synth.speak(item.u);
    }
    function stop() {
      const dropped = [now, ...list].filter(Boolean);
      now = last = null; list = [];
      clock.clear(timer); clock.clear(guard); timer = 0;
      synth.cancel();
      for (const d of dropped) d.done?.();
    }
    // cut: 하던 말을 끊고. urgent: 지금 문장만 마치고 바로. 아니면 차례를 기다려서.
    function say(utterances, { cut = false, urgent = false, done = null } = {}) {
      if (cut) stop();
      const of = {}, add = utterances.map((u, i) => ({ u, of, urgent: urgent && !i, done: i === utterances.length - 1 ? done : null }));
      for (const u of utterances) u.urgent = urgent;
      if (!add.length) return done?.();
      if (urgent) { list.unshift(...add); if (timer) { clock.clear(timer); timer = clock.set(next, 150); } } else list.push(...add);
      if (!now && !timer) next();
    }
    return { say, stop, busy: () => !!(now || timer || list.length || synth.speaking) };
  }
  root.VoiceLine = Line;
  if (typeof module !== 'undefined') module.exports = { Line, BREATH, TURN };
})(this);
