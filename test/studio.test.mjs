import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Group, Quaternion, Vector3 } from 'three';
import { cover, extOf } from '../src/backdrop.js';
import { CLOTH, HAIR, HairPhysics } from '../src/hair.js';
import { IDLE, IdleBlend, idlePose } from '../src/idle.js';
import { captureScene, freeName, lookOf } from '../src/scenes.js';
import { ACTIONS, KEY_DEFAULTS, assign, comboLabel, comboOf } from '../src/shortcuts.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('latar mengisi bingkai tanpa gepeng, juga saat dibalik', () => {
  for (const [frame, image] of [[16 / 9, 4 / 3], [9 / 16, 16 / 9], [1, 1]]) for (const mirror of [false, true]) {
    const { repeat: [rx, ry], offset: [ox, oy] } = cover(frame, image, mirror);
    near((Math.abs(rx) * image) / ry, frame); // bagian yang tampil sebanding dengan bingkai
    near(ox + rx / 2, 0.5); near(oy + ry / 2, 0.5); // tetap di tengah
    for (const u of [ox, ox + rx, oy, oy + ry]) assert.ok(u > -1e-9 && u < 1 + 1e-9);
    assert.equal(rx < 0, mirror);
  }
  assert.equal(extOf('D:\\a.b\\Foto Saya.JPG'), 'jpg');
  assert.equal(extOf('tanpa'), '');
});

test('pintasan: kombinasi dibaca, huruf tanpa Ctrl/Alt ditolak', () => {
  const e = (code, m = '') => ({ code, ctrlKey: m.includes('c'), altKey: m.includes('a'), shiftKey: m.includes('s') });
  assert.equal(comboOf(e('KeyL', 'ca')), 'Ctrl+Alt+L');
  assert.equal(comboOf(e('Numpad7', 'cs')), 'Ctrl+Shift+num7');
  assert.equal(comboOf(e('F9')), 'F9');
  for (const x of [e('KeyL'), e('KeyL', 's'), e('Digit1'), e('ControlLeft', 'c'), e('F4', 'a')]) assert.equal(comboOf(x), null);
  const keys = assign(KEY_DEFAULTS, 'rec', KEY_DEFAULTS.light);
  assert.equal(keys.light, ''); assert.equal(keys.rec, 'Ctrl+Alt+L'); assert.equal(KEY_DEFAULTS.light, 'Ctrl+Alt+L');
  { const used = Object.values(KEY_DEFAULTS).filter(Boolean); assert.equal(new Set(used).size, used.length); assert.equal(Object.keys(KEY_DEFAULTS).length, ACTIONS.length); }
  assert.equal(comboLabel(''), 'Tidak dipakai');
});

test('adegan hanya menyimpan dan memulihkan pengaturan yang dikenal', () => {
  const s = captureScene({ bg: 'image', bgImage: 'x.png', light: 1.2, camera: 'rahasia', mic: 'm' }, { eye: [0, 1, 2], target: [0, 1, 0], model: null, emotion: null, thumb: '' });
  assert.equal(s.look.bg, 'image'); assert.ok(!('camera' in s.look) && !('mic' in s.look));
  assert.deepEqual(lookOf({ look: { bg: 'green', theme: 'x' } }), { bg: 'green' });
  assert.equal(freeName([{ name: 'Adegan 1' }, { name: 'Adegan 3' }]), 'Adegan 2');
});

test('sikap santai: rotasi sah, bergerak halus, tangan di sisi yang benar', () => {
  const bones = new Set(['spine', 'chest', 'neck']);
  for (const kind of Object.keys(IDLE)) {
    let old = null;
    for (let i = 0; i < 1200; i++) {
      const { bones: b } = idlePose(kind, i / 60, bones);
      for (const [n, q] of Object.entries(b)) {
        near(q.length(), 1, 1e-6);
        if (old) assert.ok(q.angleTo(old[n]) < 0.01, `${kind} ${n} melompat`);
      }
      for (const [side, d] of [['left', 1], ['right', -1]]) {
        const elbow = new Vector3(d, 0, 0).applyQuaternion(b[`${side}UpperArm`]);
        assert.ok(elbow.x * d > 0 && elbow.y < -0.5);
      }
      old = b;
    }
  }
});

test('peralihan sikap santai menunggu sebentar, dan tidak melompat', () => {
  const x = new IdleBlend();
  assert.equal(x.update(false, 1 / 60), 1);
  for (let i = 0; i < 60; i++) x.update(true, 1 / 60);
  assert.equal(x.update(true, 1 / 60), 0);
  for (let i = 0; i < 50; i++) assert.equal(x.update(false, 1 / 60), 0, 'hilang sekejap diabaikan');
  let last = 0;
  for (let i = 0; i < 180; i++) { const v = x.update(false, 1 / 60); assert.ok(v >= last && v - last < 0.03); last = v; }
  assert.equal(last, 1);
  for (let i = 0; i < 60; i++) x.update(false, 1 / 60, false);
  assert.equal(x.update(false, 1 / 60, false), 0);
});

/** Badan dengan rok dua ruas di depan paha kiri; tiap tulang rok ditumpuk ganda seperti pada sebagian FBX. */
function rig() {
  const root = new Group();
  const map = {};
  const add = (name, parent, x, y, z, key) => { const b = new Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); if (key) map[key] = b; return b; };
  const hips = add('Hips', root, 0, 0.9, 0, 'hips');
  add('Head', add('Spine', hips, 0, 0.2, 0, 'spine'), 0, 0.35, 0, 'head');
  const thigh = add('Thigh', hips, 0.09, -0.02, 0, 'leftUpperLeg');
  add('Foot', add('Calf', thigh, 0, -0.42, 0, 'leftLowerLeg'), 0, -0.4, 0, 'leftFoot');
  const s1 = add('SkirtF_01', hips, 0.09, 0, 0.12);
  const s2 = add('SkirtF_02', add('SkirtF_01', s1, 0, 0, 0), 0, -0.16, 0.02);
  const tip = add('SkirtF_03', add('SkirtF_02', s2, 0, 0, 0), 0, -0.16, 0.02);
  return { root, hips, thigh, s1, tip, bones: new Set(Object.keys(map)), skinNode: (b) => map[b] ?? null };
}
const at = (o) => o.getWorldPosition(new Vector3());
const spin = (x) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), x);

test('rok: diam di tempat, tertahan paha, menggantung saat condong, lalu kembali', () => {
  const a = rig();
  const p = new HairPhysics(a, null, { cloth: true });
  assert.ok(p.nodes.has(a.s1), 'tulang terluar yang digerakkan');
  assert.equal(p.count, 2, 'tulang ganda tidak dihitung dua kali');
  const rest = at(a.tip);
  const run = (n) => { for (let i = 0; i < n; i++) p.manager.update(1 / 60); a.root.updateMatrixWorld(true); };
  run(120);
  assert.ok(at(a.tip).distanceTo(rest) < 1e-4, 'bentuk asli tetap');

  a.thigh.quaternion.copy(spin(-1.2)); // angkat paha ke depan
  run(120);
  assert.ok(at(a.tip).z - rest.z > 0.08, `terdorong paha ${at(a.tip).z - rest.z}`);

  a.thigh.quaternion.identity();
  a.hips.quaternion.copy(spin(0.7)); // condong ke depan: tanpa beban turun, rok ikut kaku ke belakang
  a.root.updateMatrixWorld(true);
  const stiff = rest.clone().sub(at(a.hips)).applyQuaternion(spin(0.7)).add(at(a.hips));
  run(240);
  const angle = (v) => Math.atan2(v.z - at(a.s1).z, at(a.s1).y - v.y);
  assert.ok(angle(at(a.tip)) > angle(stiff) + 0.1, 'lebih menggantung');

  a.hips.quaternion.identity();
  run(300);
  assert.ok(at(a.tip).distanceTo(rest) < 0.003, 'kembali');
});

test('nama tulang baju', () => {
  for (const n of ['+SkirtF_L_A01', 'Bone_SkirtA01_M_0156', '+RibbonS_L_B11', '+StreamerB_L_A01', 'Bone_SleeveSA01_L_058', 'Bone_AccessoriesB01_L', 'Cape_01', 'Tail_02', 'スカート前']) assert.ok(CLOTH.test(n) && !HAIR.test(n), n);
  for (const n of ['+Breast_L_A01', 'Bip001_Spine1', 'ThighTwist_L', 'WeaponL', 'Escape', 'Detail_01', '+EyeBone_L', 'Broken']) assert.ok(!CLOTH.test(n), n);
});

test('pose saat diam: kaki berdiri lurus walau sebelumnya tertekuk', () => {
  const { bones } = idlePose('relax', 3, new Set(['hips', 'spine', 'neck']));
  for (const s of ['left', 'right']) assert.ok(bones[`${s}LowerLeg`].angleTo(new Quaternion()) < 1e-6 && bones[`${s}Foot`]);
});
