import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Mesh, Quaternion, Vector3 } from 'three';
import { ALL_BONES } from '../src/bone-map.js';
import { StableCrop, handTarget, pixelsPerMeter } from '../src/crops.js';
import { Breather, applyBreath, lungs } from '../src/breath.js';
import { EyeTracker } from '../src/eyes.js';
import { matchDetail, solveFace } from '../src/face-map.js';
import { LandmarkFilter, QuatFilter, settle } from '../src/filters.js';
import { BodyShape, Part } from '../src/body-shape.js';
import { Facing, shoulderYaw } from '../src/facing.js';
import { faceShare, median, skinShare } from '../src/skin.js';
import { PoseSolver, locateBody, solveHand } from '../src/pose-solver.js';

const V = (x, y, z) => new Vector3(x, y, z);
const near = (a, b, eps = 0.02) => assert.ok(a.distanceTo(b) < eps, `${a.toArray().map((n) => n.toFixed(3))} != ${b.toArray()}`);
const still = (q, eps = 0.05) => q.angleTo(new Quaternion()) < eps;
const bones = new Set(ALL_BONES);
const image = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));

/** Orang utuh dalam ruang kanonik (y ke atas, z ke depan), dikembalikan sebagai landmark MediaPipe. */
function whole(over = {}) {
  const at = {
    11: [0.2, 0.5, 0], 12: [-0.2, 0.5, 0], 13: [0.25, 0.2, 0], 14: [-0.25, 0.2, 0], 15: [0.25, 0, 0], 16: [-0.25, 0, 0],
    23: [0.1, 0, 0], 24: [-0.1, 0, 0], 25: [0.1, -0.4, 0], 26: [-0.1, -0.4, 0], 27: [0.1, -0.8, 0], 28: [-0.1, -0.8, 0],
    ...over.points,
  };
  for (const [ankle, heel, toe, dir] of [[27, 29, 31, over.leftToe], [28, 30, 32, over.rightToe]]) {
    const d = dir ?? [0, 0, 0.15];
    at[heel] = at[ankle];
    at[toe] = at[ankle].map((v, i) => v + d[i]);
  }
  return Array.from({ length: 33 }, (_, i) => {
    const [x, y, z] = at[i] ?? [0, 0, 0];
    return { x, y: -y, z: -z, visibility: 1 };
  });
}
const full = (pose, opt) => new PoseSolver().solve({ head: new Quaternion(), pose, poseImage: image, hands: {} }, bones, { legs: true, ...opt });
const world = (b, ...names) => names.reduce((q, n) => q.multiply(b[n]), new Quaternion());
const LEFT = ['hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot'];
const RIGHT = ['hips', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'];

test('berdiri tegak menghasilkan kaki netral', () => {
  const { bones: b, seen } = full(whole());
  for (const n of ['hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightFoot', 'spine']) assert.ok(still(b[n]), n);
  assert.deepEqual(seen.legs, { left: true, right: true });
});

test('angkat lutut mengikuti arah paha dan betis', () => {
  const { bones: b } = full(whole({ points: { 25: [0.1, 0, 0.4], 27: [0.1, -0.4, 0.4] } }));
  near(V(0, -1, 0).applyQuaternion(world(b, ...LEFT.slice(0, 2))), V(0, 0, 1));
  near(V(0, -1, 0).applyQuaternion(world(b, ...LEFT.slice(0, 3))), V(0, -1, 0));
  near(V(0, 0, 1).applyQuaternion(world(b, ...LEFT)), V(0, 0, 1), 0.05);
});

test('telapak kaki mengikuti arah jari kaki, termasuk jinjit', () => {
  const { bones: b } = full(whole({ leftToe: [0.1, 0, 0.1], rightToe: [0, -0.12, 0.06] }));
  near(V(0, 0, 1).applyQuaternion(world(b, ...LEFT)), V(0.707, 0, 0.707), 0.05);
  assert.ok(V(0, 0, 1).applyQuaternion(world(b, ...RIGHT)).y < -0.7);
});

test('membungkuk menggerakkan badan, kaki tetap', () => {
  const pose = whole({ points: { 11: [0.2, 0.35, 0.35], 12: [-0.2, 0.35, 0.35] } });
  const b = full(pose).bones;
  near(V(0, 1, 0).applyQuaternion(world(b, 'hips', 'spine', 'chest', 'upperChest')), V(0, 0.707, 0.707), 0.05);
  near(V(0, -1, 0).applyQuaternion(world(b, ...LEFT.slice(0, 2))), V(0, -1, 0), 0.05);
  assert.ok(still(full(pose, { neutralPitch: Math.PI / 4 }).bones.spine), 'kalibrasi menghapus condong bawaan');
});

test('berputar 90 derajat memutar pinggul dan telapak', () => {
  const b = full(whole({
    points: { 11: [0, 0.5, -0.2], 12: [0, 0.5, 0.2], 23: [0, 0, -0.1], 24: [0, 0, 0.1], 25: [0, -0.4, -0.1], 26: [0, -0.4, 0.1], 27: [0, -0.8, -0.1], 28: [0, -0.8, 0.1] },
    leftToe: [0.15, 0, 0], rightToe: [0.15, 0, 0],
  })).bones;
  near(V(0, 0, 1).applyQuaternion(b.hips), V(1, 0, 0), 0.05);
  near(V(0, 0, 1).applyQuaternion(world(b, ...LEFT)), V(1, 0, 0), 0.05);
});

test('kaki tak terlihat kembali berdiri', () => {
  const hidden = image.map((p, i) => (i >= 25 ? { ...p, visibility: 0.1 } : p));
  const pose = whole({ points: { 25: [0.1, 0, 0.4] } });
  const { bones: b, legs } = new PoseSolver().solve({ pose, poseImage: hidden, hands: {} }, bones, { legs: true });
  assert.equal(legs, null);
  assert.ok(still(b.leftUpperLeg));
});

/** Tangan dengan sudut diketahui, dibangun ruas demi ruas. */
function hand(side, { curl = [0, 0, 0], spread = 0, thumb = [0.6, 0, 0.8] } = {}) {
  const d = side === 'left' ? 1 : -1;
  const pts = [V(0, 0, 0)];
  const t = V(d * thumb[0], thumb[1], thumb[2]).normalize();
  for (let i = 0; i < 4; i++) pts.push(V(d * 0.02, 0, 0.025).addScaledVector(t, i * 0.03));
  for (const z of [0.03, 0, -0.02, -0.04]) {
    let p = V(d * 0.09, 0, z);
    let a = 0;
    const y = z === 0.03 ? spread : 0;
    pts.push(p);
    for (const [i, c] of curl.entries()) {
      a += c;
      p = p.clone().addScaledVector(V(d * Math.cos(a) * Math.cos(y), -Math.sin(a), Math.cos(a) * Math.sin(y)), [0.04, 0.025, 0.02][i]);
      pts.push(p);
    }
  }
  return pts.map((p) => ({ x: p.x, y: -p.y, z: -p.z }));
}

test('tiap sendi jari terbaca sendiri-sendiri di kedua tangan', () => {
  for (const side of ['left', 'right']) {
    const d = side === 'left' ? 1 : -1;
    const { fingers: f, world: palm } = solveHand(side, hand(side, { curl: [0.3, 0.9, 0.6] }));
    assert.ok(still(palm, 0.02));
    const bend = (n) => -d * 2 * Math.atan2(f[side + n].z, f[side + n].w);
    for (const [n, want] of [['MiddleProximal', 0.3], ['MiddleIntermediate', 0.9], ['MiddleDistal', 0.6]]) {
      assert.ok(Math.abs(bend(n) - want) < 0.05, `${side}${n} ${bend(n)}`);
    }
  }
});

test('regangan telunjuk dan arah ibu jari', () => {
  const index = solveHand('left', hand('left', { spread: 0.35 })).fingers.leftIndexProximal;
  const dir = V(1, 0, 0).applyQuaternion(index);
  assert.ok(dir.z > 0.2 && Math.abs(dir.y) < 0.05, 'telunjuk membuka ke arah ibu jari');
  const thumbRest = [V(0.6, 0, 0.8), V(0.6, 0, 0.8), V(0.6, 0, 0.8)];
  assert.ok(still(solveHand('left', hand('left'), { thumbRest }).fingers.leftThumbMetacarpal, 0.03));
  const f = solveHand('left', hand('left', { thumb: [0.2, 0, 1] }), { thumbRest }).fingers;
  near(thumbRest[0].clone().applyQuaternion(world(f, 'leftThumbMetacarpal', 'leftThumbProximal')), V(0.2, 0, 1).normalize(), 0.05);
});

test('wajah: netral pribadi, kedip sebelah, alis, senyum', () => {
  const rest = { browInnerUp: 0.3, browOuterUpLeft: 0.1, browOuterUpRight: 0.1, eyeBlinkLeft: 0.15, eyeBlinkRight: 0.15, mouthSmileLeft: 0.2, mouthSmileRight: 0.2 };
  const size = { eyeLeft: 0.3, eyeRight: 0.3, mouthOpen: 0.01, mouthWidth: 0.35 };
  const neutral = { shapes: rest, metrics: size };
  const calm = solveFace(rest, {}, { metrics: size, neutral });
  for (const [k, v] of Object.entries({ ...calm.detail, ...calm.presets })) assert.ok(v < 0.02, `${k} ${v}`);

  const wink = solveFace(rest, {}, { neutral, metrics: size, eyes: { Left: 1, Right: 0 } });
  assert.ok(wink.presets.blinkLeft === 1 && wink.presets.blinkRight === 0 && wink.arkit.eyeBlinkLeft === 1);

  const talk = solveFace({ ...rest, jawOpen: 0.1 }, {}, { neutral, metrics: { ...size, mouthOpen: 0.2 } });
  assert.ok(talk.presets.aa > 0.8, 'bukaan bibir terbaca walau blendshape rahang lemah');

  const joy = solveFace({ ...rest, browInnerUp: 0.8, browOuterUpLeft: 0.8, browOuterUpRight: 0.8, mouthSmileLeft: 0.8, mouthSmileRight: 0.8 }, {}, { neutral, metrics: size });
  assert.ok(joy.detail.browUp > 0.9 && joy.detail.smile > 0.9 && joy.detail.browDown === 0);
  assert.equal(matchDetail(['Face_Blendshape.Fcl_BRW_Angry', 'x'])[0].morph, 'Face_Blendshape.Fcl_BRW_Angry');
});

test('letak badan dan potongan gambar', () => {
  const w = whole();
  const at = (cx, k) => w.map((p) => ({ x: cx + (p.x * k) / 1.5, y: 0.5 + p.y * k, visibility: 1 }));
  const a = locateBody(w, at(0.5, 0.5), 1.5);
  const b = locateBody(w, at(0.7, 0.25), 1.5);
  assert.ok(Math.abs(b.distance / a.distance - 2) < 0.01, 'setengah ukuran berarti dua kali lebih jauh');
  assert.ok(Math.abs(a.x) < 0.01 && Math.abs(b.x - 1.2) < 0.01);
  const pose = { world: w, image: at(0.5, 0.5) };
  const ppm = pixelsPerMeter(pose, 1500, 1000);
  assert.ok(Math.abs(ppm - 500) < 5);
  assert.ok(Math.abs(handTarget('left', pose, 1500, 1000, ppm).size - 220) < 5);
  const c = new StableCrop(0.15);
  const first = c.update({ cx: 100, cy: 100, size: 100 });
  assert.deepEqual(c.update({ cx: 108, cy: 100, size: 105 }), first);
  assert.notDeepEqual(c.update({ cx: 130, cy: 100, size: 100 }), first);
});

test('filter meredam getaran tetapi mengejar gerakan', () => {
  const f = new LandmarkFilter({ min: 1.4, beta: 7 });
  const xs = [];
  for (let i = 0; i < 60; i++) xs.push(f.apply([{ x: i % 2 ? 0.004 : -0.004, y: 0, z: 0 }], i * 33)[0].x);
  const tail = xs.slice(20);
  assert.ok(Math.max(...tail) - Math.min(...tail) < 0.004);
  let x = 0;
  for (let i = 60; i < 66; i++) x = f.apply([{ x: 0.5, y: 0, z: 0 }], i * 33)[0].x;
  assert.ok(x > 0.4, `${x}`);
});

/** Jalankan EyeTracker 30 fps; tiap langkah = [kiri, kanan] sebagai [bukaan, blendshape]. */
function eyeRun() {
  const e = new EyeTracker();
  let now = 0;
  return (frames, left, right, opt = {}) => {
    const seen = [];
    for (let i = 0; i < frames; i++) {
      now += 33;
      const j = i % 2 ? 0.012 : -0.012;
      seen.push(e.update({ eyeBlinkLeft: left[1] + j, eyeBlinkRight: right[1] - j }, { eyeLeft: left[0] + j, eyeRight: right[0] - j }, { now, ...opt }));
    }
    return seen;
  };
}
const OPEN = [0.3, 0.1];

test('satu mata bisa ditutup dan ditahan walau mata sebelahnya ikut terseret', () => {
  for (const flip of [false, true]) {
    const run = eyeRun();
    const go = (n, a, b) => run(n, ...(flip ? [b, a] : [a, b])).map((v) => (flip ? [v.Right, v.Left] : [v.Left, v.Right]));
    assert.ok(go(40, OPEN, OPEN).every(([a, b]) => a === 0 && b === 0), 'mata terbuka tidak bergetar');
    // Angka seretan diambil dari pengukuran: mata terbuka terbaca 0,64 kali bukaan normal.
    const held = go(90, [0.1, 0.55], [0.19, 0.25]).slice(4);
    assert.ok(held.every(([a, b]) => a > 0.95 && b < 0.05), JSON.stringify(held.find(([a, b]) => a <= 0.95 || b >= 0.05)));
    const back = go(20, OPEN, OPEN).slice(6);
    assert.ok(back.every(([a, b]) => a === 0 && b === 0));
  }
});

test('kedipan cepat menutup penuh di kedua mata, mata sipit tetap terbuka', () => {
  const run = eyeRun();
  run(40, OPEN, OPEN);
  const blink = [...run(1, [0.2, 0.3], [0.21, 0.28]), ...run(2, [0.12, 0.5], [0.14, 0.42]), ...run(1, [0.22, 0.3], [0.21, 0.28]), ...run(6, OPEN, OPEN)];
  assert.ok(Math.max(...blink.map((v) => v.Left)) === 1 && Math.max(...blink.map((v) => v.Right)) === 1);
  assert.ok(blink.every((v) => Math.abs(v.Left - v.Right) < 0.05), 'kedipan biasa tidak terbaca sebagai kedipan sebelah');
  assert.deepEqual(blink.at(-1), { Left: 0, Right: 0 });
  const narrow = eyeRun();
  assert.deepEqual(narrow(40, [0.16, 0.3], [0.16, 0.3]).at(-1), { Left: 0, Right: 0 });
});

/** Badan tegak menghadap kamera dengan titik gambar yang sesuai; siku kiri melebar, pergelangan di pinggang. */
function backScene({ vis = 0.3, z = -0.1 } = {}) {
  const pose = whole({ points: { 13: [0.3, 0.25, -0.08], 15: [0.05, 0.1, z] } });
  const img = pose.map((p) => ({ x: 0.5 + p.x / 3, y: 0.5 + p.y / 2.4, visibility: 1 }));
  img[15].visibility = vis;
  return { pose, poseImage: img };
}
const armOf = (b, side) => {
  const q = world(b, 'hips', 'spine', 'chest', 'upperChest', side + 'Shoulder', side + 'UpperArm');
  const rest = V(side === 'left' ? 1 : -1, 0, 0);
  return { upper: rest.clone().applyQuaternion(q), lower: rest.clone().applyQuaternion(q.multiply(b[side + 'LowerArm'])) };
};

test('tangan di belakang badan: lengan bawah ke punggung dan tidak kedap-kedip', () => {
  for (const scene of [backScene(), backScene({ vis: 0.75 }), backScene({ vis: 0.35, z: 0.12 })]) {
    const s = new PoseSolver();
    let r;
    const modes = [];
    for (let now = 0; now < 1500; now += 33) {
      const p = structuredClone(scene);
      p.poseImage[15].visibility += (now / 33) % 2 ? 0.06 : -0.06;
      r = s.solve({ head: null, ...p, hands: {} }, bones, { legs: true, now, handsOn: true });
      modes.push(r.seen.mode.leftArm);
    }
    assert.ok(modes.slice(12).every((m) => m === 'behind'), modes.join());
    const { upper, lower } = armOf(r.bones, 'left');
    assert.ok(upper.z < -0.2 && upper.y < -0.4 && lower.x < -0.4 && lower.z < 0, `${upper.toArray()} | ${lower.toArray()}`);
    assert.equal(r.seen.mode.rightArm, 'track');
  }
});

test('tangan di depan perut tetap mengikuti kamera', () => {
  const s = new PoseSolver();
  const scene = backScene({ vis: 0.95, z: 0.2 });
  let r;
  for (let now = 0; now < 1500; now += 33) r = s.solve({ ...scene, hands: {} }, bones, { legs: true, now, handsOn: true });
  assert.equal(r.seen.mode.leftArm, 'track');
  assert.ok(armOf(r.bones, 'left').lower.z > 0.5);
});

test('napas: halus, sesuai kecepatan, kepala dan lengan tidak mengayun', () => {
  assert.ok(lungs(0) === 0 && lungs(0.4) === 1 && lungs(0.95) === 0);
  for (const rate of [8, 30]) {
    const b = new Breather();
    let prev = 0;
    let peaks = 0;
    let rising = false;
    for (let i = 0; i < 60 * 120; i++) {
      const v = b.update(1 / 60, rate, 1);
      if (i > 120) assert.ok(Math.abs(v - prev) < 0.05, 'tanpa sentakan');
      if (rising && v < prev) peaks++;
      if (v !== prev) rising = v > prev;
      prev = v;
    }
    assert.ok(Math.abs(peaks / 2 - rate) <= 1, `${peaks / 2} napas per menit`);
  }
  const pose = full(whole()).bones;
  const inhale = applyBreath(pose, 0.6, bones);
  const chain = ['hips', 'spine', 'chest', 'upperChest'];
  assert.ok(world(pose, ...chain).angleTo(world(inhale, ...chain)) > 0.01);
  assert.ok(world(pose, ...chain, 'neck', 'head').angleTo(world(inhale, ...chain, 'neck', 'head')) < 1e-3);
  assert.ok(world(pose, ...chain, 'leftShoulder', 'leftUpperArm').angleTo(world(inhale, ...chain, 'leftShoulder', 'leftUpperArm')) < 1e-3);
});

test('getaran kepala diredam, tolehan cepat tetap diikuti', () => {
  const f = new QuatFilter({ min: 1.5, beta: 6, dead: 0.12 });
  const yaw = (a) => new Quaternion(0, Math.sin(a / 2), 0, Math.cos(a / 2));
  let worst = 0;
  for (let i = 0; i < 60; i++) { const q = f.apply(yaw(i % 2 ? 0.01 : -0.01), i * 33); if (i > 20) worst = Math.max(worst, q.angleTo(yaw(0))); }
  assert.ok(worst < 0.004, String(worst));
  let q;
  for (let i = 60; i < 66; i++) q = f.apply(yaw(0.6), i * 33);
  assert.ok(q.angleTo(yaw(0.6)) < 0.08, String(q.angleTo(yaw(0.6))));
  assert.ok(settle(0.001, 0.03) < 0.1 && settle(0.05, 0.03) === 1 && settle(0.001, 0) === 1);
});

test('getaran acak 3 cm diredam, ayunan dan lambaian tetap terikuti', () => {
  const opt = { min: 1.4, beta: 7, dead: 0.06, calm: 0.9 };
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const spread = (o) => {
    const f = new LandmarkFilter(o);
    const xs = [];
    for (let i = 0; i < 300; i++) xs.push(f.apply([{ x: rnd() * 0.06, y: rnd() * 0.06, z: rnd() * 0.06 }], i * 33)[0].x);
    return Math.sqrt(xs.slice(30).reduce((s, x) => s + x * x, 0) / 270);
  };
  assert.ok(spread(opt) < spread({ min: 1.4, beta: 7 }) * 0.75, `${spread(opt)} vs ${spread({ min: 1.4, beta: 7 })}`);
  // Lambaian 2 Hz selebar 30 cm: puncaknya tidak boleh terpangkas banyak.
  const f = new LandmarkFilter(opt);
  let peak = 0;
  for (let i = 0; i < 120; i++) { const x = f.apply([{ x: 0.15 * Math.sin((i * 33 * 2 * Math.PI * 2) / 1000), y: 0, z: 0 }], i * 33)[0].x; if (i > 40) peak = Math.max(peak, x); }
  assert.ok(peak > 0.11, String(peak));
});

test('pelacak yakin tangan di depan, tetapi di sana hanya ada baju: tangan dianggap di belakang', () => {
  const run = (skin, points) => {
    const s = new PoseSolver();
    let r;
    const scene = backScene({ vis: 0.97, z: 0.2 });
    if (points) scene.pose = whole({ points });
    for (let now = 0; now < 1500; now += 33) r = s.solve({ ...scene, hands: {}, skin: { left: skin } }, bones, { legs: true, now, handsOn: true });
    return r.seen.mode.leftArm;
  };
  assert.equal(run(0.02), 'behind');
  assert.equal(run(0.7), 'track', 'kepalan di depan perut');
  assert.equal(run(null), 'track', 'baju sewarna kulit: jangan menebak');
  assert.equal(run(0.02, { 13: [0.25, 0.2, 0.05], 15: [-0.05, 0.28, 0.2] }), 'track', 'bersedekap');
  assert.equal(run(0.02, { 13: [0.28, 0.25, -0.05], 15: [0.19, 0.02, 0.05] }), 'track', 'tangan di saku');
});

test('warna kulit dibandingkan dengan wajah dan baju pengguna sendiri', () => {
  const fill = (...c) => new Uint8ClampedArray(Array.from({ length: 50 }, () => [...c, 255]).flat());
  for (const [face, shirt] of [[[224, 180, 160], [30, 40, 90]], [[92, 60, 45], [225, 225, 230]], [[190, 140, 110], [70, 70, 72]]]) {
    assert.deepEqual(median(fill(...face)), face);
    assert.ok(skinShare(fill(...face.map((v) => v * 0.8)), face, shirt) > 0.9, 'tangan sedikit lebih gelap');
    assert.equal(skinShare(fill(...shirt.map((v) => v * 0.85)), face, shirt), 0);
  }
  assert.equal(skinShare(fill(200, 160, 140), [210, 170, 150], [205, 165, 148]), null);
});

test('lengan tertutup tidak membuat badan menyamping selama wajah menghadap kamera', () => {
  const side = whole({ points: { 11: [0.02, 0.5, -0.18], 12: [-0.02, 0.5, 0.18], 23: [0.02, 0, -0.1], 24: [-0.02, 0, 0.1] } });
  const run = (vis) => {
    const img = image.map((p, i) => (i === 15 || i === 16 ? { ...p, visibility: vis } : p));
    const b = new PoseSolver().solve({ head: new Quaternion(), pose: side, poseImage: img, hands: {} }, bones, { legs: true }).bones;
    return V(0, 0, 1).applyQuaternion(world(b, 'hips', 'spine', 'chest', 'upperChest'));
  };
  assert.ok(run(0.2).z > 0.9, 'lengan tidak terlihat: ikut arah wajah');
  assert.ok(run(0.95).z < 0.2, 'lengan terlihat: putaran badan tetap dipercaya');
});

/** Putar seluruh landmark mengelilingi sumbu tegak, seperti orang yang berputar di tempat. */
const spun = (pose, deg) => {
  const [c, s] = [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
  return pose.map((p) => { const z = -p.z; return { ...p, x: p.x * c + z * s, z: -(-p.x * s + z * c) }; });
};
const TRUNK = ['hips', 'spine', 'chest', 'upperChest'];

test('berputar 360 derajat: badan, pinggul, dan condongnya benar di semua sudut, dengan atau tanpa kaki di gambar', () => {
  const half = image.map((p, i) => (i >= 25 ? { ...p, visibility: 0.05 } : p));
  const lean = whole({ points: { 11: [0.2, 0.45, 0.2], 12: [-0.2, 0.45, 0.2] } });
  for (const [name, img] of [['utuh', image], ['setengah badan', half]]) {
    const solver = new PoseSolver();
    let hipsBefore = null;
    for (let deg = 0; deg <= 360; deg += 5) {
      const face = deg < 60 || deg > 300 ? new Quaternion().setFromAxisAngle(V(0, 1, 0), deg * Math.PI / 180) : null;
      const b = solver.solve({ head: face, pose: spun(lean, deg), poseImage: img, hands: {} }, bones, { legs: true, now: deg * 14 }).bones;
      const q = world(b, ...TRUNK);
      const rad = deg * Math.PI / 180;
      const fwd = V(0, 0, 1).applyQuaternion(q).setY(0).normalize();
      assert.ok(fwd.dot(V(Math.sin(rad), 0, Math.cos(rad))) > 0.985, name + ' arah ' + deg);
      const up = V(0, 1, 0).applyQuaternion(q);
      assert.ok(up.dot(V(Math.sin(rad), 0, Math.cos(rad))) > 0.2, name + ' condong ke depan badan ' + deg);
      if (hipsBefore) assert.ok(hipsBefore.angleTo(b.hips) < 0.3, name + ' pinggul melompat ' + deg);
      hipsBefore = b.hips;
      if (deg > 75 && deg < 285) assert.ok(V(0, 0, 1).applyQuaternion(b.hips).dot(fwd) > 0.9, name + ' pinggul tertinggal ' + deg);
    }
  }
});

test('kiri-kanan yang tertukar saat membelakangi kamera dibetulkan, balik badan sungguhan diikuti', () => {
  const f = new Facing();
  const none = { front: false, back: null };
  const swapSides = (p) => p.map((_, i) => p[i < 11 ? i : i % 2 ? i + 1 : i - 1]);
  const yaw = (deg) => shoulderYaw(spun(whole(), deg));
  assert.ok(Math.abs(yaw(70) - 70 * Math.PI / 180) < 0.01, 'arah putar sama dengan ruang karakter');
  for (let d = 0; d <= 180; d += 6) assert.equal(f.update(yaw(d), { ...none, now: d * 10 }), false);
  const wrong = shoulderYaw(swapSides(spun(whole(), 180)));
  for (let now = 1833; now < 3500; now += 33) assert.equal(f.update(wrong, { ...none, now }), true, 'orang tidak berbalik dalam satu frame');
  for (let now = 3500; now < 9000; now += 33) assert.equal(f.update(wrong, { ...none, back: 1, now }), true, 'rambut di tempat wajah: tetap punggung');
  assert.equal(f.update(yaw(0), { front: true, back: null, now: 9033 }), false, 'wajah muncul: menghadap depan');
  let swap;
  for (let now = 9066; now < 14000; now += 33) swap = f.update(yaw(180), { ...none, now });
  assert.equal(swap, false, 'bacaan yang bertahan lama akhirnya dipercaya');
});

test('rambut dibedakan dari wajah', () => {
  const fill = (c) => Uint8ClampedArray.from({ length: 400 }, (_, i) => (i % 4 === 3 ? 255 : c[i % 4]));
  assert.ok(faceShare(fill([225, 185, 165]), [235, 200, 180]) > 0.95);
  assert.ok(faceShare(fill([70, 45, 35]), [235, 200, 180]) < 0.05);
  assert.ok(faceShare(fill([25, 20, 20]), [110, 75, 60]) < 0.05, 'kulit gelap dan rambut hitam');
});

test('titik di dalam badan didorong keluar ke sisi yang benar', () => {
  const skin = [];
  for (let y = 0; y <= 0.5; y += 0.01) for (let a = 0; a < 360; a += 10) skin.push([0.15 * Math.cos(a * Math.PI / 180), y, 0.1 * Math.sin(a * Math.PI / 180)]);
  const part = new Part(skin);
  const go = (x, y, z, side, r = 0.02) => { const d = part.push(V(x, y, z), r, side); return d && [x + d[0], z + d[1]]; };
  assert.equal(go(0, 0.25, 0.14, 1), null, 'di luar: tidak disentuh');
  assert.equal(go(0, 0.7, 0, 1), null, 'di atas badan');
  assert.ok(Math.abs(go(0, 0.25, 0.02, 1)[1] - 0.12) < 0.01, 'keluar ke depan');
  assert.ok(go(0.03, 0.25, -0.03, 1)[1] > 0.09, 'tebakan sedikit di belakang sumbu tetap keluar ke depan');
  assert.ok(go(0.03, 0.25, 0.03, -1)[1] < -0.09, 'tangan di belakang keluar ke belakang');
  assert.ok(go(0.14, 0.25, 0, 1)[0] > 0.155, 'lengan di samping keluar ke samping');
  // Menyusuri badan tidak boleh membuat tangan melompat.
  let last = null;
  for (let x = -0.2; x <= 0.2; x += 0.005) {
    const p = go(x, 0.25, 0.03, 1) ?? [x, 0.03];
    if (last) assert.ok(Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.03, 'lompat di x=' + x.toFixed(3));
    last = p;
  }
});

/** Karakter tiruan: badan lonjong di tulang pinggul, dengan dua lengan. */
function dummy() {
  const root = new Group();
  const nodes = {};
  const add = (name, parent, x, y, z) => { const b = new Bone(); b.position.set(x, y, z); (nodes[parent] ?? root).add(b); nodes[name] = b; };
  add('hips', null, 0, 1, 0);
  add('head', 'hips', 0, 0.55, 0);
  for (const [s, d] of [['left', 1], ['right', -1]]) {
    add(s + 'UpperArm', 'hips', d * 0.17, 0.42, 0);
    add(s + 'LowerArm', s + 'UpperArm', d * 0.24, 0, 0);
    add(s + 'Hand', s + 'LowerArm', d * 0.22, 0, 0);
  }
  const pts = [];
  for (let y = 0; y < 0.4; y += 0.01) for (let a = 0; a < 360; a += 10) pts.push(0.14 * Math.cos(a * Math.PI / 180), y, 0.1 * Math.sin(a * Math.PI / 180));
  nodes.hips.add(new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3))));
  return { root, bones: new Set(Object.keys(nodes)), node: (b) => nodes[b] ?? null, skinNode: (b) => nodes[b] ?? null, nodes };
}

test('lengan yang menembus badan ditahan di luar, dan pindah depan-belakang tanpa melompat', () => {
  const a = dummy();
  const shape = new BodyShape(a);
  const aim = (from, to) => new Quaternion().setFromUnitVectors(from, to.clone().normalize());
  const at = (b) => a.nodes[b].getWorldPosition(V(0, 0, 0));
  /** Lengan kiri dengan siku turun dan lengan bawah menuju badan pada kedalaman z. */
  const step = (z, side) => {
    const upper = aim(V(1, 0, 0), V(0.35, -1, 0));
    const lower = upper.clone().invert().multiply(aim(V(1, 0, 0), V(-1, -0.1, z)));
    const pose = { hips: new Quaternion(), leftUpperArm: upper, leftLowerArm: lower, leftHand: new Quaternion() };
    for (const [n, q] of Object.entries(pose)) a.nodes[n].quaternion.copy(q);
    a.root.updateMatrixWorld(true);
    const raw = at('leftHand');
    for (const [n, q] of Object.entries(shape.resolve(pose, { left: side, right: 1 }, 1 / 60))) a.nodes[n].quaternion.copy(q);
    a.root.updateMatrixWorld(true);
    return { raw, w: at('leftHand') };
  };
  const outside = (p) => Math.hypot(p.x / 0.14, p.z / 0.1) > 1;
  let r;
  for (let i = 0; i < 60; i++) r = step(-0.05, 1);
  assert.ok(!outside(r.raw), 'pose asli memang menembus');
  assert.ok(outside(r.w) && r.w.z > 0.08, 'ditahan di depan');
  assert.ok(Math.abs(at('leftLowerArm').distanceTo(r.w) - 0.22) < 1e-4, 'panjang lengan tetap');
  let last = r.w;
  let worst = 0;
  for (let i = 0; i < 90; i++) { r = step(-0.05, -1); worst = Math.max(worst, r.w.distanceTo(last)); last = r.w; }
  assert.ok(worst < 0.06, 'langkah terbesar ' + worst.toFixed(3));
  assert.ok(outside(r.w) && r.w.z < -0.08, 'berakhir di belakang');
  for (let i = 0; i < 60; i++) r = step(3, 1);
  assert.ok(r.raw.distanceTo(r.w) < 1e-6, 'lengan di luar badan tidak diubah');
});
