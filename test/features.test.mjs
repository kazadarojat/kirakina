import assert from 'node:assert/strict';
import test from 'node:test';
import { AnimationClip, Bone, Group, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { RigBones } from '../src/avatar.js';
import { GestureGate, classify, raisedHand } from '../src/gestures.js';
import { analyse, stepsFor } from '../src/guide.js';
import { BUILTIN, ClipSource, MotionPlayer, builtinPose, builtinSource, fold } from '../src/motions.js';
import { fitScale } from '../src/props.js';
import { KEY_DEFAULTS, mergeKeys } from '../src/shortcuts.js';

/** Tangan buatan: telapak menghadap kamera, jari ke atas (y dunia ke bawah). bend 0 lurus, 1 menekuk. */
function hand({ index = 0, middle = 0, ring = 0, little = 0, thumb = 'side' }) {
  const p = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  [index, middle, ring, little].forEach((bend, i) => {
    const [b, x] = [5 + i * 4, -0.03 + i * 0.02];
    p[b] = { x, y: -0.09, z: 0 };
    const dir = (a) => [-Math.cos(a), -Math.sin(a)]; // y, z
    let [y, z] = [-0.09, 0];
    [0.04, 0.025, 0.02].forEach((l, k) => { const [dy, dz] = dir(bend * [1.4, 3, 4][k]); y += dy * l; z += dz * l; p[b + 1 + k] = { x, y, z }; });
  });
  const T = { side: [[-0.03, -0.03], [-0.055, -0.055], [-0.08, -0.075]], up: [[-0.03, -0.05], [-0.035, -0.09], [-0.035, -0.135]], tuck: [[-0.025, -0.04], [-0.01, -0.06], [0.0, -0.075]] }[thumb];
  p[1] = { x: -0.02, y: -0.015, z: 0 };
  T.forEach(([x, y], i) => { p[2 + i] = { x, y, z: thumb === 'tuck' ? -0.03 : 0 }; });
  return p;
}
const FIST = { index: 1, middle: 1, ring: 1, little: 1 };

test('isyarat tangan dibedakan', () => {
  assert.equal(classify(hand({ ring: 1, little: 1, thumb: 'tuck' })), 'v');
  assert.equal(classify(hand({ middle: 1, ring: 1 })), 'ily');
  assert.equal(classify(hand({ middle: 1, ring: 1, little: 1, thumb: 'tuck' })), 'point');
  assert.equal(classify(hand({})), 'open');
  assert.equal(classify(hand({ ...FIST, thumb: 'tuck' })), 'fist');
  // Jempol ke atas: kepalan miring dengan jempol tegak lurus terhadap jari.
  const side = hand({ ...FIST }).map(({ x, y, z }) => ({ x: -y, y: x, z }));
  side[2] = { x: 0.04, y: -0.05, z: 0 }; side[3] = { x: 0.05, y: -0.08, z: 0 }; side[4] = { x: 0.05, y: -0.11, z: 0 };
  assert.equal(classify(side), 'thumb');
  assert.equal(classify(null), null);
  assert.equal(classify(hand({ index: 0.45, middle: 0.45, ring: 0.45, little: 0.45 })), null, 'tangan santai');
});

test('isyarat harus ditahan, sekali picu, dan hanya saat tangan terangkat', () => {
  const g = new GestureGate();
  const fired = [];
  for (let t = 0; t < 3000; t += 50) { const id = g.update(t > 1000 && t < 1100 ? null : 'v', t); if (id) fired.push(t); }
  assert.deepEqual(fired, [600], 'hilang sekejap tidak memicu ulang');
  for (let t = 3000; t < 3500; t += 50) g.update(null, t);
  let again = 0;
  for (let t = 3500; t < 4500; t += 50) if (g.update('v', t)) again++;
  assert.equal(again, 1);
  const image = Array.from({ length: 33 }, () => ({ x: 0, y: 0.5 }));
  const r = { hands: { left: { world: hand({}) } }, pose: { image } };
  image[15] = { x: 0, y: 0.8 };
  assert.equal(raisedHand(r), null);
  image[15] = { x: 0, y: 0.2 };
  assert.equal(raisedHand(r), 'open');
});

test('kalibrasi terpandu menyesuaikan kekuatan dan mengenali yang tidak terbaca', () => {
  const many = (o) => Array.from({ length: 20 }, () => ({ eyes: { Left: 0.05, Right: 0.05 }, open: 0, smile: 0, brow: 0, ...o }));
  const weakEyes = analyse({ neutral: many({}), left: many({ eyes: { Left: 0.5, Right: 0.2 } }), right: many({ eyes: { Left: 0.2, Right: 0.48 } }), both: many({ eyes: { Left: 0.55, Right: 0.5 } }), mouth: many({ open: 0.5 }), smile: many({ smile: 1 }), brow: many({ brow: 0.02 }) });
  assert.ok(weakEyes.set.blinkGain > 1.4 && weakEyes.set.blinkGain <= 2, `${weakEyes.set.blinkGain}`);
  assert.equal(weakEyes.set.linkBlink, false);
  assert.equal(weakEyes.set.mouthGain, 1.9);
  assert.equal(weakEyes.set.smileGain, 0.95);
  assert.ok(!('browGain' in weakEyes.set) && weakEyes.weak.includes('brow'));
  const sleepy = analyse({ neutral: many({ eyes: { Left: 0.2, Right: 0.2 } }), both: many({ eyes: { Left: 0.4, Right: 0.4 } }) });
  assert.ok(sleepy.set.blinkGain <= 1, 'mata sayu tidak dibuat terpejam terus');
  const noWink = analyse({ left: many({}), right: many({}) });
  assert.ok(noWink.set.linkBlink && noWink.weak.includes('wink'));
  assert.deepEqual(analyse({}), { set: {}, weak: [] });
  assert.equal(stepsFor(true).at(-1), 'body');
});

test('gerakan bawaan: nilainya wajar dan telapak tetap rata', () => {
  const bones = new Set(['hips', 'spine', 'chest', 'upperChest', 'neck', 'head']);
  for (const [id, , length] of BUILTIN) for (let t = 0; t <= length; t += 0.1) {
    const p = builtinPose(id, t, bones, [0.4, 0.4]);
    for (const [n, q] of Object.entries(p.bones)) assert.ok(Math.abs(q.length() - 1) < 1e-6, `${id} ${n}`);
    for (const s of ['left', 'right']) {
      const foot = p.bones.hips.clone().multiply(p.bones[`${s}UpperLeg`]).multiply(p.bones[`${s}LowerLeg`]).multiply(p.bones[`${s}Foot`]);
      assert.ok(foot.angleTo(new Quaternion()) < 1e-3, id);
    }
    assert.ok(Math.abs(p.offset.y) < 0.2);
  }
});

test('pemutar gerakan: masuk, selesai sendiri, berulang, dan bisa dihentikan', () => {
  const p = new MotionPlayer();
  const run = (s, loop) => { let last; for (let i = 0; i < s * 60; i++) last = p.update(1 / 60, loop, new Set(), null); return last; };
  p.play('wave', builtinSource('wave'));
  assert.ok(run(1, false).w === 1);
  assert.equal(run(3, false), null);
  p.play('wave', builtinSource('wave'));
  assert.ok(run(8, true).w === 1, 'berulang');
  p.stop();
  assert.equal(p.id, null);
  assert.equal(run(1, true), null);
});

/** Rangka pose A dalam sentimeter dengan arah tulang yang tidak lurus, seperti berkas dari program lain. */
function source() {
  const root = new Group();
  const make = (name, parent, x, y, z, rot) => { const b = new Bone(); b.name = `mixamorig${name}`; parent.add(b); b.position.set(x, y, z); if (rot) b.quaternion.copy(rot); return b; };
  const twist = new Quaternion().setFromAxisAngle(new Vector3(0.3, 1, 0.2).normalize(), 0.7);
  const local = (v, q) => new Vector3(...v).applyQuaternion(q.clone().invert()).toArray();
  const hips = make('Hips', root, 0, 95, 0);
  const spine = make('Spine', hips, 0, 15, 0);
  make('Head', make('Neck', spine, 0, 30, 0), 0, 8, 0);
  const out = { root, hips };
  for (const [s, d] of [['Left', 1], ['Right', -1]]) {
    const arm = make(`${s}Arm`, spine, d * 16, 28, 0, twist);
    const fore = make(`${s}ForeArm`, arm, ...local([d * 20, -18, 0], twist));
    make(`${s}Hand`, fore, ...local([d * 18, -18, 0], twist));
    make(`${s}Foot`, make(`${s}Leg`, make(`${s}UpLeg`, hips, d * 9, -3, 0), 0, -42, 0), 0, -42, 0);
    out[s] = arm;
  }
  return out;
}

test('gerakan dari berkas: arah lengan dan langkah pinggul terbawa ke avatar', () => {
  const s = source();
  const start = s.Left.quaternion.clone();
  s.root.updateMatrixWorld(true);
  // Lengan kiri diarahkan lurus ke atas di detik 1.
  const [a, b] = [s.Left, s.Left.children[0]].map((n) => n.getWorldPosition(new Vector3()));
  const lift = new Quaternion().setFromUnitVectors(b.sub(a).normalize(), new Vector3(0, 1, 0));
  const up = lift.multiply(start.clone());
  const clip = new AnimationClip('x', 1, [
    new QuaternionKeyframeTrack('mixamorigLeftArm.quaternion', [0, 1], [...start.toArray(), ...up.toArray()]),
    new VectorKeyframeTrack('mixamorigHips.position', [0, 0.5, 1], [0, 95, 0, 0, 115, 30, 0, 95, 200]),
  ]);
  const src = new ClipSource(new RigBones(s.root), clip);
  const end = src.pose(1, null, [0.4, 0.4]);
  const dir = new Vector3(1, 0, 0).applyQuaternion(end.bones.spine.clone().multiply(end.bones.leftUpperArm));
  assert.ok(dir.y > 0.999, dir.toArray().join());
  assert.ok(end.offset.length() < 1e-3, 'jalan jauh dibuang');
  const mid = src.pose(0.5, null, [0.4, 0.4]);
  assert.ok(Math.abs(mid.offset.y - 20 / 84 * 0.8) < 0.02, `lompatan ${mid.offset.y}`);
  const other = new Vector3(-1, 0, 0).applyQuaternion(mid.bones.rightUpperArm);
  assert.ok(other.x < 0 && other.y < -0.5, 'lengan yang diam tetap turun sesuai berkas');
});

test('tulang yang tidak dimiliki avatar dititipkan ke sebelahnya', () => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
  const out = fold({ upperChest: q, chest: q, leftShoulder: q, leftUpperArm: q, neck: q, head: q }, new Set(['spine', 'leftUpperArm', 'head']));
  assert.ok(Math.abs(out.spine.angleTo(new Quaternion()) - 0.6) < 1e-6 && Math.abs(out.leftUpperArm.angleTo(new Quaternion()) - 0.6) < 1e-6);
  assert.deepEqual(Object.keys(out).sort(), ['head', 'leftUpperArm', 'spine']);
});

test('ukuran properti dan tombol baru', () => {
  assert.equal(fitScale(0.4, 'rightHand'), 1);
  assert.equal(fitScale(30, 'rightHand'), 0.01);
  assert.ok(Math.abs(fitScale(0.001, 'head') * 0.001 - 0.3) < 1e-9);
  const keys = mergeKeys({ light: 'Ctrl+Alt+F7', rec: '' });
  assert.equal(keys.light, 'Ctrl+Alt+F7');
  assert.equal(keys.motion1, '', 'tidak merebut tombol pengguna');
  assert.equal(keys.motion2, KEY_DEFAULTS.motion2);
  assert.equal(keys.rec, '');
});

test('mode swap: ukuran orang terbaca, dan titik 3D jatuh di tempat yang diminta', async () => {
  const { bodyFit, placeCamera, toFrame } = await import('../src/swap.js');
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const set = (i, x, y) => { world[i] = { x, y, z: 0 }; };
  set(11, 0.2, -0.5); set(12, -0.2, -0.5); set(23, 0.1, 0); set(24, -0.1, 0); set(13, 0.45, -0.5); set(14, -0.45, -0.5);
  const image = world.map((p) => ({ x: 0.6 + (p.x * 400) / 1280, y: 0.8 + (p.y * 400) / 720, visibility: 1 }));
  const fit = bodyFit(image, world, 1280, 720);
  assert.ok(Math.abs(fit.ppm - 400) < 1e-6 && Math.abs(fit.u - 0.6) < 1e-9 && Math.abs(fit.width - 0.4) < 1e-9);
  image[11].visibility = 0;
  assert.equal(bodyFit(image, world, 1280, 720), null);
  const at = toFrame(0.6, 0.5, 1280, 720, 720, 1280, true);
  assert.ok(at.u < 0.5 && Math.abs(at.v - 0.5) < 1e-9 && Math.abs(at.zoom - 1280 / 720) < 1e-9);
  const P = { x: 0.1, y: 1.3, z: 0.05 }; // proyeksi balik lewat kamera perspektif lurus
  const eye = placeCamera(P, 0.3, 0.7, 500, 1280, 720, 24);
  const half = Math.tan((12 * Math.PI) / 180) * (eye.z - P.z);
  assert.ok(Math.abs(0.5 + (P.x - eye.x) / ((2 * half * 16) / 9) - 0.3) < 1e-9);
  assert.ok(Math.abs(0.5 - (P.y - eye.y) / (2 * half) - 0.7) < 1e-9);
  assert.ok(Math.abs(720 / (2 * half) - 500) < 1e-6);
});

test('mode swap: geseran kamera terbaca, dan diam tetap nol', async () => {
  const { shiftBetween } = await import('../src/swap.js');
  const [w, h] = [128, 72];
  const tex = (x, y) => 128 + 50 * Math.sin(x * 0.21) * Math.cos(y * 0.17) + 40 * Math.sin((x + 2 * y) * 0.09) + 25 * Math.sin(x * 0.53 + y * 0.31);
  const frame = (dx, dy, add = 0) => Uint8Array.from({ length: w * h }, (_, i) => tex((i % w) - dx, Math.floor(i / w) - dy) + add);
  const moved = shiftBetween(frame(0, 0), frame(7, -3, 9), w, h);
  assert.ok(Math.abs(moved.dx - 7) < 0.6 && Math.abs(moved.dy + 3) < 0.6, `${moved.dx} ${moved.dy}`);
  assert.deepEqual([shiftBetween(frame(0, 0), frame(0, 0), w, h).dx, shiftBetween(frame(0, 0), frame(0, 0), w, h).dy], [0, 0]);
});

test('arah cahaya dari wajah mengikuti sisi yang terang', async () => {
  const { faceNormals, lightFrom } = await import('../src/light-estimate.js');
  const points = [];
  for (let a = -1.2; a <= 1.2; a += 0.2) for (let b = -1.2; b <= 1.2; b += 0.2) points.push([100 + 60 * Math.sin(a) * Math.cos(b), 100 + 80 * Math.sin(b), 60 - 60 * Math.cos(a) * Math.cos(b)]);
  const n = faceNormals(points);
  const right = lightFrom(n, n.map(([x]) => 0.5 + 0.3 * x));
  const flat = lightFrom(n, n.map(() => 0.5));
  assert.ok(right.dir[0] > 0.6 && right.strength > 0.6 && Math.abs(right.dir[1]) < 0.2, JSON.stringify(right));
  assert.ok(flat.strength < 0.05);
});
