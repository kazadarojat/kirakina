/** Mengenali isyarat tangan dari 21 titik tangan MediaPipe, untuk memicu ekspresi, gerakan, dan lainnya. */
import { tr } from './i18n.js';

export const GESTURES = [
  ['v', tr`Dua jari (V)`], ['thumb', tr`Jempol ke atas`], ['ily', tr`Telunjuk dan kelingking`], ['ok', tr`Tanda OK`],
  ['point', tr`Telunjuk saja`], ['open', tr`Telapak terbuka`], ['fist', tr`Kepalan`],
];
export const GESTURE_DEFAULTS = { v: 'emotion:happy', thumb: 'motion:wave', ily: '', ok: '', point: '', open: '', fist: '' };

const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const len = (v) => Math.hypot(...v);
const dist = (a, b) => len(sub(a, b));
const cos = (a, b) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b) + 1e-9);

/** @param {{x:number,y:number,z:number}[]} p titik dunia; y ke bawah @returns {string|null} */
export function classify(p) {
  if (!p) return null;
  const size = dist(p[0], p[9]);
  if (!(size > 0)) return null;
  // 1 lurus, 0 tertekuk, null di antaranya
  const [index, middle, ring, little] = [5, 9, 13, 17].map((b) => {
    const straight = cos(sub(p[b + 1], p[b]), sub(p[b + 3], p[b + 1]));
    const reach = dist(p[b + 3], p[0]) / dist(p[b + 1], p[0]);
    return straight > 0.8 && reach > 1.15 ? 1 : straight < 0.35 || reach < 1 ? 0 : null;
  });
  const four = [index, middle, ring, little].join('');
  const out = dist(p[4], p[5]) / size;
  const pinch = dist(p[4], p[8]) / size;
  const thumb = sub(p[4], p[2]);
  if (pinch < 0.35 && middle === 1 && ring === 1 && little === 1 && index !== 1) return 'ok';
  if (four === '1100') return 'v';
  if (four === '1001') return 'ily';
  if (four === '1000') return 'point';
  if (four === '1111') return out > 0.45 ? 'open' : null;
  if (four === '0000') return out > 0.55 && -thumb[1] / len(thumb) > 0.7 ? 'thumb' : out < 0.55 ? 'fist' : null;
  return null;
}

/** Isyarat baru dipakai bila ditahan, dan harus dilepas dulu sebelum bisa memicu lagi. */
export class GestureGate {
  constructor() { this.now = null; this.since = 0; this.seen = -Infinity; this.done = false; }

  /** @returns {string|null} isyarat yang baru saja sah, sekali saja */
  update(id, t, hold = 600) {
    if (id && id === this.now) {
      this.seen = t;
      if (!this.done && t - this.since >= hold) { this.done = true; return id; }
      return null;
    }
    if (this.now && t - this.seen < 250) return null; // hilang sekejap
    this.now = id;
    this.since = this.seen = t;
    this.done = false;
    return null;
  }
}

/** Tangan harus terangkat di atas siku, supaya gerakan biasa di meja tidak memicu apa pun. */
export function raisedHand(r) {
  for (const [side, elbow, wrist] of [['left', 13, 15], ['right', 14, 16]]) {
    const im = r.pose?.image;
    if (r.hands?.[side] && im && im[wrist].y < im[elbow].y - 0.02) {
      const id = classify(r.hands[side].world);
      if (id) return id;
    }
  }
  return null;
}
