/** Kotak potongan di sekitar kepala dan tangan, dalam piksel gambar asli. */

/** Kotak yang hanya pindah bila perlu, supaya pelacak MediaPipe tidak kehilangan jejak tiap frame. */
export class StableCrop {
  constructor(slack) {
    this.slack = slack;
    this.reset();
  }

  reset() { this.box = null; }

  /** @param {{cx:number, cy:number, size:number}} t */
  update(t) {
    const b = this.box;
    const ratio = b ? t.size / b.size : 0;
    const moved = !b || Math.max(Math.abs(t.cx - b.cx), Math.abs(t.cy - b.cy)) > b.size * this.slack;
    if (moved || ratio < 0.75 || ratio > 1.3) this.box = { cx: t.cx, cy: t.cy, size: t.size };
    const { cx, cy, size } = this.box;
    return { x: cx - size / 2, y: cy - size / 2, size };
  }
}

const SCALE_PAIRS = [[11, 12], [11, 23], [12, 24], [11, 13], [12, 14], [13, 15], [14, 16]];
export function pixelsPerMeter(pose, W, H) {
  let px = 0;
  let m = 0;
  for (const [a, b] of SCALE_PAIRS) {
    const [i, j] = [pose.image[a], pose.image[b]];
    if (Math.min(i.visibility ?? 1, j.visibility ?? 1) < 0.3) continue;
    px += Math.hypot((i.x - j.x) * W, (i.y - j.y) * H);
    m += Math.hypot(pose.world[a].x - pose.world[b].x, pose.world[a].y - pose.world[b].y);
  }
  return m > 0.05 ? px / m : 0;
}

export function handTarget(side, pose, W, H, ppm) {
  const o = side === 'left' ? 0 : 1;
  const at = (i) => ({ x: pose.image[i].x * W, y: pose.image[i].y * H });
  const w = pose.image[15 + o];
  if (!ppm || (w.visibility ?? 1) < 0.3 || w.x < -0.05 || w.x > 1.05 || w.y < -0.05 || w.y > 1.05) return null;
  const [wrist, pinky, index] = [at(15 + o), at(17 + o), at(19 + o)];
  const knuckle = { x: (pinky.x + index.x) / 2, y: (pinky.y + index.y) / 2 };
  // Tangan yang dijulurkan ke kamera tampak lebih besar.
  const near = 1 + Math.min(0.8, Math.max(0, -pose.world[15 + o].z));
  return {
    cx: wrist.x + (knuckle.x - wrist.x) * 1.1,
    cy: wrist.y + (knuckle.y - wrist.y) * 1.1,
    size: Math.max(48, 0.44 * ppm * near),
    wrist,
  };
}

export function faceTarget(image, W, H) {
  const ids = [0, 2, 5, 7, 8];
  if (Math.min(...ids.map((i) => image[i].visibility ?? 1)) < 0.3) return null;
  const p = ids.map((i) => ({ x: image[i].x * W, y: image[i].y * H }));
  const cx = p.reduce((s, q) => s + q.x, 0) / p.length;
  const cy = p.reduce((s, q) => s + q.y, 0) / p.length;
  const shoulders = Math.hypot((image[11].x - image[12].x) * W, (image[11].y - image[12].y) * H);
  const head = Math.max(...p.map((q) => Math.hypot(q.x - cx, q.y - cy))) * 2;
  return { cx, cy, size: Math.max(64, head * 2.4, shoulders * 0.9) };
}
