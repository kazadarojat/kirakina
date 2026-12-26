/**
 * Kelopak mata: 0 terbuka, 1 tertutup, per mata.
 * Pelacak wajah menyeret mata yang terbuka ikut setengah tertutup saat mata sebelahnya ditutup,
 * dan bukaan mata tiap orang berbeda. Karena itu ukurannya relatif: terhadap bukaan mata
 * pengguna sendiri yang dipelajari terus, lalu terhadap mata sebelahnya.
 */
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const remap = (v, lo, hi) => clamp((v - lo) / (hi - lo));
const SIDES = ['Left', 'Right'];

export class EyeTracker {
  constructor() { this.reset(); }

  reset() {
    this.at = -Infinity;
    this.eyes = Object.fromEntries(SIDES.map((s) => [s, { open: 0, rest: 0, value: 0, closedAt: -Infinity }]));
    this.raw = { Left: 0, Right: 0 };
    this.wink = null; // sisi yang sedang mengedip sendiri
    this.pending = null;
  }

  /** Pelajari bukaan mata normal: naik cepat saat mata membuka, turun pelan agar kedipan tidak ikut dipelajari. */
  learn(e, open, raw, dt, closed) {
    if (!e.open) { e.open = Math.max(open, 0.12); e.rest = Math.min(raw, 0.3); return; }
    const k = (seconds) => 1 - Math.exp(-dt / seconds);
    if (open > e.open) e.open += (open - e.open) * k(0.4);
    else if (closed < 0.3) e.open += (open - e.open) * k(12);
    else if (open > e.open * 0.55) e.open += (open - e.open) * k(40);
    if (raw < e.rest) e.rest += (raw - e.rest) * k(0.4);
    else if (closed < 0.3) e.rest = Math.min(0.35, e.rest + (raw - e.rest) * k(12));
  }

  /**
   * @param {Record<string, number>} shapes blendshape mentah
   * @param {{eyeLeft:number, eyeRight:number}} metrics tinggi mata dibagi lebarnya
   * @param {{now:number, yaw?:number, pitch?:number, gain?:number}} opt yaw positif = menoleh ke kiri orangnya
   * @returns {{Left:number, Right:number}}
   */
  update(shapes, metrics, { now, yaw = 0, pitch = 0, gain = 1 }) {
    const dt = clamp((now - this.at) / 1000, 0, 0.2);
    this.at = now;
    const down = ((shapes.eyeLookDownLeft ?? 0) + (shapes.eyeLookDownRight ?? 0)) / 2;
    // Melirik ke bawah dan menunduk menurunkan kelopak tanpa mengedip.
    const droop = 1 - 0.3 * remap(down, 0.25, 0.8) - 0.15 * remap(Math.abs(pitch), 0.25, 0.7);

    const mix = {};
    for (const s of SIDES) {
      const e = this.eyes[s];
      const open = metrics[`eye${s}`];
      const raw = shapes[`eyeBlink${s}`] ?? 0;
      if (!e.open) this.learn(e, open, raw, dt, 0);
      const lid = 1 - remap(open / (e.open * droop), 0.42, 0.82);
      const shape = remap(raw - e.rest - down * 0.15, 0.1, 0.5);
      this.raw[s] = lid * 0.6 + shape * 0.4; // sebelum kepekaan, untuk kalibrasi terpandu
      mix[s] = clamp(this.raw[s] * gain);
      this.learn(e, open, raw, dt, mix[s]);
    }
    // Mata di sisi jauh saat menoleh nyaris tidak terlihat kamera: ikuti mata yang dekat.
    const turned = remap(Math.abs(yaw), 0.35, 0.6);
    const [near, far] = yaw > 0 ? ['Right', 'Left'] : ['Left', 'Right'];
    mix[far] += (mix[near] - mix[far]) * turned;

    const hi = mix.Left >= mix.Right ? 'Left' : 'Right';
    const lo = hi === 'Left' ? 'Right' : 'Left';
    const apart = mix[hi] - mix[lo];
    this.detectWink(hi, apart, mix[hi], now);

    const curve = (v) => remap(v, 0.24, 0.66);
    const want = {};
    if (this.wink) {
      const other = this.wink === 'Left' ? 'Right' : 'Left';
      want[this.wink] = remap(mix[this.wink], 0.18, 0.45);
      want[other] = remap(mix[other], 0.55, 0.85); // seretan dari mata yang tertutup diabaikan
    } else {
      // Selisih kecil adalah derau: kedua mata berkedip bersama.
      want[hi] = curve(mix[hi]);
      want[lo] = want[hi] + (curve(mix[lo]) - want[hi]) * remap(apart, 0.1, 0.25);
    }
    const out = Object.fromEntries(SIDES.map((s) => [s, this.shut(this.eyes[s], want[s], now)]));
    // Kedipan biasa menutup dan membuka serempak, walau satu mata terbaca sedikit lebih dulu.
    if (!this.wink && apart < 0.18) for (const s of SIDES) out[s] = this.eyes[s].value = Math.max(out.Left, out.Right);
    return out;
  }

  detectWink(side, apart, closed, now) {
    const on = this.wink === side ? apart > 0.12 && closed > 0.28 : apart > 0.2 && closed > 0.4;
    const next = on ? side : null;
    if (next === this.wink) { this.pending = null; return; }
    if (this.pending?.next !== next) this.pending = { next, since: now };
    if (now - this.pending.since >= 60) { this.wink = next; this.pending = null; }
  }

  /** Kedipan cepat hanya terekam satu-dua frame; pastikan kelopak tetap sampai menutup penuh. */
  shut(e, v, now) {
    if (v > 0.45 && v - e.value > 0.35) v = 1;
    if (v > 0.8) { v = 1; e.closedAt = now; } else if (now - e.closedAt < 60) v = 1;
    e.value = v;
    return v;
  }
}
