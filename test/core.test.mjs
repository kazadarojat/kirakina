import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Quaternion, Vector3 } from 'three';
import { ALL_BONES, guessBones } from '../src/bone-map.js';
import { matchMorphs, mirrorShapes, solveFace } from '../src/face-map.js';
import { PoseSolver, mirrorPose, solveHand, swapPose } from '../src/pose-solver.js';

const { layout, buildHeader } = createRequire(import.meta.url)('../electron/virtual-camera.cjs');
const V = (x, y, z) => new Vector3(x, y, z);
const near = (a, b, eps = 0.02) => assert.ok(a.distanceTo(b) < eps, `${a.toArray().map((n) => n.toFixed(3))} != ${b.toArray()}`);
const guess = (names) => {
  const m = guessBones(names.map((name, depth) => ({ name, depth })));
  return Object.fromEntries(Object.entries(m).map(([k, i]) => [k, names[i]]));
};

test('nama tulang dari berbagai aplikasi dikenali', () => {
  const mix = guess(['mixamorigHips', 'mixamorigSpine', 'mixamorigSpine1', 'mixamorigSpine2', 'mixamorigNeck', 'mixamorigHead',
    'mixamorigLeftShoulder', 'mixamorigLeftArm', 'mixamorigLeftForeArm', 'mixamorigLeftHand', 'mixamorigLeftHandIndex1', 'mixamorigLeftHandThumb2', 'mixamorigRightUpLeg', 'mixamorigRightLeg', 'mixamorigRightFoot']);
  assert.equal(mix.hips, 'mixamorigHips');
  assert.equal(mix.upperChest, 'mixamorigSpine2');
  assert.equal(mix.leftUpperArm, 'mixamorigLeftArm');
  assert.equal(mix.leftLowerArm, 'mixamorigLeftForeArm');
  assert.equal(mix.leftIndexProximal, 'mixamorigLeftHandIndex1');
  assert.equal(mix.leftThumbProximal, 'mixamorigLeftHandThumb2');
  assert.equal(mix.rightUpperLeg, 'mixamorigRightUpLeg');
  assert.equal(mix.rightLowerLeg, 'mixamorigRightLeg');

  const ue = guess(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'upperarm_l', 'upperarm_twist_01_l', 'lowerarm_l', 'hand_l', 'index_01_l', 'thigh_r', 'calf_r', 'foot_r']);
  assert.equal(ue.leftUpperArm, 'upperarm_l');
  assert.equal(ue.leftHand, 'hand_l');
  assert.equal(ue.rightLowerLeg, 'calf_r');

  const vroid = guess(['J_Bip_C_Hips', 'J_Bip_C_Spine', 'J_Bip_C_Chest', 'J_Bip_C_UpperChest', 'J_Bip_C_Neck', 'J_Bip_C_Head', 'J_Bip_R_UpperArm', 'J_Bip_R_Little3', 'J_Sec_Hair1_01']);
  assert.equal(vroid.upperChest, 'J_Bip_C_UpperChest');
  assert.equal(vroid.rightUpperArm, 'J_Bip_R_UpperArm');
  assert.equal(vroid.rightLittleDistal, 'J_Bip_R_Little3');

  const blender = guess(['DEF-spine', 'DEF-upper_armL', 'DEF-forearmL', 'DEF-handL', 'DEF-f_index01L', 'DEF-shinR']);
  assert.equal(blender.leftUpperArm, 'DEF-upper_armL');
  assert.equal(blender.leftIndexProximal, 'DEF-f_index01L');
  assert.equal(blender.rightLowerLeg, 'DEF-shinR');

  const biped = guess(['Bip001_Pelvis', 'Bip001_L_UpperArm', 'Bip001_L_Forearm', 'Bip001_R_Thigh', 'Bip001_R_Calf']);
  assert.equal(biped.hips, 'Bip001_Pelvis');
  assert.equal(biped.leftUpperArm, 'Bip001_L_UpperArm');
  assert.equal(biped.rightUpperLeg, 'Bip001_R_Thigh');
});

test('blendshape dicocokkan dan dicerminkan', () => {
  const m = matchMorphs(['Fcl_MTH_A', 'Fcl_EYE_Close', 'Fcl_EYE_Close_L', 'blendShape1.jawOpen', 'eyeBlink_R']);
  assert.equal(m.presets.aa, 'Fcl_MTH_A');
  assert.equal(m.presets.blinkLeft, 'Fcl_EYE_Close_L');
  assert.equal(m.arkit.jawOpen, 'blendShape1.jawOpen');
  assert.equal(m.arkit.eyeBlinkRight, 'eyeBlink_R');
  assert.deepEqual(mirrorShapes({ eyeBlinkLeft: 1, jawOpen: 0.5 }), { eyeBlinkRight: 1, jawOpen: 0.5 });
  const f = solveFace({ eyeBlinkLeft: 0.8, jawOpen: 0.6 });
  assert.equal(f.presets.blinkLeft, 1);
  assert.equal(f.presets.blinkRight, 0);
  assert.ok(f.presets.aa > 0.9);
});

/** Pose dunia MediaPipe (y ke bawah, z menjauh dari kamera). */
function person({ le, lw, re, rw }) {
  const p = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
  const set = (i, x, y, z) => { p[i] = { x, y: -y, z: -z, visibility: 1 }; };
  set(11, 0.2, 0.5, 0); set(12, -0.2, 0.5, 0);
  set(13, ...le); set(15, ...lw); set(14, ...re); set(16, ...rw);
  return p;
}
const image = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
const bones = new Set(ALL_BONES);
const worldArm = (b, side) => {
  const q = new Quaternion();
  for (const n of ['hips', 'spine', 'chest', 'upperChest']) q.multiply(b[n]);
  const dir = V(side === 'left' ? 1 : -1, 0, 0);
  q.multiply(b[`${side}Shoulder`]);
  const upper = q.multiply(b[`${side}UpperArm`]).clone();
  const lower = q.multiply(b[`${side}LowerArm`]).clone();
  return { upper: dir.clone().applyQuaternion(upper), lower: dir.clone().applyQuaternion(lower), q: upper };
};

test('lengan avatar mengikuti arah lengan pengguna', () => {
  const pose = person({ le: [0.2, 0.2, 0], lw: [0.2, 0.2, 0.3], re: [-0.5, 0.5, 0], rw: [-0.5, 0.8, 0] });
  const { bones: b } = new PoseSolver().solve({ head: new Quaternion(), pose, poseImage: image, hands: {} }, bones);
  const l = worldArm(b, 'left');
  near(l.upper, V(0, -1, 0));
  near(l.lower, V(0, 0, 1));
  const r = worldArm(b, 'right');
  near(r.upper, V(-1, 0, 0));
  near(r.lower, V(0, 1, 0));
  // Siku menekuk pada sumbu engselnya: +X lokal menuju +Z lokal, bukan ke arah lain.
  near(V(1, 0, 0).applyQuaternion(b.leftLowerArm), V(0, 0, 1));
});

test('badan miring tidak mengubah arah lengan', () => {
  const pose = person({ le: [0.4, 0.2, 0.1], lw: [0.5, 0.4, 0.3], re: [-0.3, 0.2, 0], rw: [-0.3, 0, 0.1] });
  pose[11].y += 0.1;
  pose[11].z -= 0.1;
  const { bones: b } = new PoseSolver().solve({ head: new Quaternion(), pose, poseImage: image, hands: {} }, bones);
  near(worldArm(b, 'left').upper, V(0.2, -0.2, 0).normalize(), 0.05);
});

test('mode cermin menukar sisi', () => {
  const pose = person({ le: [0.2, 0.8, 0], lw: [0.2, 1.1, 0], re: [-0.2, 0.2, 0], rw: [-0.2, -0.1, 0] });
  const { bones: b } = new PoseSolver().solve({ pose: mirrorPose(pose), poseImage: swapPose(image), hands: {} }, bones);
  near(worldArm(b, 'right').upper, V(0, 1, 0));
  near(worldArm(b, 'left').upper, V(0, -1, 0));
});

test('kepala akhir sama dengan rotasi wajah', () => {
  const head = new Quaternion().setFromAxisAngle(V(0, 1, 0), 0.6);
  const { bones: b } = new PoseSolver().solve({ head }, bones);
  const q = new Quaternion();
  for (const n of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head']) q.multiply(b[n]);
  assert.ok(q.angleTo(head) < 1e-3);
});

test('tangan: pose T datar netral, kepalan menekuk ke telapak', () => {
  const y = (x, yy, z) => ({ x, y: -yy, z: -z });
  const flat = [y(0, 0, 0), y(0.02, 0, 0.03), y(0.04, 0, 0.05), y(0.06, 0, 0.06), y(0.08, 0, 0.07)];
  for (const z of [0.03, 0, -0.015, -0.03]) for (let i = 0; i < 4; i++) flat.push(y(0.09 + i * 0.025, 0, z));
  const a = solveHand('left', flat);
  assert.ok(a.world.angleTo(new Quaternion()) < 0.02);
  const fist = flat.map((p) => ({ ...p }));
  fist[6] = y(0.09, -0.025, 0.03); fist[7] = y(0.065, -0.025, 0.03); fist[8] = y(0.065, 0, 0.03);
  const b = solveHand('left', fist);
  assert.ok(V(1, 0, 0).applyQuaternion(b.fingers.leftIndexProximal).y < -0.9);
});

test('tata letak antrean cocok dengan OBS', () => {
  const l = layout(1280, 720);
  assert.equal(l.frameSize, 1382400);
  assert.deepEqual(l.offsets, [96, 1382528, 2764960]);
  const h = buildHeader(1280, 720, 30, l.offsets);
  assert.equal(h.readUInt32LE(28), 1280);
  assert.equal(h.readBigUInt64LE(40), 333333n);
});
