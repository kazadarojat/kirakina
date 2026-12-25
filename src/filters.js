/** Filter One Euro: halus saat diam, sigap saat bergerak cepat. */
const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
/** Kecepatan di bawah `dead` dianggap derau, jadi tidak ikut melonggarkan filter. */
const cutoff = ({ min, beta, dead = 0 }, speed) => min + beta * Math.max(0, speed - dead);
const WINDOW = 6; // jumlah sampel untuk menilai arah gerak
const GAP = 0.35; // jeda lebih lama dari ini berarti data baru, bukan kelanjutan gerak

/**
 * 1 untuk gerak yang menuju satu arah, 0 untuk getaran bolak-balik di tempat.
 * Gerak yang memang cepat (melambai) selalu dianggap sungguhan walau berbalik arah.
 */
function intent(trail, p, now, fast) {
  trail.push({ x: p.x, y: p.y, z: p.z, now });
  if (trail.length > WINDOW) trail.shift();
  if (trail.length < 3) return 1;
  let path = 0;
  for (let i = 1; i < trail.length; i++) path += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].y - trail[i - 1].y, trail[i].z - trail[i - 1].z);
  if (path < 1e-9) return 0;
  const [a, b] = [trail[0], trail.at(-1)];
  const straight = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / path;
  const ramp = (v, lo, hi) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return Math.max(ramp(straight, 0.4, 0.75), ramp((path / (b.now - a.now)) * 1000, fast, fast * 1.6));
}

export class LandmarkFilter {
  /**
   * @param {{min:number, beta:number, dead?:number, calm?:number, fast?:number}} opt
   *   min = Hz saat diam, beta = tambahan Hz per satuan/detik,
   *   calm = 0..1 seberapa kuat getaran di tempat diredam, fast = satuan/detik yang selalu dianggap gerak
   */
  constructor(opt) {
    this.opt = opt;
    this.reset();
  }

  reset() {
    this.pts = null;
    this.vel = null;
    this.trail = null;
    this.at = -Infinity;
  }

  /** @param {{x:number,y:number,z:number}[]|null} points @param {number} now milidetik */
  apply(points, now) {
    if (!points) return null;
    const dt = (now - this.at) / 1000;
    this.at = now;
    if (!this.pts || this.pts.length !== points.length || dt > GAP || dt <= 0) {
      this.pts = points.map((p) => ({ ...p }));
      this.vel = points.map(() => ({ x: 0, y: 0, z: 0 }));
      this.trail = points.map((p) => [{ x: p.x, y: p.y, z: p.z, now }]);
      return this.pts;
    }
    const av = alpha(1.5, dt);
    this.pts = points.map((p, i) => {
      const prev = this.pts[i];
      const v = this.vel[i];
      for (const k of ['x', 'y', 'z']) v[k] += ((p[k] - prev[k]) / dt - v[k]) * av;
      // Titik yang tertutup hanya tebakan model, jadi geraknya kurang dipercaya.
      const trust = 0.3 + 0.7 * Math.min(1, Math.max(0, ((p.visibility ?? 1) - 0.2) / 0.6));
      const { calm = 0, fast = 1.6 } = this.opt;
      const real = 1 - calm * (1 - intent(this.trail[i], p, now, fast));
      const a = alpha(cutoff(this.opt, Math.hypot(v.x, v.y, v.z) * real) * (0.25 + 0.75 * real) * trust, dt);
      const mix = (k) => prev[k] + (p[k] - prev[k]) * a;
      return { ...p, x: mix('x'), y: mix('y'), z: mix('z') };
    });
    return this.pts;
  }
}

/** Kumpulan angka lepas (blendshape, arah lirikan), masing-masing dengan kecepatannya sendiri. */
export class RecordFilter {
  constructor(opt) { this.opt = opt; this.reset(); }
  reset() { this.state = {}; this.at = -Infinity; }
  apply(record, now) {
    const dt = (now - this.at) / 1000;
    this.at = now;
    if (dt > GAP || dt <= 0) this.state = {};
    const out = {};
    for (const [k, v] of Object.entries(record)) {
      const s = (this.state[k] ??= { v, d: 0 });
      if (dt > 0 && dt <= GAP) {
        s.d += ((v - s.v) / dt - s.d) * alpha(1.5, dt);
        s.v += (v - s.v) * alpha(cutoff(this.opt, Math.abs(s.d)), dt);
      }
      out[k] = s.v;
    }
    return out;
  }
}

/** One Euro untuk rotasi; kecepatan dalam radian per detik. */
export class QuatFilter {
  constructor(opt) { this.opt = opt; this.reset(); }
  reset() { this.q = null; this.speed = 0; this.at = -Infinity; }
  apply(q, now) {
    const dt = (now - this.at) / 1000;
    this.at = now;
    if (!this.q || dt > GAP || dt <= 0) { this.q = q.clone(); this.speed = 0; return q.clone(); }
    this.speed += (this.q.angleTo(q) / dt - this.speed) * alpha(2, dt);
    this.q.slerp(q, alpha(cutoff(this.opt, this.speed), dt));
    return this.q.clone();
  }
}

/**
 * Pengali laju untuk selisih kecil: di dalam `limit` avatar hampir diam, di luarnya mengejar penuh.
 * Tidak dibuat nol agar gerakan yang sangat pelan tetap diikuti.
 */
export function settle(error, limit) {
  if (limit <= 0) return 1;
  const t = Math.min(1, error / limit);
  return 0.06 + 0.94 * t * t * (3 - 2 * t);
}
