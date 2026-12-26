import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Bone, Group, Vector3 } from 'three';
import { HAIR, HairPhysics, closest, pushStrand } from '../src/hair.js';
import { FACE, IRISES } from '../src/overlay.js';

const v = (x, y, z) => new Vector3(x, y, z);

test('titik terdekat dua ruas', () => {
  assert.deepEqual(closest(v(-1, 0, 0), v(1, 0, 0), v(0, 1, -1), v(0, 1, 1)), [0.5, 0.5]);
  assert.deepEqual(closest(v(0, 0, 0), v(1, 0, 0), v(2, 0, 0), v(3, 0, 0)), [1, 0]);
  assert.deepEqual(closest(v(0, 0, 0), v(0, 0, 0), v(-1, 1, 0), v(1, 1, 0)), [0, 0.5]);
});

test('jari di tengah ruas tetap menyibak rambut, dan panjang rambut tidak berubah', () => {
  const [base, tail] = [v(0, 1, 0), v(0, 0.9, 0)];
  const cap = { a: v(-0.1, 0.94, 0.005), b: v(0.1, 0.94, 0.005), oldA: v(-0.1, 0.94, 0.005), oldB: v(0.1, 0.94, 0.005) };
  for (let i = 0; i < 8; i++) pushStrand(base, tail, cap, 0.02);
  assert.ok(tail.z < -0.01, 'terdorong menjauhi jari');
  assert.ok(Math.abs(tail.distanceTo(base) - 0.1) < 1e-9);
  assert.equal(pushStrand(base, v(0, 1.1, 0), cap, 0.02), false, 'yang jauh tidak tersentuh');
});

/** Rig kecil: kepala dengan satu helai tiga ruas, dan satu tangan. */
function rig(scale = 1) {
  const root = new Group();
  root.scale.setScalar(scale);
  const map = {};
  const add = (name, parent, x, y, z, key) => { const b = new Bone(); b.name = name; b.position.set(x / scale, y / scale, z / scale); parent.add(b); if (key) map[key] = b; return b; };
  const hips = add('Hips', root, 0, 0.9, 0, 'hips');
  const head = add('Head', hips, 0, 0.55, 0, 'head');
  let h = head;
  const hair = ['HairA1', 'HairA2', 'HairA3', 'HairA4'].map((n, i) => (h = add(n, h, i ? 0 : 0.13, i ? -0.08 : 0.05, 0)));
  const upper = add('ArmU', hips, 0.6, 0.4, 0, 'leftUpperArm');
  const lower = add('ArmL', upper, 0.1, 0, 0, 'leftLowerArm');
  add('HandL', lower, 0.2, 0, 0, 'leftHand');
  return { root, hair, arm: upper, bones: new Set(Object.keys(map)), skinNode: (b) => map[b] ?? null };
}
const at = (o) => o.getWorldPosition(new Vector3());

for (const scale of [1, 0.01]) test(`rambut rig diam di tempatnya, tersibak tangan, lalu kembali (skala ${scale})`, () => {
  const a = rig(scale);
  const p = new HairPhysics(a);
  assert.equal(p.count, 3);
  const rest = at(a.hair[3]);
  for (let i = 0; i < 120; i++) p.manager.update(1 / 60);
  assert.ok(at(a.hair[3]).distanceTo(rest) < 1e-4, 'tanpa sentuhan bentuknya tetap');
  const len = [0, 1, 2].map((i) => at(a.hair[i]).distanceTo(at(a.hair[i + 1])));

  // Lengan bawah menyapu dari depan ke belakang lewat helai.
  const home = a.arm.position.clone();
  let moved = 0;
  let touched = 0;
  const run = (n, z) => { for (let i = 0; i < n; i++) {
    a.arm.position.set(-0.05 / scale, 0.42 / scale, z(i / n) / scale);
    p.manager.update(1 / 60);
    touched += p.contacts;
    moved = Math.max(moved, at(a.hair[3]).distanceTo(rest));
    [0, 1, 2].forEach((k) => assert.ok(Math.abs(at(a.hair[k]).distanceTo(at(a.hair[k + 1])) - len[k]) < 1e-4));
  } };
  run(60, (t) => 0.2 - 0.25 * t);
  assert.ok(touched > 0 && moved > 0.04, `bergerak ${moved}`);
  a.arm.position.copy(home);
  for (let i = 0; i < 240; i++) p.manager.update(1 / 60);
  assert.ok(at(a.hair[3]).distanceTo(rest) < 0.003, 'kembali ke bentuk asal');

  p.touch = false; moved = 0;
  run(60, (t) => 0.2 - 0.25 * t);
  assert.ok(moved < 1e-3, 'bila dimatikan, tidak tersentuh');
});

test('tangan yang diam menekan rambut tidak membuatnya bergetar', () => {
  const a = rig();
  const p = new HairPhysics(a);
  a.arm.position.set(-0.05, 0.42, 0.015);
  for (let i = 0; i < 180; i++) p.manager.update(1 / 60);
  const old = at(a.hair[3]);
  let jitter = 0;
  for (let i = 0; i < 60; i++) { p.manager.update(1 / 60); jitter = Math.max(jitter, at(a.hair[3]).distanceTo(old)); }
  assert.ok(jitter < 0.002, `getar ${jitter}`);
});

test('nama tulang rambut dari berbagai alat', () => {
  for (const n of ['J_Sec_Hair1_03', '+HairB_L_B01', 'Bone_HairSideA01_L_085', 'ponytail_02', 'bang_L', 'Twin_Tail.001', '前髪1']) assert.ok(HAIR.test(n), n);
  for (const n of ['Bip001_Head', 'J_Sec_L_SkirtBack2_01', '+EyeBone_L_A01', 'Bone_BowknotB01_L', 'bangle_L']) assert.ok(!HAIR.test(n), n);
});

test('garis wajah memakai sambungan resmi MediaPipe', () => {
  // Pustakanya memerlukan browser, jadi tabel sambungannya dibaca dari berkasnya.
  const src = fs.readFileSync(new URL('../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url), 'utf8');
  const edges = new Set([...src.matchAll(/\[(\d{1,3}),(\d{1,3})\]/g)].flatMap(([, a, b]) => [`${a},${b}`, `${b},${a}`]));
  assert.ok(edges.size > 1000, `tabel terbaca ${edges.size}`);
  for (const part of ['oval', 'eyes', 'lips']) for (const l of FACE[part].lines) for (let i = 1; i < l.length; i++) assert.ok(edges.has(`${l[i - 1]},${l[i]}`), `${part} ${l[i - 1]}-${l[i]}`);
  for (const { lines } of Object.values(FACE)) assert.ok(lines.flat().every((i) => i >= 0 && i < 468));
  assert.ok(IRISES.flat().every((i) => i >= 468 && i < 478));
});
