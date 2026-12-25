import { Euler, Quaternion } from 'three';

const RAD = Math.PI / 180;
const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

/** Isi paru-paru 0..1 pada fase 0..1: tarik napas lebih singkat, hembus lebih panjang, lalu jeda. */
export function lungs(phase) {
  if (phase < 0.4) return ease(phase / 0.4);
  if (phase < 0.9) return 1 - ease((phase - 0.4) / 0.5);
  return 0;
}

export class Breather {
  constructor() { this.phase = 0; this.time = 0; this.depth = 0; }

  /** @param {number} rate napas per menit; fase diakumulasi agar mengubah kecepatan tidak membuat loncatan */
  update(dt, rate, depth) {
    this.time += dt;
    const natural = 1 + 0.06 * Math.sin(this.time * 0.37) + 0.04 * Math.sin(this.time * 0.83);
    this.phase = (this.phase + (dt * rate * natural) / 60) % 1;
    this.depth += (depth - this.depth) * (1 - Math.exp(-dt * 3));
    return (lungs(this.phase) - 0.4) * this.depth;
  }
}

const turn = (x, z = 0) => new Quaternion().setFromEuler(new Euler(x * RAD, 0, z * RAD));

/**
 * Tambahkan napas di atas pose: dada mengembang dan bahu terangkat, sedangkan kepala dan lengan
 * dijaga arahnya supaya tidak ikut mengayun.
 * @param {Record<string, Quaternion>} pose rotasi lokal; tidak diubah
 * @param {number} amount hasil Breather.update
 * @param {Set<string>} bones tulang yang dimiliki avatar
 */
export function applyBreath(pose, amount, bones) {
  if (Math.abs(amount) < 1e-4) return pose;
  const out = { ...pose };
  const chest = ['upperChest', 'chest', 'spine'].find((b) => bones.has(b) && pose[b]);
  if (!chest) return pose;
  const lift = turn(-3 * amount);
  out[chest] = pose[chest].clone().multiply(lift);
  const undo = lift.clone().invert();
  const neck = bones.has('neck') && pose.neck ? 'neck' : 'head';
  if (pose[neck]) out[neck] = undo.clone().multiply(pose[neck]);
  for (const [side, d] of [['left', 1], ['right', -1]]) {
    const arm = `${side}UpperArm`;
    const shoulder = `${side}Shoulder`;
    if (!pose[arm]) continue;
    if (!bones.has(shoulder) || !pose[shoulder]) { out[arm] = undo.clone().multiply(pose[arm]); continue; }
    out[shoulder] = pose[shoulder].clone().multiply(turn(0, d * 4.5 * amount));
    // Arah lengan semula terhadap dada, dinyatakan ulang di bahu yang sudah bergerak.
    out[arm] = lift.clone().multiply(out[shoulder]).invert().multiply(pose[shoulder]).multiply(pose[arm]);
  }
  return out;
}
