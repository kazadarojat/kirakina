import { Euler, Quaternion, Vector3 } from 'three';
import { LIMB, relaxedFingers, solveLimb } from './pose-solver.js';
import { tr } from './i18n.js';

/** Sikap santai saat tidak ada orang di depan kamera. Arah lengan ditulis untuk sisi kiri; sisi kanan dicerminkan. */
export const IDLE = {
  relax: { name: tr`Santai`, u: [0.3, -0.95, 0.02], l: [0.16, -0.96, 0.22] },
  hips: { name: tr`Tangan di pinggang`, u: [0.68, -0.68, -0.28], l: [-0.72, -0.5, 0.42] },
  front: { name: tr`Tangan di depan`, u: [0.2, -0.95, 0.16], l: [-0.52, -0.62, 0.58] },
};
const RAD = Math.PI / 180;
const turn = (x, y, z) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD, 'YXZ'));
const part = (q, k) => new Quaternion().slerp(q, k);

/** Gerak pelan yang tidak berulang persis. */
const drift = (t, seed) => 0.6 * Math.sin(t * 0.43 + seed) + 0.4 * Math.sin(t * 0.71 + seed * 2.3);

/**
 * @param {string} kind kunci IDLE @param {number} t detik @param {Set<string>} bones tulang milik avatar
 * @returns {{bones: Record<string, Quaternion>, gaze: {yaw:number, pitch:number}}}
 */
export function idlePose(kind, t, bones) {
  const style = IDLE[kind] ?? IDLE.relax;
  const out = {};
  const lean = 1.6 * drift(t * 0.8, 1);
  out.hips = turn(0, 1.5 * drift(t, 4), lean);
  for (const s of ['left', 'right']) {
    out[`${s}UpperLeg`] = out.hips.clone().invert(); // telapak tetap di tempat
    out[`${s}LowerLeg`] = new Quaternion();
    out[`${s}Foot`] = new Quaternion();
  }
  const chain = ['spine', 'chest', 'upperChest'].filter((b) => bones.has(b));
  const torso = turn(1.2 * drift(t, 7), 3 * drift(t, 2), -1.5 * lean);
  for (const b of chain) out[b] = part(torso, 1 / chain.length);
  const look = { yaw: 9 * drift(t * 0.7, 5), pitch: 3 * drift(t * 0.9, 9) };
  const head = turn(look.pitch, look.yaw, 2.5 * drift(t, 3));
  if (bones.has('neck')) { out.neck = part(head, 0.4); out.head = part(head, 0.6); } else out.head = head;
  for (const side of ['left', 'right']) {
    const d = side === 'left' ? 1 : -1;
    const v = ([x, y, z]) => new Vector3(d * (x + 0.012 * drift(t, 6 + d)), y, z);
    const { upper, lower } = solveLimb(LIMB[`${side}Arm`], v(style.u), v(style.l));
    out[`${side}Shoulder`] = new Quaternion();
    out[`${side}UpperArm`] = upper;
    out[`${side}LowerArm`] = upper.clone().invert().multiply(lower);
    out[`${side}Hand`] = new Quaternion();
    Object.assign(out, relaxedFingers(side));
  }
  return { bones: out, gaze: { yaw: look.yaw * 0.6, pitch: look.pitch * 0.5 } };
}

/** Seberapa jauh avatar sudah beralih ke sikap santai, 0..1. Pergi pelan, kembali lebih cepat. */
export class IdleBlend {
  constructor() { this.x = 1; this.away = Infinity; }

  update(here, dt, on = true) {
    this.away = here ? 0 : this.away + dt;
    const goal = on && this.away > 1 ? 1 : 0;
    this.x = goal ? Math.min(1, this.x + dt / 1.4) : Math.max(0, this.x - dt / 0.6);
    return this.x * this.x * (3 - 2 * this.x);
  }
}
