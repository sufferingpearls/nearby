// 계속 듣기: 켜 두면 늘 듣고 있다가 ‘내비야’라고 부른 말만 명령으로 넘긴다. 부르지 않은 말은 쓰지도 남기지도 않는다.
(function (root) {
  // ‘내비야’는 네비야·나비야로 받아 적히기도 한다
  const NAME = /(?:^|\s)(?:헤이\s*|저기\s*)?[내네나레]\s?비\s?게?이?션?\s?[야아](?=$|[\s,.!?])/g;
  // 부른 적이 없으면 null, 이름만 불렀으면 '', 아니면 이름 뒤의 말
  function called(text) {
    let at = null;
    for (const m of text.matchAll(NAME)) at = m.index + m[0].length;
    return at === null ? null : text.slice(at).replace(/^[\s,.!?]+/, '').trim();
  }
  function Ears({ Recognition, busy, onCommand, onCall, onState, clock = { set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id), now: () => Date.now() } }) {
    let on = false, held = false, r = null, timer = 0, pause = 0, began = 0, fails = 0, waiting = 0, sent = false;
    const again = ms => { clock.clear(timer); if (on && !held) timer = clock.set(listen, ms); };
    function listen() {
      if (!on || held || r) return;
      if (busy()) return again(300); // 앱이 하는 말은 듣지 않는다
      const me = r = Object.assign(new Recognition(), { lang: 'ko-KR', interimResults: true, continuous: true });
      let error = '', from = 0; began = clock.now(); sent = false;
      const finish = text => { if (sent) return; sent = true; waiting = 0; clock.clear(pause); drop(); onCommand(text); again(500); };
      me.onresult = e => {
        if (me !== r) return;
        fails = 0;
        if (busy()) { from = e.results.length; return; }
        if (e.results.length <= from) from = e.results.length - 1; // 결과 묶음을 처음부터 다시 주는 기기
        const list = [...e.results], text = list.slice(from).map(x => x[0].transcript).join(' ').trim(), done = list[list.length - 1].isFinal;
        const said = called(text), order = said ?? (waiting > clock.now() ? text : null);
        clock.clear(pause);
        if (order === null) { if (done) from = list.length; return; }
        if (!order) { if (!waiting) onCall(); waiting = clock.now() + 8000; if (done) from = list.length; return; }
        // 말이 끝났다는 신호가 늦는 기기가 있어, 1.3초 동안 그대로면 끝난 것으로 본다
        if (done) finish(order); else pause = clock.set(() => finish(order), 1300);
      };
      me.onerror = e => { error = e.error; };
      me.onend = () => {
        if (me !== r) return;
        r = null; clock.clear(pause);
        if (/not-allowed|service/.test(error)) return stop('denied');
        if (clock.now() - began < 1000 && ++fails >= 6) return stop('broken'); // 켜지자마자 꺼지기만 하는 기기
        again(fails ? 1000 : 300);
      };
      try { me.start(); onState('on'); } catch { r = null; if (++fails >= 6) return stop('broken'); again(1000); }
    }
    function drop() { const old = r; r = null; try { old?.abort(); } catch {} }
    function stop(why = 'off') { on = false; waiting = 0; clock.clear(timer); clock.clear(pause); drop(); onState(why); }
    return {
      start() { if (on) return; on = true; held = false; fails = 0; onState('on'); listen(); },
      stop: () => stop(),
      hold() { held = true; clock.clear(timer); clock.clear(pause); drop(); }, // 말하기 단추를 쓰거나 화면이 꺼진 동안
      free() { held = false; again(500); },
      hush() { if (r && busy()) { drop(); again(500); } },
      get on() { return on; },
    };
  }
  root.Ears = { Ears, called };
  if (typeof module !== 'undefined') module.exports = root.Ears;
})(typeof self !== 'undefined' ? self : globalThis);
