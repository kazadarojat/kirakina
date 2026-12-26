/** Gerakan siap pakai: bawaan aplikasi, dan berkas VRMA, FBX, atau GLB milik pengguna. */
import { AnimationMixer, Euler, LoopOnce, Quaternion, Vector3 } from 'three';
import { VISEMES, EMOTIONS } from './face-map.js';
import { tr } from './i18n.js';
import { LIMB, relaxedFingers, solveLimb } from './pose-solver.js';

const RAD = Math.PI / 180;
const turn = (x, y, z) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD, 'YXZ'));
const V = (x, y, z) => new Vector3(x, y, z);
const wave = (t, hz, phase = 0) => Math.sin((t * hz + phase) * Math.PI * 2);
const ease = (x) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };

/** Arah lengan ditulis untuk sisi kiri [x ke luar, y atas, z depan]. Kaki: sudut paha dan betis dalam derajat. */
const REST = { u: [0.3, -0.95, 0.02], l: [0.16, -0.96, 0.22] };
const DRAW = {
  wave: (t) => ({ right: { u: [0.72, -0.42, 0.3], l: [0.12 + 0.42 * wave(t, 1.6), 0.95, 0.18] }, head: [0, -4, 5], torso: [0, 0, -2 + wave(t, 0.8)] }),
  clap: (t) => { const x = -0.44 + 0.17 * wave(t, 2.6); const a = { u: [0.28, -0.72, 0.5], l: [x, 0.22, 0.8] }; return { left: a, right: a, head: [4 + 3 * wave(t, 1.3), 0, 0], flat: true }; },
  bow: (t) => { const k = ease(t / 0.8) * ease((2.8 - t) / 0.8); const a = { u: [0.2, -0.95, 0.12], l: [-0.42, -0.72, 0.5] }; return { left: a, right: a, hips: [28 * k, 0, 0], torso: [22 * k, 0, 0], head: [14 * k, 0, 0] }; },
  peace: (t) => ({ right: { u: [0.5, -0.66, 0.46], l: [-0.06, 0.94, 0.3] }, fingers: 'v', head: [0, -6, 9 + 2 * wave(t, 0.5)], torso: [0, 0, -4], hips: [0, 0, 3] }),
  cheer: (t) => { const a = { u: [0.5, 0.78, 0.15], l: [0.12, 0.98, 0.12 + 0.18 * wave(t, 2)] }; const j = Math.max(0, wave(t, 2)); return { left: a, right: a, fingers: 'fist', head: [-8, 0, 0], lift: 0.09 * j, knee: 22 * Math.max(0, -wave(t, 2)) }; },
  dance: (t) => {
    const b = t * 2; // dua ketukan per detik
    const s = wave(b, 0.5);
    const up = (k) => ({ u: [0.62, -0.25 + 0.55 * k, 0.45], l: [0.1 - 0.35 * k, 0.75 + 0.2 * k, 0.45] });
    const k = 0.5 + 0.5 * wave(b, 0.25);
    return { left: up(k), right: up(1 - k), fingers: 'fist', hips: [0, 14 * wave(b, 0.25), 7 * s], torso: [4, -10 * wave(b, 0.25), -8 * s], head: [5 * wave(b, 1), 0, 6 * s], knee: 9 + 9 * wave(b, 1) };
  },
};
/** [id, nama, lama detik] */
export const BUILTIN = [
  ['wave', tr`Melambai`, 3.2], ['clap', tr`Tepuk tangan`, 3], ['bow', tr`Membungkuk`, 2.8], ['peace', tr`Pose dua jari`, 3], ['cheer', tr`Bersorak`, 3], ['dance', tr`Menari`, 8],
];

function curl(side, kind, out) {
  const d = side === 'left' ? 1 : -1;
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    const open = kind === 'flat' || (kind === 'v' && (f === 'Index' || f === 'Middle'));
    const fan = kind === 'v' && open ? (f === 'Index' ? 1 : -1) * 9 : 0;
    ['Proximal', 'Intermediate', 'Distal'].forEach((s, i) => { out[side + f + s] = turn(0, i ? 0 : -d * fan, -d * (open ? 3 : [78, 92, 55][i])); });
  }
  if (kind !== 'flat') { out[`${side}ThumbMetacarpal`] = turn(0, d * 24, 0); out[`${side}ThumbProximal`] = turn(0, d * 34, 0); out[`${side}ThumbDistal`] = turn(0, d * 40, 0); }
}

/** @param {string} id @param {number} t detik @param {Set<string>} bones @param {[number, number]|null} legs panjang paha dan betis avatar */
export function builtinPose(id, t, bones, legs) {
  const p = DRAW[id](t);
  const out = {};
  const hips = turn(...(p.hips ?? [0, 0, 0]));
  out.hips = hips;
  const chain = ['spine', 'chest', 'upperChest'].filter((b) => bones.has(b));
  const torso = turn(...(p.torso ?? [0, 0, 0]));
  for (const b of chain) out[b] = new Quaternion().slerp(torso, 1 / chain.length);
  const head = turn(...(p.head ?? [0, 0, 0]));
  if (bones.has('neck')) { out.neck = new Quaternion().slerp(head, 0.4); out.head = new Quaternion().slerp(head, 0.6); } else out.head = head;
  for (const side of ['left', 'right']) {
    const d = side === 'left' ? 1 : -1;
    const { u, l } = p[side] ?? REST;
    const { upper, lower } = solveLimb(LIMB[`${side}Arm`], V(d * u[0], u[1], u[2]), V(d * l[0], l[1], l[2]));
    out[`${side}Shoulder`] = new Quaternion();
    out[`${side}UpperArm`] = upper;
    out[`${side}LowerArm`] = upper.clone().invert().multiply(lower);
    out[`${side}Hand`] = new Quaternion();
    Object.assign(out, relaxedFingers(side));
    if (p[side] && (p.fingers || p.flat)) curl(side, p.fingers ?? 'flat', out);
    // Telapak tetap rata di lantai walau pinggul miring atau lutut menekuk.
    const a = (p.knee ?? 0) * RAD;
    const leg = solveLimb(LIMB.leg, V(0, -Math.cos(a), Math.sin(a)), V(0, -Math.cos(a), -Math.sin(a)));
    out[`${side}UpperLeg`] = hips.clone().invert().multiply(leg.upper);
    out[`${side}LowerLeg`] = leg.upper.clone().invert().multiply(leg.lower);
    out[`${side}Foot`] = leg.lower.clone().invert();
  }
  const drop = legs ? (legs[0] + legs[1]) * (1 - Math.cos((p.knee ?? 0) * RAD)) : 0;
  return { bones: out, offset: V(0, (p.lift ?? 0) - drop, 0), emotions: null };
}

/** Gerakan dari berkas. Rangka sumbernya digerakkan three.js, lalu tiap tulangnya dibaca sebagai putaran terhadap pose T. */
export class ClipSource {
  /** @param {object} rig hasil RigBones: map, rest, root, legLength @param {object} clip AnimationClip @param {Record<string, object>} faces ekspresi VRMA -> node */
  constructor(rig, clip, faces = {}) {
    Object.assign(this, { rig, clip, faces, length: Math.max(clip.duration, 0.1) });
    this.mixer = new AnimationMixer(rig.root);
    const action = this.mixer.clipAction(clip);
    action.setLoop(LoopOnce);
    action.clampWhenFinished = true;
    action.play();
    // Gerakan yang berjalan jauh dijaga tetap di panggung: pergeseran dari awal ke akhir dibuang.
    this.unit = rig.legLength ? rig.legLength[0] + rig.legLength[1] : 0;
    const at = (t) => { this.seek(t); return rig.map.hips?.getWorldPosition(V(0, 0, 0)) ?? V(0, 0, 0); };
    this.start = at(0);
    this.drift = at(this.length).sub(this.start).setY(0);
    const stand = rig.restHips?.y ?? 0;
    this.floor = stand > this.unit * 0.6 && stand < this.unit * 1.6 ? stand : this.unit * 1.08;
  }

  seek(t) {
    this.mixer.setTime(Math.min(t, this.length - 1e-4));
    this.rig.root.updateMatrixWorld(true);
  }

  pose(t, _bones, legs) {
    this.seek(t);
    const { map, rest } = this.rig;
    const out = {};
    for (const [bone, node] of Object.entries(map)) {
      const r = rest[bone];
      if (!r || /Eye$|jaw/.test(bone)) continue;
      out[bone] = bone === 'hips' ? node.getWorldQuaternion(new Quaternion()).multiply(r.world.clone().invert())
        : r.parentInv.clone().invert().multiply(node.quaternion).multiply(r.world.clone().invert());
    }
    const offset = V(0, 0, 0);
    if (map.hips && this.unit && legs) {
      const now = map.hips.getWorldPosition(V(0, 0, 0));
      offset.copy(now).sub(this.start).addScaledVector(this.drift, -t / this.length).setY(now.y - this.floor).multiplyScalar((legs[0] + legs[1]) / this.unit);
    }
    let emotions = null;
    for (const [name, node] of Object.entries(this.faces)) (emotions ??= {})[name] = Math.min(1, Math.max(0, node.position.x));
    return { bones: out, offset, emotions };
  }
}
export const FACE_NAMES = [...EMOTIONS, ...VISEMES, 'blink', 'blinkLeft', 'blinkRight'];

const FADE_IN = 0.35;
const FADE_OUT = 0.45;
export class MotionPlayer {
  constructor() { this.now = null; this.w = 0; this.cool = 0; }

  play(id, source) { this.now = { id, source, t: 0, stop: false }; this.w = 0; }
  stop() { if (this.now) this.now.stop = true; }
  get id() { return this.now && !this.now.stop ? this.now.id : null; }

  /** @returns {{w:number, bones:object, offset:object, emotions:object|null}|null} */
  update(dt, loop, bones, legs) {
    const n = this.now;
    if (!n) return null;
    n.t += dt;
    const { length } = n.source;
    if (loop && !n.stop) n.t %= length;
    else if (n.t > length - FADE_OUT) n.stop = true;
    this.w = Math.min(1, Math.max(0, this.w + (n.stop ? -dt / FADE_OUT : dt / FADE_IN)));
    const pose = n.source.pose(Math.min(n.t, length), bones, legs);
    if (n.stop && this.w === 0) this.now = null;
    return { ...pose, w: this.w * this.w * (3 - 2 * this.w) };
  }
}
export const builtinSource = (id) => ({ length: BUILTIN.find(([x]) => x === id)[2], pose: (t, bones, legs) => builtinPose(id, t, bones, legs) });

/**
 * Samakan tulang gerakan dengan tulang yang dimiliki avatar: putaran tulang yang tidak ada dititipkan ke sebelahnya,
 * dan tulang badan yang tidak disebut di berkas dibuat lurus.
 */
export function fold(source, has) {
  const b = { ...source };
  const into = (from, to, before) => {
    if (!b[from] || has.has(from)) return;
    const q = b[to] ?? new Quaternion();
    b[to] = before ? b[from].clone().multiply(q) : q.clone().multiply(b[from]);
    delete b[from];
  };
  into('upperChest', 'chest');
  into('chest', 'spine');
  into('neck', 'head', true);
  for (const s of ['left', 'right']) into(`${s}Shoulder`, `${s}UpperArm`, true);
  for (const n of ['spine', 'chest', 'upperChest', 'leftShoulder', 'rightShoulder', 'leftHand', 'rightHand']) b[n] ??= new Quaternion();
  for (const n of Object.keys(b)) if (!has.has(n)) delete b[n];
  return b;
}
