// 공유할 그림: 지금 지도 화면에서 판에 가리지 않은 부분을 떠서 제목과 거리·시간을 얹는다. 모두 기기 안에서 만든다.
(function (root) {
  const W = 1080, MAP_H = 1480, FONT = '"Wanted Sans Variable","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
  // 지도는 그려지는 순간에만 읽을 수 있어서, 다시 그리게 하고 그때 복사한다.
  const snap = map => new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error('지도를 읽지 못함')), 5000);
    map.once('render', () => {
      clearTimeout(timer);
      try {
        const c = map.getCanvas(), k = c.width / c.clientWidth, p = map.getPadding();
        const sw = c.width, sh = (c.clientHeight - p.bottom) * k, sx = 0, sy = 0; // 단추는 지도 위에 따로 떠 있어 찍히지 않는다
        const out = Object.assign(document.createElement('canvas'), { width: Math.round(sw), height: Math.round(sh) });
        out.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, out.width, out.height);
        ok(out);
      } catch (e) { no(e); }
    });
    map.triggerRepaint();
  });
  function fit(g, text, size, weight, width) { // 길면 글자를 줄이고, 그래도 길면 끝을 줄인다
    for (; size > 34; size -= 2) { g.font = `${weight} ${size}px ${FONT}`; if (g.measureText(text).width <= width) return text; }
    while (text.length > 2 && g.measureText(text + '…').width > width) text = text.slice(0, -1);
    return text + '…';
  }
  async function make(map, { dark, title, from, facts, foot }) {
    const ink = dark ? '#f4f6fa' : '#0a0c10', soft = dark ? '#a3acbb' : '#555d6b', bg = dark ? '#12151c' : '#ffffff', credit = '지도 © OpenStreetMap 기여자 · OpenFreeMap · © OpenMapTiles';
    await Promise.race([Promise.all(['500', '700'].map(w => document.fonts.load(`${w} 40px "Wanted Sans Variable"`, title + from + facts.join('') + foot + credit + '→·약'))), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
    const shot = await snap(map), h = Math.round(Math.min(MAP_H, Math.max(620, shot.height * W / shot.width))), c = Object.assign(document.createElement('canvas'), { width: W, height: h + 330 }), g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, W, c.height);
    // 빈 띠가 없게 채운다. 세로로 아주 긴 화면에서만 위아래가 조금 잘린다
    const k = Math.max(W / shot.width, h / shot.height), w2 = shot.width * k, h2 = shot.height * k;
    g.imageSmoothingQuality = 'high'; g.drawImage(shot, (W - w2) / 2, (h - h2) / 2, w2, h2);
    const x = 56, y = h, wide = W - x * 2;
    g.fillStyle = bg; g.fillRect(0, y, W, 330); g.textBaseline = 'alphabetic';
    g.fillStyle = soft; const start = fit(g, `${from}에서`, 36, 500, wide); g.fillText(start, x, y + 70);
    g.fillStyle = ink; const head = fit(g, `${title}까지`, 68, 700, wide); g.fillText(head, x, y + 148);
    const line = fit(g, facts.join('  ·  '), 42, 700, wide); g.fillStyle = dark ? '#3d82ff' : '#0b5cff'; g.fillText(line, x, y + 216);
    g.fillStyle = soft; g.font = `500 26px ${FONT}`; g.fillText(foot, x, y + 264); g.fillText(credit, x, y + 300);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('그림 저장 실패')), 'image/jpeg', .9));
  }
  root.Picture = { make };
})(this);
