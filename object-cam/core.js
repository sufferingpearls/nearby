// 화면 좌표 상자 → 명칭·위치(m)·속도(m/s). 브라우저와 node에서 같이 쓴다.

// 영어 분류명: [한국어, 실제 크기(m), 기준]  h=세로 높이, m=긴 변(놓인 방향이 제각각인 물건)
// 크기는 흔한 평균값이다. 실제 물건이 이보다 크면 거리는 가깝게, 작으면 멀게 나온다.
export const CLASSES = {
  person: ['사람', 1.68, 'h'], bicycle: ['자전거', 1.05, 'h'], car: ['자동차', 1.55, 'h'],
  motorcycle: ['오토바이', 1.15, 'h'], airplane: ['비행기', 12, 'h'], bus: ['버스', 3.2, 'h'],
  train: ['기차', 3.8, 'h'], truck: ['트럭', 2.8, 'h'], boat: ['배', 2, 'h'],
  'traffic light': ['신호등', 0.9, 'm'], 'fire hydrant': ['소화전', 0.8, 'h'],
  'stop sign': ['정지 표지판', 0.75, 'h'], 'parking meter': ['주차 요금기', 1.3, 'h'],
  bench: ['벤치', 0.85, 'h'], bird: ['새', 0.2, 'm'], cat: ['고양이', 0.4, 'm'],
  dog: ['개', 0.6, 'm'], horse: ['말', 1.6, 'h'], sheep: ['양', 0.9, 'h'], cow: ['소', 1.45, 'h'],
  elephant: ['코끼리', 3, 'h'], bear: ['곰', 1.3, 'h'], zebra: ['얼룩말', 1.4, 'h'],
  giraffe: ['기린', 4.7, 'h'], backpack: ['배낭', 0.45, 'h'], umbrella: ['우산', 0.95, 'm'],
  handbag: ['손가방', 0.32, 'm'], tie: ['넥타이', 0.5, 'h'], suitcase: ['여행 가방', 0.65, 'm'],
  frisbee: ['원반', 0.27, 'm'], skis: ['스키', 1.65, 'm'], snowboard: ['스노보드', 1.5, 'm'],
  'sports ball': ['공', 0.22, 'm'], kite: ['연', 1, 'm'], 'baseball bat': ['야구 방망이', 0.85, 'm'],
  'baseball glove': ['야구 글러브', 0.3, 'm'], skateboard: ['스케이트보드', 0.8, 'm'],
  surfboard: ['서핑보드', 2, 'm'], 'tennis racket': ['테니스 라켓', 0.69, 'm'],
  bottle: ['병', 0.23, 'm'], 'wine glass': ['와인잔', 0.2, 'h'], cup: ['컵', 0.1, 'm'],
  fork: ['포크', 0.19, 'm'], knife: ['칼', 0.22, 'm'], spoon: ['숟가락', 0.19, 'm'],
  bowl: ['그릇', 0.16, 'm'], banana: ['바나나', 0.19, 'm'], apple: ['사과', 0.08, 'm'],
  sandwich: ['샌드위치', 0.14, 'm'], orange: ['오렌지', 0.08, 'm'], broccoli: ['브로콜리', 0.15, 'm'],
  carrot: ['당근', 0.18, 'm'], 'hot dog': ['핫도그', 0.17, 'm'], pizza: ['피자', 0.32, 'm'],
  donut: ['도넛', 0.09, 'm'], cake: ['케이크', 0.2, 'm'], chair: ['의자', 0.9, 'h'],
  couch: ['소파', 0.85, 'h'], 'potted plant': ['화분', 0.5, 'h'], bed: ['침대', 0.9, 'h'],
  'dining table': ['식탁', 0.75, 'h'], toilet: ['변기', 0.75, 'h'], tv: ['TV·모니터', 0.7, 'm'],
  laptop: ['노트북', 0.33, 'm'], mouse: ['마우스', 0.11, 'm'], remote: ['리모컨', 0.18, 'm'],
  keyboard: ['키보드', 0.43, 'm'], 'cell phone': ['휴대전화', 0.155, 'm'],
  microwave: ['전자레인지', 0.48, 'm'], oven: ['오븐', 0.8, 'h'], toaster: ['토스터', 0.3, 'm'],
  sink: ['세면대', 0.5, 'm'], refrigerator: ['냉장고', 1.75, 'h'], book: ['책', 0.24, 'm'],
  clock: ['시계', 0.3, 'm'], vase: ['꽃병', 0.28, 'h'], scissors: ['가위', 0.18, 'm'],
  'teddy bear': ['곰 인형', 0.35, 'm'], 'hair drier': ['드라이어', 0.23, 'm'],
  toothbrush: ['칫솔', 0.19, 'm'],
};
export const nameOf = (label) => CLASSES[label]?.[0] ?? label;

export const focalPx = (w, h, fovDeg) => Math.max(w, h) / 2 / Math.tan((fovDeg * Math.PI) / 360);

// 상자가 화면 가장자리에 닿으면 전체 크기를 알 수 없다.
export function isCut(b, frame) {
  const m = Math.max(frame.w, frame.h) * 0.008;
  return b.x <= m || b.y <= m || b.x + b.w >= frame.w - m || b.y + b.h >= frame.h - m;
}

// 카메라 기준 위치: x 오른쪽, y 위, z 앞 (m)
export function locate(label, b, frame, focal) {
  const c = CLASSES[label];
  if (!c) return null;
  const px = c[2] === 'h' ? b.h : Math.max(b.w, b.h);
  const z = (focal * c[1]) / px;
  const u = b.x + b.w / 2 - frame.w / 2, v = frame.h / 2 - (b.y + b.h / 2);
  const x = (u * z) / focal, y = (v * z) / focal;
  return { x, y, z, dist: Math.hypot(x, y, z), bearing: (Math.atan2(x, z) * 180) / Math.PI };
}

// 최근 표본의 직선 기울기와 그 표준오차
function slope(s, k) {
  const n = s.length, mt = s.reduce((a, p) => a + p.t, 0) / n, mv = s.reduce((a, p) => a + p[k], 0) / n;
  let tt = 0, tv = 0, rr = 0;
  for (const p of s) { tt += (p.t - mt) ** 2; tv += (p.t - mt) * (p[k] - mv); }
  const a = tv / tt;
  for (const p of s) rr += (p[k] - mv - a * (p.t - mt)) ** 2;
  return [a, Math.sqrt(rr / Math.max(1, n - 2) / tt)];
}

// 최근 1초의 위치로 속도를 낸다. 표본이 모자라면 null, 측정 흔들림과 구분되지 않으면 0.
export function velocity(samples) {
  if (samples.length < 5 || samples.at(-1).t - samples[0].t < 0.4) return null;
  // 앞뒤 방향은 상자 크기로 재서 흔들림이 크다. 방향마다 따로 걸러 옆 움직임이 묻히지 않게 한다.
  const axis = (k, floor) => { const [v, e] = slope(samples, k); return Math.abs(v) < Math.max(floor, 3 * e) ? 0 : v; };
  const vx = axis('x', 0.12), vy = axis('y', 0.12), vz = axis('z', 0.25);
  const speed = Math.hypot(vx, vy, vz);
  return { vx, vy, vz, speed };
}

function iou(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

export class Tracker {
  constructor({ maxGap = 0.7, minHits = 3, window = 1 } = {}) {
    Object.assign(this, { maxGap, minHits, window });
    this.reset();
  }
  reset() { this.tracks = []; this.nextId = 1; this.last = null; this.step = 0; }

  // dets: [{label, score, box:{x,y,w,h}}], t: 초, moving: 휴대전화가 돌아가는 중
  update(dets, t, frame, focal, moving = false) {
    // 느린 기기에서는 인식 간격만큼 기다리는 시간과 속도 계산 구간을 늘린다.
    if (this.last !== null) this.step = this.step ? this.step * 0.8 + (t - this.last) * 0.2 : t - this.last;
    this.last = t;
    const maxGap = Math.min(2, Math.max(this.maxGap, this.step * 3.5));
    const window = Math.min(3, Math.max(this.window, this.step * 6.5));
    const pairs = [];
    for (const k of this.tracks) {
      const dt = t - k.t;
      const p = { ...k.box, x: k.box.x + k.px * dt, y: k.box.y + k.py * dt };
      dets.forEach((d, i) => {
        const o = iou(p, d.box), same = d.label === k.label;
        const gap = Math.hypot(p.x + p.w / 2 - d.box.x - d.box.w / 2, p.y + p.h / 2 - d.box.y - d.box.h / 2)
          / Math.sqrt(p.w * p.h);
        const ratio = Math.sqrt((d.box.w * d.box.h) / (p.w * p.h));
        if (same ? o > 0.15 || (gap < 0.8 && ratio > 0.6 && ratio < 1.7) : o > 0.55)
          pairs.push({ k, i, s: o - gap * 0.3 + (same ? 0.4 : 0) });
      });
    }
    pairs.sort((a, b) => b.s - a.s);
    const usedK = new Set(), usedD = new Set();
    for (const { k, i } of pairs) {
      if (usedK.has(k) || usedD.has(i)) continue;
      usedK.add(k); usedD.add(i);
      this.#hit(k, dets[i], t);
    }
    dets.forEach((d, i) => {
      if (usedD.has(i)) return;
      const k = { id: null, box: d.box, t, px: 0, py: 0, hits: 0, votes: {}, samples: [], label: d.label };
      this.#hit(k, d, t);
      usedK.add(k); this.tracks.push(k);
    });
    this.tracks = this.tracks.filter((k) => t - k.t <= maxGap);

    for (const k of usedK) {
      k.cut = isCut(k.box, frame);
      k.pos = locate(k.label, k.box, frame, focal);
      // 잘린 상자와 휴대전화 회전 중의 값은 가짜 속도를 만들므로 버리고 다시 모은다.
      if (k.cut || moving || !k.pos) k.samples = [];
      else k.samples.push({ t, x: k.pos.x, y: k.pos.y, z: k.pos.z });
      k.samples = k.samples.filter((s) => t - s.t <= window);
      k.vel = velocity(k.samples);
    }
    return this.tracks.filter((k) => k.hits >= this.minHits && t - k.t < 0.25);
  }

  #hit(k, d, t) {
    const dt = t - k.t;
    if (dt > 0) {
      k.px = k.px * 0.6 + ((d.box.x - k.box.x) / dt) * 0.4;
      k.py = k.py * 0.6 + ((d.box.y - k.box.y) / dt) * 0.4;
    }
    k.box = d.box; k.t = t; k.score = d.score; k.hits++;
    // 명칭은 최근 점수를 쌓아 정한다. 한두 장 잘못 읽어도 바뀌지 않는다.
    for (const n in k.votes) k.votes[n] *= 0.9;
    k.votes[d.label] = (k.votes[d.label] ?? 0) + d.score;
    const best = Object.keys(k.votes).reduce((a, b) => (k.votes[b] > k.votes[a] ? b : a));
    if (best !== k.label) { k.label = best; k.samples = []; } // 크기 기준이 바뀐다
    if (k.id === null && k.hits >= this.minHits) k.id = this.nextId++;
  }
}

export const fmtDist = (m) => (m < 1 ? `${Math.round(m * 100)}cm` : m < 10 ? `${m.toFixed(1)}m` : `${Math.round(m)}m`);
export const fmtSpeed = (k) => (!k.vel ? '측정 중' : k.vel.speed === 0 ? '정지' : `${(k.vel.speed * 3.6).toFixed(1)}km/h`);
export const fmtBearing = (d) => (Math.abs(d) < 3 ? '정면' : `${d < 0 ? '왼쪽' : '오른쪽'} ${Math.round(Math.abs(d))}°`);
export function fmtMove({ vel }) {
  if (!vel || vel.speed === 0) return '';
  const a = [[Math.abs(vel.vz), vel.vz < 0 ? '다가옴' : '멀어짐'], [Math.abs(vel.vx), vel.vx < 0 ? '왼쪽으로' : '오른쪽으로'],
    [Math.abs(vel.vy), vel.vy < 0 ? '아래로' : '위로']];
  return a.sort((p, q) => q[0] - p[0])[0][1];
}
