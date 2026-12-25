const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Arah hadap badan (radian) dari landmark dunia MediaPipe; 0 = menghadap kamera. */
export const shoulderYaw = (world) => Math.atan2(world[11].z - world[12].z, world[11].x - world[12].x);

/**
 * Badan bebas berputar 360 derajat, tetapi pelacak kadang menukar kiri dan kanan sehingga punggung
 * terbaca sebagai dada. Kelas ini memilih bacaan yang menyambung dengan arah sebelumnya dan cocok
 * dengan petunjuk lain: wajah terlihat berarti menghadap kamera, rambut di tempat wajah berarti
 * membelakangi. Harus dijalankan pada data mentah, sebelum penghalusan mencampur keduanya.
 */
export class Facing {
  constructor() { this.reset(); }
  reset() { Object.assign(this, { yaw: null, swap: false, held: 0, at: -Infinity }); }

  /**
   * @param {number} yaw arah menurut pelacak
   * @param {{front:boolean, back:number|null, now:number}} clue back: 1 = rambut di tempat wajah, 0 = masih kulit
   * @returns {boolean} true bila kiri dan kanan perlu ditukar balik
   */
  update(yaw, { front, back, now }) {
    const dt = now - this.at;
    if (dt > 900) this.reset();
    // Dari samping, rambut juga menutupi wajah; petunjuk warna hanya menolak bacaan yang jelas berlawanan.
    const hair = (cos) => (back === null || front ? 0 : 7 * back * Math.max(0, cos - 0.5) + 4 * (1 - back) * Math.max(0, -cos - 0.3));
    const cost = (c) => (this.yaw === null ? 0 : Math.abs(wrap(c - this.yaw)))
      + (front ? 4.5 * Math.max(0, -Math.cos(c)) : 0) + hair(Math.cos(c));
    // Tanpa petunjuk apa pun, bacaan pelacak yang bertahan beberapa detik akhirnya dipercaya.
    const doubt = 0.3 + Math.min(3, this.held * 0.9);
    const swap = cost(yaw + Math.PI) + doubt < cost(yaw);
    this.held = swap ? this.held + (this.swap ? dt / 1000 : 0) : 0;
    this.swap = swap;
    this.at = now;
    this.yaw = wrap(swap ? yaw + Math.PI : yaw);
    return swap;
  }
}
