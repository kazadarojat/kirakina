import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Ruang kanonik: karakter menghadap +Z, atas +Y, sisi kiri karakter di +X, pose istirahat T.
 * Semua rotasi keluaran adalah rotasi lokal relatif terhadap pose T di ruang ini.
 */
const V = (x, y, z) => new Vector3(x, y, z);
const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (v, lo, hi) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
const euler = (x, y, z, order = 'YXZ') => new Quaternion().setFromEuler(new Euler(x, y, z, order));
const power = (q, t) => new Quaternion().slerp(q, t);
/** Rotasi q dinyatakan relatif terhadap induknya. */
const relative = (parent, q) => parent.clone().invert().multiply(q);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mid = (a, b) => a.clone().add(b).multiplyScalar(0.5);

export const LIMB = {
  leftArm: { rest: V(1, 0, 0), hinge: V(0, -1, 0) },
  rightArm: { rest: V(-1, 0, 0), hinge: V(0, 1, 0) },
  leg: { rest: V(0, -1, 0), hinge: V(1, 0, 0) },
};
const SIDES = ['left', 'right'];
const HAND_HOLD = 600; // ms tangan yang hilang masih menahan pose terakhirnya

/** Landmark dunia MediaPipe (x kanan gambar, y bawah, z menjauh) -> ruang kanonik. */
export const toCanonical = (p) => V(p.x, -p.y, -p.z);

const POSE_SWAP = (() => {
  const m = Array.from({ length: 33 }, (_, i) => i);
  const pair = (a, b) => { m[a] = b; m[b] = a; };
  for (let i = 1; i <= 3; i++) pair(i, i + 3);
  for (let i = 7; i < 33; i += 2) pair(i, i + 1);
  return m;
})();
export const mirrorPose = (pts) => pts && POSE_SWAP.map((j) => ({ ...pts[j], x: -pts[j].x }));
/** Koordinat gambar 0..1, jadi yang dibalik cukup sisi kiri-kanannya. */
export const swapPose = (pts) => pts && POSE_SWAP.map((j) => pts[j]);
export const mirrorPoints = (pts) => pts && pts.map((p) => ({ ...p, x: -p.x }));
export const mirrorQuat = (q) => new Quaternion(q.x, -q.y, -q.z, q.w);

function basis(a, b) {
  const x = a.clone().normalize();
  const z = new Vector3().crossVectors(x, b).normalize();
  const y = new Vector3().crossVectors(z, x);
  return new Matrix4().makeBasis(x, y, z);
}
/** Rotasi yang membawa pasangan arah (a0,b0) ke (a1,b1); a tepat, b sedekat mungkin. */
function alignPair(a0, b0, a1, b1) {
  return new Quaternion().setFromRotationMatrix(basis(a1, b1).multiply(basis(a0, b0).transpose()));
}

/** Rotasi dunia untuk dua ruas (lengan atas+bawah atau paha+betis). */
export function solveLimb(limb, upperDir, lowerDir, bodyQ = new Quaternion()) {
  const u = upperDir.clone().normalize();
  const l = lowerDir.clone().normalize();
  const restDir = limb.rest.clone().applyQuaternion(bodyQ);
  const swing = new Quaternion().setFromUnitVectors(restDir, u).multiply(bodyQ);
  const axis = new Vector3().crossVectors(u, l);
  const bend = axis.length();
  const upper = swing.clone();
  // Saat hampir lurus, sumbu siku tidak terdefinisi; campur bertahap agar tidak melompat.
  let w = smooth(bend, 0.15, 0.5);
  if (w > 0) {
    const hinged = alignPair(limb.rest, limb.hinge, u, axis);
    // Lutut tidak menekuk ke depan: bila sumbunya terbalik, itu derau kedalaman, bukan gerakan.
    if (limb === LIMB.leg) w *= smooth(limb.hinge.clone().applyQuaternion(swing).dot(axis) / bend, -0.5, 0.2);
    upper.slerp(hinged, w);
  }
  const lower = new Quaternion().setFromUnitVectors(u, l).multiply(upper);
  return { upper, lower };
}

/* ---------- Tangan ---------- */

const FINGERS = { Index: 5, Middle: 9, Ring: 13, Little: 17 };
/** Kipas alami tulang telapak (radian ke arah telunjuk) yang bukan regangan jari. */
const FAN = { Index: 0.09, Middle: 0, Ring: -0.09, Little: -0.2 };
const SPREAD = { Index: 0.4, Middle: 0.25, Ring: 0.3, Little: 0.55 };
const SEGMENTS = { Thumb: ['Metacarpal', 'Proximal', 'Distal'], default: ['Proximal', 'Intermediate', 'Distal'] };
const defaultThumb = (d) => [V(d * 0.62, -0.15, 0.77), V(d * 0.75, -0.1, 0.65), V(d * 0.75, -0.1, 0.65)];

/**
 * @param {'left'|'right'} side
 * @param {Array} points 21 landmark dunia tangan
 * @param {{gain?:number, thumbRest?:Vector3[]}} opt thumbRest = arah ibu jari avatar pada pose T
 */
export function solveHand(side, points, { gain = 1, thumbRest } = {}) {
  const p = points.map(toCanonical);
  const d = side === 'left' ? 1 : -1;
  const sub = (a, b) => p[a].clone().sub(p[b]);
  const world = alignPair(V(d, 0, 0), V(0, 0, 1), sub(9, 0), sub(5, 17));
  const toPalm = world.clone().invert();
  const dirOf = (a, b) => sub(a, b).normalize().applyQuaternion(toPalm);
  /** Tekukan positif ke arah telapak. */
  const curlOf = (v) => Math.atan2(-v.y, d * v.x);
  const curlQ = (a) => euler(0, 0, -d * a);

  const fingers = {};
  for (const [name, base] of Object.entries(FINGERS)) {
    const a = dirOf(base + 1, base);
    let curl = curlOf(a);
    if (curl < -Math.PI / 2) curl += 2 * Math.PI; // kepalan rapat melewati 180 derajat
    // Regangan tidak terukur saat jari menekuk tegak lurus telapak.
    const spread = clamp(Math.asin(clamp(a.z, -1, 1)) - FAN[name], -SPREAD[name], SPREAD[name]) * smooth(Math.cos(curl), 0.1, 0.7);
    const q1 = euler(0, -d * spread, 0).multiply(curlQ(clamp(curl * gain, -0.45, 1.65)));

    // Sendi berikutnya adalah engsel, diukur di kerangka ruas sebelumnya.
    const measured = euler(0, -d * Math.asin(clamp(a.z, -1, 1)), 0).multiply(curlQ(curl));
    const b = dirOf(base + 2, base + 1).applyQuaternion(measured.clone().invert());
    const mcurl = clamp(curlOf(b), -0.15, 2.1);
    const c = dirOf(base + 3, base + 2).applyQuaternion(measured.multiply(curlQ(mcurl)).invert());
    // Ujung jari paling berisik; secara anatomi ia ikut sekitar 2/3 tekukan sendi tengah.
    const tip = 0.6 * clamp(curlOf(c), -0.15, 1.5) + 0.4 * mcurl * 0.67;
    fingers[`${side}${name}Proximal`] = q1;
    fingers[`${side}${name}Intermediate`] = curlQ(clamp(mcurl * gain, -0.1, 1.9));
    fingers[`${side}${name}Distal`] = curlQ(clamp(tip * gain, -0.1, 1.35));
  }

  // Ibu jari punya sendi pelana, jadi tiap ruas mengikuti arah aslinya, bukan hanya satu sumbu.
  const rest = thumbRest ?? defaultThumb(d);
  const acc = new Quaternion();
  SEGMENTS.Thumb.forEach((seg, i) => {
    const target = dirOf(i + 2, i + 1).applyQuaternion(acc.clone().invert());
    const q = new Quaternion().setFromUnitVectors(rest[i].clone().normalize(), target);
    const angle = 2 * Math.acos(clamp(Math.abs(q.w), 0, 1));
    const limit = [0.9, 1.0, 1.4][i];
    const local = power(q, (angle > limit ? limit / angle : 1) * (i === 0 ? 0.85 : 1));
    fingers[`${side}Thumb${seg}`] = local;
    acc.multiply(local);
  });
  return { world, fingers };
}

/** Komponen puntir q di sekitar sumbu. */
function twistAbout(q, axis) {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const t = new Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w);
  return t.lengthSq() < 1e-8 ? new Quaternion() : t.normalize();
}
function limitAngle(q, max) {
  const a = 2 * Math.acos(clamp(Math.abs(q.w), 0, 1));
  return a > max ? power(q, max / a) : q;
}

/** Posisi santai: lengan turun, jari sedikit menekuk. */
export function relaxedArm(side) {
  const d = side === 'left' ? 1 : -1;
  return {
    [`${side}Shoulder`]: new Quaternion(),
    [`${side}UpperArm`]: euler(0, 0, -d * 73 * RAD),
    [`${side}LowerArm`]: euler(0, -d * 14 * RAD, 0),
    [`${side}Hand`]: new Quaternion(),
    ...relaxedFingers(side),
  };
}
export function relaxedFingers(side) {
  const d = side === 'left' ? 1 : -1;
  const out = {};
  ['Index', 'Middle', 'Ring', 'Little'].forEach((f, i) => {
    SEGMENTS.default.forEach((s, j) => { out[side + f + s] = euler(0, 0, -d * (10 + i * 3 + j * 3) * RAD); });
  });
  for (const s of SEGMENTS.Thumb) out[`${side}Thumb${s}`] = euler(0, d * 6 * RAD, 0);
  return out;
}

/* ---------- Badan ---------- */

const inFrame = (p) => p.x > -0.05 && p.x < 1.05 && p.y > -0.05 && p.y < 1.04;
const visible = (p) => (inFrame(p) ? p.visibility ?? 1 : 0);

/** Condong badan ke depan (radian) dari garis pinggul ke bahu. */
export function torsoPitch(world) {
  const p = world.map(toCanonical);
  const up = mid(p[11], p[12]).sub(mid(p[23], p[24]));
  return Math.atan2(up.z, Math.hypot(up.x, up.y));
}

/**
 * Letak badan di depan kamera dalam meter, dari perbandingan ukuran dunia dan ukuran gambar.
 * @returns {{x:number, distance:number, foot:number}|null}
 */
export function locateBody(world, image, aspect) {
  if (Math.min(...[11, 12, 23, 24, 25, 26].map((i) => visible(image[i]))) < 0.5) return null;
  let w = 0;
  let g = 0;
  for (const [a, b] of [[11, 23], [12, 24], [23, 25], [24, 26]]) {
    w += Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y);
    g += Math.hypot((image[a].x - image[b].x) * aspect, image[a].y - image[b].y);
  }
  if (g < 0.05) return null;
  const scale = w / g; // meter per tinggi gambar pada jarak badan
  const feet = [27, 28].filter((i) => visible(image[i]) > 0.5);
  return {
    x: ((image[23].x + image[24].x) / 2 - 0.5) * aspect * scale,
    distance: scale / 0.77, // sudut pandang vertikal webcam umum, sekitar 42 derajat
    foot: feet.length === 2 ? Math.max(image[27].y, image[28].y) * scale : null,
  };
}

/** Rotasi kepala kasar dari telinga dan hidung, dipakai saat detail wajah tidak terbaca. */
function headFromPose(pts) {
  const ears = pts[7].clone().sub(pts[8]);
  const nose = pts[0].clone().sub(mid(pts[7], pts[8]));
  const raw = alignPair(V(1, 0, 0), V(0, 0, 1), ears, nose);
  return raw.multiply(euler(-0.28, 0, 0)); // hidung memang sedikit di bawah garis telinga
}

export class PoseSolver {
  constructor() {
    this.limbState = {};
    this.handState = {};
    this.armState = { left: {}, right: {} };
    this.headBias = new Quaternion();
    this.handSide = { left: 1, right: 1 };
  }

  /** Histeresis agar anggota tubuh tidak berkedip antara terlacak dan santai. */
  track(key, image, joints, now) {
    const st = (this.limbState[key] ??= { on: false, last: -1e9 });
    const vis = image ? Math.min(...joints.map((j) => visible(image[j]))) : 0;
    if (vis > (st.on ? 0.4 : 0.6)) { st.on = true; st.last = now; }
    else if (now - st.last > 350) st.on = false;
    return st.on && vis > 0;
  }

  /** Tangan yang hilang sekejap (misalnya kabur karena gerak) menahan pose terakhirnya. */
  hand(side, points, now) {
    let st = this.handState[side];
    if (points) {
      // Deteksi yang baru muncul lagi harus bertahan sebentar, supaya jari tidak menyala sekejap.
      if (st && now - st.at >= HAND_HOLD) st.since = now;
      st = this.handState[side] = { points, at: now, since: st?.since ?? -1e9 };
    }
    return st && now - st.at < HAND_HOLD && now - st.since >= 150 ? st.points : null;
  }

  /**
   * Apakah pergelangan berada di belakang badan? Kamera tidak melihatnya, tetapi model tetap menebak
   * letaknya, sering kali di depan perut dan dengan yakin. Tandanya: pergelangan jatuh di area badan,
   * siku terlihat, dan di titik itu tidak ada telapak maupun warna kulit.
   */
  behind(side, pts, raw, trunk, { handsOn, hand, skin, faceSeen, now }) {
    const st = (this.armState[side].behind ??= { on: false, since: null });
    const o = side === 'left' ? 0 : 1;
    const [elbow, wrist] = [raw[13 + o], raw[15 + o]];
    if (hand) st.handAt = now;
    const box = [11, 12, 23, 24].map((i) => raw[i]);
    const xs = box.map((p) => p.x);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const top = Math.min(raw[11].y, raw[12].y);
    const low = Math.max(raw[23].y, raw[24].y);
    // Tanpa lengan bawah, pelacak sering mengira badan menyempit atau menyamping; tinggi badan lebih andal.
    const pad = Math.max((x1 - x0) * 0.12, (low - top) * 0.15);
    const inside = inFrame(wrist) && wrist.x > x0 - pad && wrist.x < x1 + pad && wrist.y > top && wrist.y < low + (low - top) * 0.2;
    const facing = faceSeen || V(0, 0, 1).applyQuaternion(trunk).z > 0.35; // dari belakang, tangan tertutup justru ada di depan
    const inv = trunk.clone().invert();
    const local = (i) => pts[i].clone().sub(mid(pts[23], pts[24])).applyQuaternion(inv);
    const [e, w] = [local(13 + o), local(15 + o)];
    const since = now - (st.handAt ?? -1e9);
    const noHand = !handsOn || since > 250;
    const vis = wrist.visibility ?? 1;
    // Lengan bersedekap (tangan terselip setinggi siku) dan tangan di saku (di samping pinggul) bukan di belakang.
    const d = side === 'left' ? 1 : -1;
    const waist = w.y < e.y - 0.02 && d * w.x > -0.1 && d * w.x < 0.13;
    const bare = typeof skin === 'number' ? skin : null;
    if (bare !== null) st.skin = st.skin === undefined ? bare : st.skin + (bare - st.skin) * 0.5;
    else if (hand) st.skin = undefined;
    // Biasanya kedua tangan ke belakang bersama; bila satu sudah pasti, yang lain cukup bukti lebih lemah.
    const twin = this.armState[side === 'left' ? 'right' : 'left'].behind?.on;
    const cloth = handsOn && since > 350 && waist && st.skin < (twin ? 0.5 : 0.18);
    const bareHand = st.skin > (twin ? 0.6 : 0.4);
    let yes;
    if (st.on) {
      // Sekali di belakang, lepas hanya bila tangannya sungguh terlihat lagi; tebakan yang goyah diabaikan.
      const sure = st.skin === undefined && vis > 0.8 && w.z > 0.03;
      yes = visible(elbow) > 0.15 && !hand && !(vis > 0.55 && (!inside || bareHand || sure));
    } else {
      yes = inside && facing && visible(elbow) > 0.4 && noHand && !bareHand
        && (vis < 0.5 || cloth || (w.z < -0.03 && (handsOn || vis < 0.8)));
    }
    if (yes === st.on) st.since = null;
    else {
      st.since ??= now;
      if (now - st.since >= (st.on ? 150 : 120)) { st.on = yes; st.since = null; if (!yes) st.skin = undefined; }
    }
    return st.on;
  }

  /** Tangan berada di depan (1) atau di belakang (-1) badan; dipakai untuk menahannya di sisi yang benar. */
  sideOf(side, mode, pts, trunk) {
    if (mode === 'behind') return (this.handSide[side] = -1);
    if (mode === 'rest') return (this.handSide[side] = 1);
    const facing = V(0, 0, 1).applyQuaternion(trunk).z;
    if (facing > 0.35) return (this.handSide[side] = 1); // menghadap kamera: tangan yang terlihat ada di depan
    const z = pts[side === 'left' ? 15 : 16].clone().sub(mid(pts[23], pts[24])).applyQuaternion(trunk.clone().invert()).z;
    if (Math.abs(z) > 0.05) this.handSide[side] = Math.sign(z);
    return this.handSide[side];
  }

  /** Lengan ke belakang punggung: siku mengikuti kamera, lengan bawah diarahkan ke pinggang belakang. */
  behindDirs(side, pts, raw, trunk) {
    const o = side === 'left' ? 0 : 1;
    const d = side === 'left' ? 1 : -1;
    const inv = trunk.clone().invert();
    const hip = mid(pts[23], pts[24]);
    const at = (i) => pts[i].clone().sub(hip).applyQuaternion(inv);
    const [s, e, w] = [at(11 + o), at(13 + o), at(15 + o)];
    // Bila kedua pergelangan tertutup, titik siku dan bahu ikut meleset: condong ke sikap baku.
    const sure = smooth(Math.max(visible(raw[15]), visible(raw[16])), 0.35, 0.7);
    s.lerp(V(d * 0.17, 0.48, 0), 1 - sure);
    const length = Math.max(0.1, 0.27 + (e.distanceTo(at(11 + o)) - 0.27) * sure);
    const u = e.sub(at(11 + o)).normalize().lerp(V(d * 0.45, -0.8, -0.4), 1 - sure);
    w.y = 0.15 + (w.y - 0.15) * sure;
    u.set(d * Math.max(d * u.x, 0.2), Math.min(u.y, -0.4), clamp(u.z, -0.7, -0.35)).normalize();
    const elbow = s.clone().addScaledVector(u, length);
    const goal = V(d * 0.02, clamp(w.y, 0.04, s.y * 0.6), Math.min(elbow.z, -0.1) - 0.06);
    return { u: u.clone().applyQuaternion(trunk), l: goal.sub(elbow).normalize().applyQuaternion(trunk) };
  }

  /**
   * @param {object} f
   * @param {Quaternion|null} f.head rotasi kepala kanonik
   * @param {number} f.lean geseran kepala ke +X dalam cm (dipakai bila tubuh tidak terlacak)
   * @param {Array|null} f.pose landmark dunia 33 titik
   * @param {Array|null} f.poseImage landmark gambar 33 titik
   * @param {{left?:Array,right?:Array}} f.hands landmark dunia tangan
   * @param {Set<string>} bones tulang yang dimiliki avatar
   * @returns {{bones: Record<string, Quaternion>, legs: object|null, seen: object}}
   */
  solve(f, bones, { arms = true, legs = false, now = 0, neutralPitch = 0, fingerGain = 1, thumbRest = {}, handsOn = false } = {}) {
    const out = {};
    const has = (b) => bones.has(b);
    const pts = f.pose?.map(toCanonical) ?? null;
    const image = pts ? f.poseImage : null;
    const seen = { body: Boolean(pts && this.track('body', image, [11, 12], now)), arms: {}, legs: {}, hands: {}, mode: {}, side: {} };
    seen.torso = seen.body && this.track('torso', image, [11, 12, 23, 24], now);

    let head = f.head ?? null;
    seen.mode.head = head ? 'face' : 'none';
    if (seen.body && this.track('head', image, [0, 7, 8], now)) {
      const rough = headFromPose(pts);
      // Pelajari selisih kedua cara baca selagi wajah terlihat, supaya kepala tidak melompat saat berganti.
      if (head) this.headBias.slerp(limitAngle(rough.invert().multiply(head), 0.5), 0.05);
      else { head = rough.multiply(this.headBias); seen.mode.head = 'pose'; }
    }
    head ??= new Quaternion();
    const he = new Euler().setFromQuaternion(head, 'YXZ');

    /* Pinggul dan dada */
    const hips = new Quaternion();
    let chest;
    if (seen.body) {
      const s = pts[11].clone().sub(pts[12]);
      // Saat kedua lengan bawah tertutup, pelacak sering mengira badan menyamping. Leher punya batas,
      // jadi wajah yang terlihat membatasi putaran badan; lebih ketat bila lengannya tidak kelihatan.
      const sure = smooth(Math.max(visible(image[15]), visible(image[16])), 0.35, 0.7);
      const near = (angle, center, loose, tight) => {
        if (!f.head) return angle;
        const off = Math.atan2(Math.sin(angle - center), Math.cos(angle - center));
        const max = tight + (loose - tight) * sure;
        return center + clamp(off, -max, max);
      };
      let yaw = near(Math.atan2(-s.z, s.x), he.y, 1.6, 0.3);
      let roll = Math.atan2(s.y, Math.hypot(s.x, s.z));
      let pitch = clamp(he.x * 0.15, -0.15, 0.2);
      if (seen.torso) {
        // Condong diukur menurut arah hadap badan, supaya tetap benar saat menyamping atau membelakangi kamera.
        const up = mid(pts[11], pts[12]).sub(mid(pts[23], pts[24])).applyQuaternion(euler(-neutralPitch, 0, 0)).applyQuaternion(euler(0, -yaw, 0));
        const lean = Math.atan2(up.z, Math.hypot(up.x, up.y));
        // Kedalaman tegak lurus kamera berisik, jadi condong kecil diredam.
        pitch = clamp(lean * smooth(Math.abs(lean), 0.05, 0.3), -0.6, 1.5);
        // Bahu naik sebelah saja bukan badan miring; pakai rata-rata dengan tulang punggung.
        roll = (roll + Math.atan2(-up.x, Math.hypot(up.y, up.z))) / 2;
        // Tanpa lutut di gambar, letak pinggul hanya tebakan model: ikuti bahu dan batasi condongnya.
        const knees = this.track('knees', image, [25, 26], now);
        if (!knees) {
          roll = clamp(roll, -0.35, 0.35);
          pitch = clamp(pitch, -0.2, 0.5);
        }
        if (legs && knees) {
          const h = pts[23].clone().sub(pts[24]);
          // Dari samping dan belakang, puntiran pinggang hasil pelacak lebih banyak derau daripada gerak.
          const twist = clamp(wrap(Math.atan2(-h.z, h.x) - yaw), -1, 1) * (1 - 0.6 * smooth(Math.abs(yaw), 0.8, 1.5));
          const hy = near(yaw + twist, yaw, 1.6, 0.15);
          const hr = Math.atan2(h.y, Math.hypot(h.x, h.z));
          const tilt = f.head ? 0.08 + 0.52 * sure : 0.6;
          if (f.head) pitch = clamp(pitch, -0.12 - 0.6 * sure, 0.15 + 1.4 * sure);
          hips.copy(euler(pitch * 0.45, hy, clamp(hr * 0.8 + roll * 0.2, -tilt, tilt)));
        }
      }
      // Tanpa kaki di gambar, tolehan kecil cukup dari pinggang; selebihnya seluruh badan ikut berputar.
      if (hips.w === 1) hips.copy(euler(0, yaw * smooth(Math.abs(yaw), 0.35, 1.2), 0));
      if (f.head) {
        // Titik bahu dan pinggul ikut meleset saat lengan tertutup; condong besar saat itu tidak dipercaya.
        roll = clamp(roll, -0.12 - 0.8 * sure, 0.12 + 0.8 * sure);
        pitch = clamp(pitch, -0.12 - 0.6 * sure, 0.15 + 1.4 * sure);
      }
      chest = euler(pitch, yaw, clamp(roll, -0.9, 0.9));
    } else {
      const lean = -Math.atan2(f.lean ?? 0, 55) * 0.7;
      chest = euler(he.x * 0.12, he.y * 0.25, clamp(he.z * 0.2 + lean, -0.35, 0.35));
    }
    if (has('hips')) out.hips = hips.clone(); else hips.identity();
    const torso = limitAngle(relative(hips, chest), 1.5);
    const chain = ['spine', 'chest', 'upperChest'].filter(has);
    for (const b of chain) out[b] = power(torso, 1 / chain.length);
    const trunk = chain.length ? hips.clone().multiply(torso) : hips;

    const local = limitAngle(relative(trunk, head), 1.5);
    if (has('neck')) {
      out.neck = power(local, 0.4);
      out.head = relative(out.neck, local);
    } else out.head = local;

    /* Lengan, pergelangan, dan jari */
    for (const side of SIDES) {
      const o = side === 'left' ? 0 : 1;
      const d = side === 'left' ? 1 : -1;
      const joints = [11 + o, 13 + o, 15 + o];
      const tracked = arms && pts && this.track(`${side}Arm`, image, joints, now);
      const st = this.armState[side];
      const back = Boolean(arms && seen.body && this.behind(side, pts, image, trunk, { handsOn, hand: f.hands?.[side], skin: f.skin?.[side], faceSeen: Boolean(f.head), now }));
      const mode = back ? 'behind' : tracked ? 'track' : 'rest';
      seen.mode[`${side}Arm`] = mode;
      seen.arms[side] = mode !== 'rest';
      seen.side[side] = this.sideOf(side, mode, pts, trunk);
      if (mode === 'rest') { seen.mode[`${side}Hand`] = 'rest'; st.last = null; Object.assign(out, relaxedArm(side)); continue; }
      let dirs = back ? this.behindDirs(side, pts, image, trunk) : {
        u: pts[13 + o].clone().sub(pts[11 + o]).normalize(), l: pts[15 + o].clone().sub(pts[13 + o]).normalize(),
      };
      // Selama masa tunggu, titik yang tertutup hanyalah tebakan: tahan arah terakhir yang terlihat.
      const clear = back || Math.min(...joints.map((j) => visible(image[j]))) > 0.4;
      if (clear || !st.last) st.last = dirs; else dirs = st.last;
      const { u } = dirs;
      const { upper, lower } = solveLimb(LIMB[`${side}Arm`], u, dirs.l, trunk);

      // Tulang selangka ikut terangkat saat lengan naik, agar bahu tidak terlipat.
      const parent = trunk.clone();
      out[`${side}Shoulder`] = new Quaternion();
      if (has(`${side}Shoulder`)) {
        const raise = Math.asin(clamp(u.clone().applyQuaternion(trunk.clone().invert()).y, -1, 1));
        out[`${side}Shoulder`] = euler(0, 0, d * clamp((raise + 0.2) * 0.25, 0, 0.35));
        parent.multiply(out[`${side}Shoulder`]);
      }
      out[`${side}UpperArm`] = relative(parent, upper);

      const points = this.hand(side, back ? null : f.hands?.[side], now);
      seen.hands[side] = Boolean(points);
      seen.mode[`${side}Hand`] = points ? 'track' : 'rest';
      if (points) {
        const hand = solveHand(side, points, { gain: fingerGain, thumbRest: thumbRest[side] });
        // Bagi puntiran pergelangan ke lengan bawah agar kulit tidak terpelintir di satu sendi.
        const rel = relative(lower, hand.world);
        lower.multiply(power(twistAbout(rel, LIMB[`${side}Arm`].rest), 0.6));
        out[`${side}Hand`] = limitAngle(relative(lower, hand.world), 1.6);
        Object.assign(out, hand.fingers);
      } else {
        out[`${side}Hand`] = new Quaternion();
        Object.assign(out, relaxedFingers(side));
      }
      out[`${side}LowerArm`] = relative(upper, lower);
    }

    /* Kaki dan telapak */
    const legDirs = {};
    for (const side of SIDES) {
      const o = side === 'left' ? 0 : 1;
      const thigh = legs && seen.torso && this.track(`${side}Thigh`, image, [23 + o, 25 + o], now);
      const shin = thigh && this.track(`${side}Shin`, image, [25 + o, 27 + o], now);
      seen.legs[side] = Boolean(shin);
      if (!thigh) {
        // Kaki yang tidak terlihat tetap berdiri tegak walau pinggul berputar.
        out[`${side}UpperLeg`] = relative(hips, euler(0, new Euler().setFromQuaternion(hips, 'YXZ').y, 0));
        out[`${side}LowerLeg`] = new Quaternion();
        out[`${side}Foot`] = new Quaternion();
        continue;
      }
      const u = pts[25 + o].clone().sub(pts[23 + o]).normalize();
      const l = shin ? pts[27 + o].clone().sub(pts[25 + o]).normalize() : V(0, -1, 0);
      const { upper, lower } = solveLimb(LIMB.leg, u, l, hips);
      out[`${side}UpperLeg`] = relative(hips, upper);
      out[`${side}LowerLeg`] = relative(upper, lower);
      legDirs[side] = { upper: u, lower: l };

      const facing = V(0, 0, 1).applyQuaternion(lower).setY(0);
      if (facing.lengthSq() < 0.05) facing.set(0, 0, 1).applyQuaternion(hips).setY(0);
      let foot = alignPair(V(0, 0, 1), V(0, 1, 0), facing, V(0, 1, 0));
      if (shin && this.track(`${side}Foot`, image, [27 + o, 29 + o, 31 + o], now)) {
        const toe = pts[31 + o].clone().sub(pts[29 + o]).normalize();
        // Dekat ke datar dianggap menapak; jinjit dan tendangan tetap terbaca.
        toe.y *= smooth(Math.abs(toe.y), 0.2, 0.6);
        if (Math.hypot(toe.x, toe.z) > 0.15) foot = alignPair(V(0, 0, 1), V(0, 1, 0), toe, V(0, 1, 0));
      }
      out[`${side}Foot`] = limitAngle(relative(lower, foot), 1.2);
    }
    return { bones: out, legs: legDirs.left || legDirs.right ? legDirs : null, seen };
  }
}
