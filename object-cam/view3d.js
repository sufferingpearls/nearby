// 리얼리티 뷰: 인식한 사물을 종류별 모형으로 3D 공간에 세운다.
// 단위 m. 바닥이 y=0, 휴대전화는 (0, EYE, 0), 앞쪽이 -z (three.js 방식).
import { CLASSES, nameOf, fmtDist, fmtSpeed } from './core.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.min.js';
const EYE = 1.4; // 휴대전화를 든 높이의 어림값
const SKY = 0x83beff, MINT = 0x58ebcf, MOVE = '#ffe14a';

// 휴대전화가 위·아래로 기운 만큼(라디안) 돌려 바닥과 나란한 좌표로 바꾼다.
export function level({ x, y, z }, pitch) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  return { x, y: y * c + z * s, z: z * c - y * s };
}

const KIND = {
  person: ['person'], car: ['car'], van: ['truck', 'bus', 'train'], bike: ['bicycle', 'motorcycle'],
  animal: ['cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe'],
  seat: ['chair', 'couch', 'bench'], table: ['dining table', 'bed'], screen: ['tv', 'laptop', 'cell phone'],
  plant: ['potted plant'], cup: ['bottle', 'cup', 'wine glass', 'vase', 'bowl'], ball: ['sports ball', 'apple', 'orange'],
};
const kinds = Object.fromEntries(Object.entries(KIND).flatMap(([k, v]) => v.map((n) => [n, k])));
export const kindOf = (label) => kinds[label] ?? 'box';
// 바닥에 서 있는 것이 당연한 종류. 나머지는 잰 높이에 그대로 띄운다.
const STANDS = new Set(['person', 'car', 'van', 'bike', 'seat', 'table']);
export const onFloor = (label) => STANDS.has(kindOf(label)) || ['horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'refrigerator', 'toilet', 'oven'].includes(label);

// 모형이 향할 각도. 움직이면 가는 쪽, 서 있으면 상자가 옆으로 긴지로 어림한다. 0이면 이쪽을 본다.
export function heading(label, box, v) {
  if (v && Math.hypot(v.x, v.z) > 0.2) return Math.atan2(v.x, -v.z);
  const wide = { car: 1.7, van: 1.5, bike: 1, animal: 1.1 }[kindOf(label)];
  return wide && box.w / box.h > wide ? Math.PI / 2 : 0;
}

export async function createView(el) {
  const T = await import(THREE_URL);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(48, 1, 0.02, 2000);
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true });
  gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const canvas = gl.domElement, tags = document.createElement('div');
  tags.className = 'tags'; el.append(canvas, tags);
  scene.add(new T.HemisphereLight(0xf5fcff, 0x596383, 1.9));
  const sun = new T.DirectionalLight(0xffffff, 2.2); sun.position.set(4, 7, 3); scene.add(sun);

  const flat = (geo, color, opacity) => {
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color, transparent: true, opacity, side: T.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; return m;
  };
  const floor = new T.Group(); scene.add(floor); // 한 칸 단위로 만들고 거리에 맞춰 키운다
  const grid = new T.GridHelper(80, 80, 0x456382, 0x263447); grid.material.transparent = true; grid.material.opacity = 0.6; floor.add(grid);
  for (let r = 1; r <= 8; r++) { const m = flat(new T.RingGeometry(r - 0.012, r + 0.012, 96), 0x6f9ccb, 0.55); m.position.y = 0.004; floor.add(m); }
  const fan = flat(new T.CircleGeometry(8, 48, Math.PI / 2 - 0.5, 1), 0x529fff, 0.1); fan.position.y = 0.002; floor.add(fan);

  const cube = new T.BoxGeometry(), ball = new T.SphereGeometry(0.5, 20, 14), tube = new T.CylinderGeometry(0.5, 0.5, 1, 20);
  const mats = new Map();
  const mat = (c) => mats.get(c) ?? (mats.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.12 })), mats.get(c));
  const put = (g, geo, c, x, y, z, w, h, d) => { const m = new T.Mesh(geo, mat(c)); m.position.set(x, y, z); m.scale.set(w, h, d); g.add(m); return m; };

  // 모형은 +z를 보고 선다. h는 모형의 높이로, 실제 평균 크기에 맞춰 늘린다.
  const wheels = (g, xs, zs, r, w) => xs.forEach((x) => zs.forEach((z) => { put(g, tube, 0x10161f, x, r, z, r * 2, w, r * 2).rotation.z = Math.PI / 2; }));
  const MAKE = {
    person(g) {
      put(g, ball, 0xffdeb4, 0, 1.56, 0, 0.23, 0.28, 0.24); put(g, tube, 0x53baf8, 0, 1.1, 0, 0.4, 0.62, 0.25);
      g.userData.limbs = [-1, 1].flatMap((s) => [
        [0.12, 0.8, 0x284e7b, 0.16, 0.76, s], [0.255, 1.38, 0x65caff, 0.11, 0.58, -s]].map(([x, y, c, w, h, dir]) => {
        const j = new T.Group(); j.position.set(s * x, y, 0); put(j, tube, c, 0, -h / 2, 0, w, h, w);
        if (y < 1) put(j, cube, 0x102031, 0, -h, 0.05, 0.15, 0.09, 0.27);
        g.add(j); return { j, dir };
      }));
      return 1.7;
    },
    car(g) {
      const c = 0x619bea;
      put(g, cube, c, 0, 0.6, 0, 1.8, 0.56, 4.1); put(g, cube, 0x253951, 0, 1.08, -0.2, 1.58, 0.44, 2.3); put(g, cube, c, 0, 1.33, -0.25, 1.5, 0.08, 1.9);
      for (const s of [-1, 1]) { put(g, cube, 0xe8fdff, s * 0.62, 0.68, 2.05, 0.42, 0.14, 0.04); put(g, cube, 0xff4747, s * 0.62, 0.7, -2.05, 0.42, 0.14, 0.04); }
      wheels(g, [-0.84, 0.84], [-1.3, 1.3], 0.34, 0.24); return 1.37;
    },
    van(g) {
      put(g, cube, 0x8fb4ea, 0, 1.75, -0.9, 2.3, 2.3, 5.6); put(g, cube, 0x619bea, 0, 1.45, 2.75, 2.25, 1.8, 1.6); put(g, cube, 0x253951, 0, 1.85, 3.56, 2, 0.75, 0.04);
      for (const s of [-1, 1]) { put(g, cube, 0xe8fdff, s * 0.8, 0.9, 3.56, 0.4, 0.18, 0.05); put(g, cube, 0xff4747, s * 0.9, 1, -3.71, 0.3, 0.3, 0.05); }
      wheels(g, [-1.02, 1.02], [-2.3, 2.5], 0.48, 0.3); return 2.9;
    },
    bike(g) {
      wheels(g, [0], [-0.55, 0.55], 0.33, 0.07); put(g, cube, 0x619bea, 0, 0.6, 0, 0.08, 0.1, 0.95); put(g, cube, 0x253951, 0, 0.86, -0.25, 0.18, 0.08, 0.3);
      put(g, cube, 0xb0caff, 0, 0.72, 0.5, 0.06, 0.6, 0.06); put(g, cube, 0xb0caff, 0, 1.02, 0.48, 0.55, 0.05, 0.05); return 1.05;
    },
    animal(g) {
      put(g, ball, 0xd6b184, 0, 0.62, -0.05, 0.36, 0.38, 0.9); put(g, ball, 0xe3c49d, 0, 0.84, 0.44, 0.28, 0.28, 0.32); put(g, ball, 0x6b513a, 0, 0.8, 0.6, 0.11, 0.1, 0.12);
      for (const s of [-1, 1]) { put(g, cube, 0x8d6c4b, s * 0.09, 0.99, 0.4, 0.07, 0.12, 0.05); for (const z of [-0.3, 0.25]) put(g, tube, 0xb78f63, s * 0.11, 0.24, z, 0.1, 0.48, 0.1); }
      put(g, tube, 0xb78f63, 0, 0.8, -0.5, 0.06, 0.36, 0.06).rotation.x = -0.7; return 1.05;
    },
    seat(g, label) {
      const w = { chair: 0.5, couch: 1.8, bench: 1.5 }[label] ?? 0.5;
      put(g, cube, 0x88a3e4, 0, 0.44, 0, w, 0.11, 0.5); put(g, cube, 0xb0caff, 0, 0.7, -0.21, w, 0.44, 0.08);
      for (const a of [-1, 1]) for (const b of [-1, 1]) put(g, cube, 0x5875a5, a * (w / 2 - 0.04), 0.2, b * 0.2, 0.05, 0.4, 0.05);
      return 0.92;
    },
    table(g, label) {
      const bed = label === 'bed', w = bed ? 1.5 : 1.3, d = bed ? 2 : 0.8;
      put(g, cube, bed ? 0xc9dcff : 0xb08a63, 0, 0.71, 0, w, bed ? 0.3 : 0.06, d);
      for (const a of [-1, 1]) for (const b of [-1, 1]) put(g, cube, 0x6a7f9f, a * (w / 2 - 0.06), 0.34, b * (d / 2 - 0.06), 0.06, 0.68, 0.06);
      return bed ? 0.86 : 0.74;
    },
    plant(g) { put(g, tube, 0xb5714b, 0, 0.15, 0, 0.3, 0.3, 0.3); for (const [x, y, z, r] of [[0, 0.65, 0, 0.5], [0.14, 0.48, 0.1, 0.34], [-0.15, 0.5, 0.05, 0.34]]) put(g, ball, 0x4fa86b, x, y, z, r, r, r); return 0.9; },
  };
  // 작은 물건은 화면에서 잰 가로·세로를 그대로 쓴다. 두께는 보이지 않아 어림한다.
  const SIZED = {
    screen(g) { put(g, cube, 0x7699c0, 0, 0.5, 0, 1, 1, 0.08); put(g, cube, 0x16283c, 0, 0.5, 0.045, 0.92, 0.9, 0.01); },
    cup(g) { put(g, tube, 0x8fd8ff, 0, 0.5, 0, 1, 1, 1); put(g, tube, 0x2c4a63, 0, 0.995, 0, 0.84, 0.02, 0.84); },
    ball(g) { put(g, ball, 0xffa462, 0, 0.5, 0, 1, 1, 1); },
    box(g) { put(g, cube, 0x829ed5, 0, 0.5, 0, 1, 1, 1); put(g, cube, 0xaed4ff, 0, 1.005, 0, 1.03, 0.03, 1.03); },
  };
  function build(label) {
    const g = new T.Group(), k = kindOf(label);
    if (MAKE[k]) g.userData.unit = MAKE[k](g, label); else SIZED[k](g);
    return g;
  }

  // 휴대전화
  const me = new T.Group(); scene.add(me);
  put(me, cube, 0xf1f6ff, 0, EYE, 0, 0.09, 0.18, 0.015); put(me, tube, 0x3d5876, 0, EYE / 2 - 0.05, 0, 0.012, EYE - 0.1, 0.012);
  const nose = new T.Mesh(new T.ConeGeometry(0.1, 0.24, 3), new T.MeshBasicMaterial({ color: MINT })); nose.rotation.x = -Math.PI / 2; nose.position.set(0, 0.02, -0.2); me.add(nose);

  const dots = new T.InstancedMesh(ball, new T.MeshBasicMaterial({ color: SKY }), 800); dots.frustumCulled = false; dots.count = 0; scene.add(dots);
  const dummy = new T.Object3D(), items = new Map(), v3 = new T.Vector3();
  let yaw, tilt, zoom, top = false, far = 4, photo = true;
  const home = () => { yaw = 0.4; tilt = 0.42; zoom = 1; };
  home();

  // 카메라 영상에서 사물만 오려 판에 붙인다.
  const sheet = new T.PlaneGeometry(1, 1);
  function makePhoto() {
    const c = document.createElement('canvas'), map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace;
    map.generateMipmaps = false; map.minFilter = T.LinearFilter;
    const m = new T.Mesh(sheet, new T.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.1, side: T.DoubleSide })); m.visible = false;
    return { m, c, g: c.getContext('2d'), map, at: -1 };
  }
  function snap(p, box, video, mirror, now) {
    if (now - p.at < 0.1) return; // 1초에 10번이면 충분하다
    const W = video.videoWidth, H = video.videoHeight, x = Math.max(0, box.x), y = Math.max(0, box.y);
    const w = Math.min(W, box.x + box.w) - x, h = Math.min(H, box.y + box.h) - y; if (w < 2 || h < 2) return;
    p.at = now;
    const k = 256 / Math.max(w, h), cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
    // 텍스처 크기는 처음 정한 대로 두어야 다시 올릴 때 오류가 없다
    if (!p.map.version) { p.c.width = cw; p.c.height = ch; }
    const { g, c } = p; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    g.save(); g.beginPath(); g.ellipse(c.width / 2, c.height / 2, c.width * 0.62, c.height * 0.62, 0, 0, 7); g.clip();
    if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(video, mirror ? W - x - w : x, y, w, h, 0, 0, c.width, c.height); g.restore();
    p.map.needsUpdate = true; p.m.visible = true;
  }

  const shadowGeo = new T.CircleGeometry(0.5, 32);
  const drop = (id) => { const o = items.get(id); scene.remove(o.g, o.shade, o.pole, o.photo.m); o.photo.map.dispose(); o.photo.m.material.dispose(); o.shade.material.dispose(); o.pole.geometry.dispose(); o.pole.material.dispose(); o.tag.remove(); items.delete(id); };

  function update(tracks, focal, pitch, fovDeg, video, mirror) {
    const live = new Set(), now = performance.now() / 1000;
    for (const k of tracks) {
      if (k.cut || !k.pos) continue; // 거리를 모르는 사물은 세울 자리가 없다
      live.add(k.id);
      if (items.has(k.id) && items.get(k.id).label !== k.label) drop(k.id);
      let o = items.get(k.id);
      const q = level(k.pos, pitch), w = (k.box.w * k.pos.z) / focal, h = (k.box.h * k.pos.z) / focal;
      const v = k.vel?.speed > 0 ? level({ x: k.vel.vx, y: k.vel.vy, z: k.vel.vz }, pitch) : null;
      const unit = CLASSES[k.label][1], floorStand = onFloor(k.label);
      const goal = { x: q.x, y: floorStand ? 0 : Math.max(0, EYE + q.y - h / 2), z: -q.z, r: heading(k.label, k.box, v) };
      if (!o) {
        const tag = document.createElement('span'); tags.append(tag);
        const pole = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3(0, 1, 0)]), new T.LineBasicMaterial({ color: 0x5d7f9f }));
        o = { g: build(k.label), shade: flat(shadowGeo, 0x000000, 0.35), pole, tag, label: k.label, photo: makePhoto(), path: [], ...goal, w, h };
        o.g.rotation.order = 'YXZ'; items.set(k.id, o); scene.add(o.g, o.shade, o.pole, o.photo.m);
      }
      for (const n of ['x', 'y', 'z']) o[n] += (goal[n] - o[n]) * 0.3;
      o.w += (w - o.w) * 0.3; o.h += (h - o.h) * 0.3;
      o.r += Math.atan2(Math.sin(goal.r - o.r), Math.cos(goal.r - o.r)) * 0.2;
      const real = o.g.userData.unit;
      let wide;
      if (real) { // 정해진 모형. 긴 변이 기준인 동물은 키를 화면에서 잰 높이로 맞춘다
        const tall = CLASSES[k.label][2] === 'h' ? unit : o.h;
        o.g.scale.setScalar(tall / real); o.tall = tall; wide = Math.max(o.w, tall * 0.3);
      } else {
        o.g.scale.set(o.w, o.h, kindOf(k.label) === 'screen' ? Math.max(o.w, o.h) : Math.min(o.w, o.h)); o.tall = o.h; wide = o.w;
      }
      o.g.position.set(o.x, o.y, o.z); o.g.rotation.y = o.r;
      if (video && photo) {
        snap(o.photo, k.box, video, mirror, now);
        o.photo.m.position.set(o.x, o.y + o.h / 2, o.z); o.photo.m.scale.set(o.w, o.h, 1);
        if (o.photo.m.visible) o.tall = o.h;
      } else o.photo.m.visible = false;
      o.g.visible = !o.photo.m.visible;
      o.shade.position.set(o.x, 0.006, o.z); o.shade.scale.setScalar(wide * 1.25);
      o.pole.position.set(o.x, 0, o.z); o.pole.scale.y = Math.max(0.001, o.y); o.pole.visible = o.y > 0.05;
      o.g.userData.limbs?.forEach(({ j, dir }) => { j.rotation.x = v ? Math.sin(now * (3 + 3 * Math.min(2, k.vel.speed))) * 0.5 * dir : j.rotation.x * 0.7; });
      const last = o.path.at(-1);
      if (!last || Math.hypot(last[0] - o.x, last[1] - o.z) > Math.max(0.06, far * 0.012)) o.path.push([o.x, o.z, now]);
      o.path = o.path.filter((p) => now - p[2] < 4);
      o.tag.textContent = [`${nameOf(k.label)} ${k.id}`, fmtDist(k.pos.dist), v && fmtSpeed(k)].filter(Boolean).join('  ');
      o.tag.style.borderColor = o.tag.style.color = v ? MOVE : '';
    }
    for (const id of [...items.keys()]) if (!live.has(id)) drop(id);

    const need = Math.max(2.5, ...[...items.values()].map((o) => Math.hypot(o.x, o.z) * 1.15));
    far += (need - far) * 0.08;
    const step = [0.5, 1, 2, 5, 10, 20, 50].find((s) => far / s <= 7) ?? 100;
    floor.scale.set(step, 1, step);
    if (fan.userData.fov !== fovDeg) {
      const a = (fovDeg * Math.PI) / 180; fan.geometry.dispose(); fan.geometry = new T.CircleGeometry(8, 48, Math.PI / 2 - a / 2, a); fan.userData.fov = fovDeg;
    }
    let n = 0; const size = Math.max(0.03, far * 0.007);
    for (const o of items.values()) for (const [x, z] of o.path) {
      if (n >= 800) break;
      dummy.position.set(x, 0.02, z); dummy.scale.setScalar(size); dummy.updateMatrix(); dots.setMatrixAt(n++, dummy.matrix);
    }
    dots.count = n; dots.instanceMatrix.needsUpdate = true;
    draw();
    return step;
  }

  function draw() {
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    if (canvas.clientWidth !== w || canvas.clientHeight !== h || !canvas.dataset.on) { canvas.dataset.on = 1; gl.setSize(w, h); }
    cam.aspect = w / h;
    const t = top ? 1.5 : tilt, d = (far * 0.95 + 0.9) * zoom * Math.max(1, 0.85 / cam.aspect), c = -far * 0.45;
    cam.position.set(Math.sin(yaw) * Math.cos(t) * d, 0.5 + Math.sin(t) * d, c + Math.cos(yaw) * Math.cos(t) * d);
    cam.lookAt(0, 0.5, c); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    for (const o of items.values()) o.photo.m.quaternion.copy(cam.quaternion); // 돌려 봐도 모습이 보이게 늘 보는 쪽을 향한다
    gl.render(scene, cam);
    const placed = []; // 이름표가 겹치면 위로 올린다
    for (const o of [...items.values()].sort((a, b) => b.z - a.z)) {
      v3.set(o.x, o.y + o.tall, o.z).project(cam);
      o.tag.hidden = Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1 || v3.z > 1; if (o.tag.hidden) continue;
      const tw = o.tag.offsetWidth, x = Math.max(4, Math.min(w - tw - 4, ((v3.x + 1) / 2) * w - tw / 2));
      let y = ((1 - v3.y) / 2) * h - 34;
      for (const p of placed.sort((a, b) => b.y - a.y)) if (x < p.x + p.tw && p.x < x + tw && Math.abs(y - p.y) < 28) y = p.y - 28;
      y = Math.max(4, y); placed.push({ x, y, tw }); o.tag.style.transform = `translate(${x}px,${y}px)`;
    }
  }

  const pts = new Map();
  const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  const scale = (k) => { zoom = Math.min(3, Math.max(0.25, zoom * k)); };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, (e) => pts.delete(e.pointerId));
  canvas.addEventListener('pointermove', (e) => {
    const old = pts.get(e.pointerId); if (!old) return;
    const before = pts.size === 2 ? gap() : 0;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) scale(before / Math.max(1, gap()));
    else { yaw -= (e.clientX - old[0]) * 0.008; if (!top) tilt = Math.min(1.45, Math.max(0.06, tilt + (e.clientY - old[1]) * 0.006)); }
    draw();
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); scale(Math.exp(e.deltaY * 0.001)); draw(); }, { passive: false });
  canvas.addEventListener('dblclick', () => { home(); if (top) yaw = 0; draw(); });

  return { update, draw, reset() { [...items.keys()].forEach(drop); }, setPhoto(on) { photo = on; }, setTop(on) { top = on; home(); if (on) yaw = 0; draw(); } };
}
